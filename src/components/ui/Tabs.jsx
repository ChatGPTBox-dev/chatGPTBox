import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import PropTypes from 'prop-types'

function supportsFocusGroup() {
  return typeof HTMLElement !== 'undefined' && 'focusGroup' in HTMLElement.prototype
}

/**
 * Accessible native-pattern Tabs component.
 * Uses ARIA tablist semantics, `focusgroup="tablist nomemory"` with roving-tabindex fallback,
 * `hidden="until-found"` with `beforematch` sync for Find-in-Page, and border-based active indicator.
 *
 * Arrow/Home/End keys are always handled explicitly: native `focusgroup="tablist"` does not
 * move focus between tabs that carry `tabindex="-1"` (the roving-tabindex markup this component
 * emits for the fallback path), so relying on it alone leaves keyboard users stranded.
 */
export function Tabs({
  items,
  selectedIndex: controlledIndex,
  defaultIndex = 0,
  onSelect,
  ariaLabel,
  variant = 'underline',
  className = '',
  keepMounted = true,
}) {
  const baseId = useId()
  const [uncontrolledIndex, setUncontrolledIndex] = useState(defaultIndex)
  const isControlled = typeof controlledIndex === 'number'
  const activeIndex = isControlled ? controlledIndex : uncontrolledIndex
  const safeIndex = items.length > 0 ? Math.max(0, Math.min(activeIndex, items.length - 1)) : 0

  const tabRefs = useRef([])
  const panelRefs = useRef([])
  // Set while a keyboard handler moves focus itself, so the focus listener does
  // not select the same tab a second time (which would double-fire onSelect).
  const keyboardFocusRef = useRef(false)

  const selectIndex = (nextIndex) => {
    if (nextIndex < 0 || nextIndex >= items.length) return
    if (!isControlled) setUncontrolledIndex(nextIndex)
    onSelect?.(nextIndex)
  }

  useLayoutEffect(() => {
    panelRefs.current.forEach((panel, index) => {
      if (!panel) return
      if (index === safeIndex) {
        panel.removeAttribute('hidden')
      } else {
        panel.setAttribute('hidden', 'until-found')
      }
    })
  }, [safeIndex, items.length])

  useEffect(() => {
    const activeTab = tabRefs.current[safeIndex]
    if (activeTab && typeof activeTab.scrollIntoView === 'function') {
      try {
        activeTab.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      } catch {
        // Ignore scrollIntoView errors in synthetic DOM environments.
      }
    }
  }, [safeIndex])

  useLayoutEffect(() => {
    panelRefs.current.forEach((panel, index) => {
      if (!panel) return
      if (index === safeIndex) {
        panel.removeAttribute('hidden')
      } else {
        panel.setAttribute('hidden', 'until-found')
      }
    })
  }, [safeIndex, items.length])

  useEffect(() => {
    const cleanups = []
    panelRefs.current.forEach((panel, index) => {
      if (!panel) return
      const onBeforeMatch = () => {
        selectIndex(index)
      }
      panel.addEventListener('beforematch', onBeforeMatch)
      cleanups.push(() => panel.removeEventListener('beforematch', onBeforeMatch))
    })
    return () => {
      for (const cleanup of cleanups) cleanup()
    }
  }, [items.length, isControlled, onSelect])

  const handleTabKeyDown = (event, index) => {
    const listEl = event.currentTarget.parentElement
    const isRtl = listEl ? getComputedStyle(listEl).direction === 'rtl' : false
    let nextIndex = null

    if (event.key === 'ArrowRight') {
      nextIndex = (index + (isRtl ? -1 : 1) + items.length) % items.length
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (index + (isRtl ? 1 : -1) + items.length) % items.length
    } else if (event.key === 'Home') {
      nextIndex = 0
    } else if (event.key === 'End') {
      nextIndex = items.length - 1
    }

    if (nextIndex !== null) {
      // Always handle it here: native focusgroup does not move focus between
      // `tabindex="-1"` tabs, and preventing default stops it from also acting.
      event.preventDefault()
      keyboardFocusRef.current = true
      selectIndex(nextIndex)
      tabRefs.current[nextIndex]?.focus()
      keyboardFocusRef.current = false
    }
  }

  const tablistClass = variant === 'pills' ? 'cgb-tablist cgb-tablist--pills' : 'cgb-tablist'

  return (
    <div className={`cgb-tabs ${className}`.trim()}>
      <div
        role="tablist"
        aria-label={ariaLabel}
        className={tablistClass}
        {...{ focusgroup: 'tablist nomemory' }}
      >
        {items.map((item, index) => {
          const isSelected = index === safeIndex
          const tabId = `${baseId}-tab-${item.id || index}`
          const extraAttrs = isSelected ? { focusgroupstart: '' } : {}
          return (
            <button
              key={item.id || index}
              ref={(el) => {
                tabRefs.current[index] = el
              }}
              id={tabId}
              type="button"
              role="tab"
              className="cgb-tab"
              aria-selected={isSelected ? 'true' : 'false'}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => selectIndex(index)}
              onFocus={() => {
                // Focus moved by the arrow-key handler already selected the tab;
                // selecting again here would fire onSelect twice for controlled use.
                if (keyboardFocusRef.current) return
                if (supportsFocusGroup() && index !== safeIndex) selectIndex(index)
              }}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              {...extraAttrs}
            >
              {item.icon ? <span aria-hidden="true">{item.icon}</span> : null}
              <span>{item.label}</span>
            </button>
          )
        })}
      </div>

      {items.map((item, index) => {
        const isSelected = index === safeIndex
        const tabId = `${baseId}-tab-${item.id || index}`
        if (!keepMounted && !isSelected) return null
        return (
          <div
            key={item.id || index}
            ref={(el) => {
              panelRefs.current[index] = el
            }}
            role="tabpanel"
            aria-labelledby={tabId}
            className="cgb-tabpanel"
            hidden={isSelected ? undefined : 'until-found'}
          >
            <div className="cgb-tabpanel__body">{item.content}</div>
          </div>
        )
      })}
    </div>
  )
}

Tabs.propTypes = {
  items: PropTypes.arrayOf(
    PropTypes.shape({
      id: PropTypes.string,
      label: PropTypes.node.isRequired,
      icon: PropTypes.node,
      content: PropTypes.node.isRequired,
    }),
  ).isRequired,
  selectedIndex: PropTypes.number,
  defaultIndex: PropTypes.number,
  onSelect: PropTypes.func,
  ariaLabel: PropTypes.string.isRequired,
  variant: PropTypes.oneOf(['underline', 'pills']),
  className: PropTypes.string,
  keepMounted: PropTypes.bool,
}

export default Tabs
