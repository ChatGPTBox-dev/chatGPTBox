import { useEffect, useId, useRef } from 'react'
import PropTypes from 'prop-types'
import { XIcon } from '@primer/octicons-react'

/**
 * Top-layer non-blocking toast notification powered by native `popover="manual"`.
 * Replaces `react-toastify`. Pauses auto-dismiss while focused or hovered and announces via
 * `ariaNotify()` (progressive enhancement) or a live status region.
 */
export function ToastRegion({
  open,
  message,
  announcement,
  actions,
  autoCloseMs = 7000,
  regionLabel = 'Notifications',
  closeLabel = 'Close',
  themeMode = 'auto',
  onClose,
}) {
  const popoverRef = useRef(null)
  const timerRef = useRef(null)
  const pausedRef = useRef(false)
  const popoverId = useId()

  const clearTimer = () => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }

  const scheduleClose = () => {
    clearTimer()
    if (!open || !autoCloseMs || autoCloseMs <= 0 || pausedRef.current) return
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      onClose?.()
    }, autoCloseMs)
  }

  useEffect(() => {
    const el = popoverRef.current
    if (!el) return

    if (open) {
      try {
        if (typeof el.showPopover === 'function' && !el.matches(':popover-open')) {
          el.showPopover()
        }
      } catch {
        // Fallback for non-browser DOM test environments.
      }
      const spoken = announcement || (typeof message === 'string' ? message : '')
      if (spoken && typeof document?.ariaNotify === 'function') {
        try {
          document.ariaNotify(spoken)
        } catch {
          // Ignore ariaNotify errors if restricted.
        }
      }
      scheduleClose()
    } else {
      clearTimer()
      try {
        if (typeof el.hidePopover === 'function' && el.matches(':popover-open')) {
          el.hidePopover()
        }
      } catch {
        // Ignore in synthetic DOM environments.
      }
    }

    return () => clearTimer()
  }, [open, message, announcement, autoCloseMs])

  return (
    <div className="cgb-root" data-theme={themeMode}>
      <div
        ref={popoverRef}
        id={popoverId}
        role="region"
        aria-label={regionLabel}
        className="cgb-toast-popover"
        {...{ popover: 'manual' }}
        onMouseEnter={() => {
          pausedRef.current = true
          clearTimer()
        }}
        onMouseLeave={() => {
          pausedRef.current = false
          scheduleClose()
        }}
        onFocusCapture={() => {
          pausedRef.current = true
          clearTimer()
        }}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            pausedRef.current = false
            scheduleClose()
          }
        }}
      >
        <div className="cgb-toast__inner">
          <div className="cgb-toast__message" role="status" aria-live="polite">
            {message}
          </div>
          <div className="cgb-toast__actions">
            {actions}
            <button
              type="button"
              className="cgb-icon-btn"
              aria-label={closeLabel}
              popoverTarget={popoverId}
              popoverTargetAction="hide"
              onClick={() => onClose?.()}
            >
              <XIcon size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

ToastRegion.propTypes = {
  open: PropTypes.bool.isRequired,
  message: PropTypes.node.isRequired,
  announcement: PropTypes.string,
  actions: PropTypes.node,
  autoCloseMs: PropTypes.number,
  regionLabel: PropTypes.string,
  closeLabel: PropTypes.string,
  themeMode: PropTypes.string,
  onClose: PropTypes.func,
}

export default ToastRegion
