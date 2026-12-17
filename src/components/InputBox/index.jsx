import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import PropTypes from 'prop-types'
import { isMobile } from '../../utils'
import { useTranslation } from 'react-i18next'
import { getUserConfig } from '../../config/index.mjs'
import { ArrowUpIcon, StopIcon } from '@primer/octicons-react'
import {
  clampInputHeight,
  DEFAULT_INPUT_HEIGHT,
  getKeyboardInputHeight,
  getPointerInputHeight,
  MIN_CONVERSATION_HEIGHT,
  MIN_INPUT_HEIGHT,
} from './resize.mjs'
import { shouldHandleInputAction } from './input-action.mjs'

export function InputBox({
  onSubmit,
  enabled,
  postMessage,
  reverseResizeDir,
  modelSelect,
  initialValue = '',
}) {
  const { t } = useTranslation()
  const autoId = useId()
  const [value, setValue] = useState(initialValue)
  const inputRef = useRef(null)
  const resizeHandleRef = useRef(null)
  const resizeStartRef = useRef(null)
  const hasTopResizeHandle = Boolean(reverseResizeDir && !isMobile())
  const [inputHeight, setInputHeight] = useState(DEFAULT_INPUT_HEIGHT)
  const [maxInputHeight, setMaxInputHeight] = useState(DEFAULT_INPUT_HEIGHT)
  const inputId = hasTopResizeHandle ? 'chatgptbox-independent-input' : autoId
  const inputHintId = `${inputId}-hint`

  useEffect(() => {
    const input = inputRef.current
    if (!input) return
    input.focus()
    input.setSelectionRange(input.value.length, input.value.length)
  }, [])

  const getMaxInputHeight = () => {
    const container = inputRef.current?.closest('.gpt-inner')
    const conversation = container?.querySelector('.markdown-body')
    const resizeHandle = resizeHandleRef.current

    if (!container || !conversation || !resizeHandle) return DEFAULT_INPUT_HEIGHT

    return Math.max(
      MIN_INPUT_HEIGHT,
      container.clientHeight -
        conversation.offsetTop -
        resizeHandle.offsetHeight -
        MIN_CONVERSATION_HEIGHT,
    )
  }

  useLayoutEffect(() => {
    if (!hasTopResizeHandle) return

    const updateResizeBounds = () => {
      const maxHeight = getMaxInputHeight()
      if (resizeStartRef.current) resizeStartRef.current.maxHeight = maxHeight
      setMaxInputHeight(maxHeight)
      setInputHeight((height) => clampInputHeight(height, maxHeight))
    }

    updateResizeBounds()
    window.addEventListener('resize', updateResizeBounds)
    return () => window.removeEventListener('resize', updateResizeBounds)
  }, [hasTopResizeHandle])

  useEffect(() => {
    if (enabled)
      getUserConfig().then((config) => {
        if (config.focusAfterAnswer) inputRef.current?.focus()
      })
  }, [enabled])

  const handleKeyDownOrClick = (e) => {
    e.stopPropagation()
    if (shouldHandleInputAction(e)) {
      e.preventDefault()
      if (enabled) {
        if (!value) return
        onSubmit(value)
        setValue('')
      } else {
        postMessage({ stop: true })
      }
    }
  }

  const handleResizePointerDown = (e) => {
    if (!e.isPrimary || e.button !== 0) return

    e.currentTarget.focus()
    e.preventDefault()
    const maxHeight = getMaxInputHeight()
    setMaxInputHeight(maxHeight)
    resizeStartRef.current = {
      pointerId: e.pointerId,
      height: inputRef.current.offsetHeight,
      y: e.clientY,
      maxHeight,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handleResizePointerMove = (e) => {
    const resizeStart = resizeStartRef.current
    if (!resizeStart || resizeStart.pointerId !== e.pointerId) return

    e.preventDefault()
    setInputHeight(
      getPointerInputHeight(resizeStart.height, resizeStart.y, e.clientY, resizeStart.maxHeight),
    )
  }

  const stopResizing = (e) => {
    if (resizeStartRef.current?.pointerId !== e.pointerId) return

    const restoreInputFocus = document.activeElement === e.currentTarget
    resizeStartRef.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    if (restoreInputFocus) inputRef.current?.focus()
  }

  const handleResizeKeyDown = (e) => {
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return

    const maxHeight = getMaxInputHeight()
    e.preventDefault()
    setMaxInputHeight(maxHeight)
    setInputHeight(
      (height) => getKeyboardInputHeight(height, e.key, maxHeight, e.shiftKey) ?? height,
    )
  }

  const submitButton = (
    <button
      type="button"
      className={`submit-button cgb-btn cgb-btn--compact ${
        hasTopResizeHandle ? 'cgb-composer__submit' : ''
      } ${enabled ? 'cgb-btn--primary' : 'cgb-btn--danger-solid'}`}
      title={enabled ? t('Ask') : t('Stop')}
      aria-label={enabled ? t('Ask') : t('Stop')}
      onClick={handleKeyDownOrClick}
    >
      {hasTopResizeHandle ? (
        enabled ? (
          <ArrowUpIcon size={18} aria-hidden="true" />
        ) : (
          <StopIcon size={16} aria-hidden="true" />
        )
      ) : enabled ? (
        t(modelSelect ? 'Send' : 'Ask')
      ) : (
        t('Stop')
      )}
    </button>
  )

  return (
    <div className={`input-box cgb-composer ${hasTopResizeHandle ? 'cgb-composer--panel' : ''}`}>
      {hasTopResizeHandle && (
        <div
          ref={resizeHandleRef}
          className="input-resize-handle"
          role="separator"
          aria-controls="chatgptbox-independent-input"
          aria-label={t('Resize input box')}
          aria-orientation="horizontal"
          aria-valuemax={maxInputHeight}
          aria-valuemin={MIN_INPUT_HEIGHT}
          aria-valuenow={inputHeight}
          tabIndex={0}
          onKeyDown={handleResizeKeyDown}
          onLostPointerCapture={stopResizing}
          onPointerCancel={stopResizing}
          onPointerDown={handleResizePointerDown}
          onPointerMove={handleResizePointerMove}
          onPointerUp={stopResizing}
        />
      )}
      <div
        className={[
          'cgb-composer__shell',
          hasTopResizeHandle ? 'input-resize-content cgb-composer__shell--panel' : '',
          modelSelect ? 'cgb-composer__shell--workspace' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        style={hasTopResizeHandle ? { height: `${inputHeight}px` } : undefined}
      >
        <label htmlFor={inputId} className="cgb-sr-only">
          {t('Type your question here')}
        </label>
        <textarea
          id={inputId}
          dir="auto"
          ref={inputRef}
          disabled={false}
          enterKeyHint="send"
          aria-describedby={hasTopResizeHandle ? inputHintId : undefined}
          className={
            hasTopResizeHandle ? 'interact-input' : 'interact-input cgb-textarea--autogrow'
          }
          style={{
            resize: hasTopResizeHandle ? 'none' : 'vertical',
            minHeight: `${MIN_INPUT_HEIGHT}px`,
          }}
          placeholder={
            hasTopResizeHandle
              ? t('Type your message...')
              : enabled
              ? t('Type your question here\nEnter to send, shift + enter to break line')
              : t('Type your question here\nEnter to stop generating\nShift + enter to break line')
          }
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={handleKeyDownOrClick}
        />
        {hasTopResizeHandle && (
          <div className="cgb-composer__hint" id={inputHintId}>
            <span>{enabled ? t('Enter to send') : t('Enter to stop generating')}</span>
            <span aria-hidden="true">·</span>
            <span>{t('Shift + Enter for a new line')}</span>
          </div>
        )}
        {modelSelect ? (
          <div className="cgb-composer__actions">
            {modelSelect}
            {submitButton}
          </div>
        ) : (
          submitButton
        )}
      </div>
    </div>
  )
}

InputBox.propTypes = {
  onSubmit: PropTypes.func.isRequired,
  enabled: PropTypes.bool.isRequired,
  reverseResizeDir: PropTypes.bool,
  initialValue: PropTypes.string,
  modelSelect: PropTypes.node,
  postMessage: PropTypes.func.isRequired,
}

export default InputBox
