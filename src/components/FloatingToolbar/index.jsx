import {
  cloneElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { unmountComponentAtNode } from 'react-dom'
import Browser from 'webextension-polyfill'
import PropTypes from 'prop-types'
import { config as toolsConfig } from '../../content-script/selection-tools'
import { getClientPosition, isMobile } from '../../utils'
import { useTranslation } from 'react-i18next'
import { useConfig } from '../../hooks/use-config.mjs'
import { OPEN_SIDE_PANEL_CHAT_TYPE } from '../../background/side-panel-chat.mjs'

function supportsFocusGroup() {
  return typeof HTMLElement !== 'undefined' && 'focusGroup' in HTMLElement.prototype
}

function FloatingToolbar(props) {
  const { t } = useTranslation()
  const [selection, setSelection] = useState(props.selection)
  const [render, setRender] = useState(false)
  const [position] = useState(() => getClientPosition(props.container))
  const mountedRef = useRef(true)
  const tooltipId = useId()
  const positionTimerRef = useRef(null)
  const toolbarRef = useRef(null)

  const config = useConfig(() => {
    if (!mountedRef.current) return
    setRender(true)
    if (selection) {
      props.container.style.position = 'absolute'
      if (positionTimerRef.current !== null) clearTimeout(positionTimerRef.current)
      positionTimerRef.current = setTimeout(() => {
        positionTimerRef.current = null
        if (!mountedRef.current) return
        const left = Math.min(
          Math.max(0, window.innerWidth - props.container.offsetWidth - 30),
          Math.max(0, position.x),
        )
        props.container.style.left = left + 'px'
      })
    }
  })

  useLayoutEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (positionTimerRef.current !== null) {
        clearTimeout(positionTimerRef.current)
        positionTimerRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    if (isMobile()) {
      const selectionListener = () => {
        const currentSelection = window.getSelection()?.toString()
        if (currentSelection) setSelection(currentSelection)
      }
      document.addEventListener('selectionchange', selectionListener)
      return () => {
        document.removeEventListener('selectionchange', selectionListener)
      }
    }
  }, [])

  const onClose = useCallback(() => {
    if (positionTimerRef.current !== null) {
      clearTimeout(positionTimerRef.current)
      positionTimerRef.current = null
    }
    unmountComponentAtNode(props.container)
    props.container.remove()
  }, [props.container])

  if (!render || !selection) return <div />

  if (
    config.activeSelectionTools.length === 0 &&
    config.customSelectionTools.reduce((count, tool) => count + (tool.active ? 1 : 0), 0) === 0
  ) {
    return <div />
  }

  const handleToolbarKeyDown = (event) => {
    if (supportsFocusGroup() || !toolbarRef.current) return
    const buttons = Array.from(
      toolbarRef.current.querySelectorAll('button.chatgptbox-selection-toolbar-button'),
    )
    const currentIndex = buttons.indexOf(event.target)
    if (currentIndex === -1 || buttons.length === 0) return

    const isRtl = getComputedStyle(toolbarRef.current).direction === 'rtl'
    let nextIndex = null
    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + (isRtl ? -1 : 1) + buttons.length) % buttons.length
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (currentIndex + (isRtl ? 1 : -1) + buttons.length) % buttons.length
    } else if (event.key === 'Home') {
      nextIndex = 0
    } else if (event.key === 'End') {
      nextIndex = buttons.length - 1
    }
    if (nextIndex !== null) {
      event.preventDefault()
      buttons[nextIndex].focus()
    }
  }

  const tools = []
  const pushTool = (iconKey, name, payloadBuilder, keySuffix, description = '') => {
    const iconElement = toolsConfig[iconKey]?.icon
    if (!iconElement) return

    // Send synchronously inside the click handler so Chrome preserves the user
    // gesture required by chrome.sidePanel.open().
    const onClick = () => {
      const payload = payloadBuilder(selection)
      const sendResult = Browser.runtime.sendMessage({
        type: OPEN_SIDE_PANEL_CHAT_TYPE,
        data: payload,
      })
      if (sendResult && typeof sendResult.catch === 'function') {
        sendResult.catch((error) => {
          console.error('[SelectionToolbar] Failed to open side panel chat:', error)
        })
      }
      onClose()
    }

    if (iconElement.type === 'button') {
      tools.push(
        cloneElement(iconElement, {
          key: keySuffix,
          className: 'chatgptbox-selection-toolbar-button cgb-icon-btn',
          'aria-label': name,
          'aria-describedby': tooltipId,
          onClick,
        }),
      )
    } else {
      tools.push(
        <button
          key={keySuffix}
          type="button"
          className="chatgptbox-selection-toolbar-button cgb-icon-btn"
          aria-label={name}
          aria-describedby={tooltipId}
          onClick={onClick}
        >
          {cloneElement(iconElement, { size: 18, 'aria-hidden': 'true' })}
          <span id={tooltipId} role="tooltip" className="chatgptbox-selection-toolbar-tooltip">
            <strong>{name}</strong>
            {description && <span>{description}</span>}
          </span>
        </button>,
      )
    }
  }

  for (const key in toolsConfig) {
    if (config.activeSelectionTools.includes(key)) {
      const toolConfig = toolsConfig[key]
      pushTool(
        key,
        t(toolConfig.label),
        (selectedText) => ({ itemId: key, selectionText: selectedText }),
        `builtin-${key}`,
        toolConfig.description ? t(toolConfig.description) : '',
      )
    }
  }
  for (let idx = 0; idx < config.customSelectionTools.length; idx++) {
    const tool = config.customSelectionTools[idx]
    if (tool.active) {
      pushTool(
        tool.iconKey,
        tool.name,
        (selectedText) => ({ prompt: tool.prompt.replace('{{selection}}', selectedText) }),
        `custom-${idx}`,
        t('Run this custom action on the selected text'),
      )
    }
  }

  return (
    <div className="cgb-root" data-theme={config.themeMode}>
      <div
        ref={toolbarRef}
        role="toolbar"
        aria-label="Selection tools"
        className="chatgptbox-selection-toolbar"
        onKeyDown={handleToolbarKeyDown}
        {...{ focusgroup: 'toolbar wrap' }}
      >
        {tools}
      </div>
    </div>
  )
}

FloatingToolbar.propTypes = {
  selection: PropTypes.string.isRequired,
  container: PropTypes.object.isRequired,
}

export default FloatingToolbar
