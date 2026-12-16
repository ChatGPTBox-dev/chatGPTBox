import { useEffect, useId, useRef } from 'react'
import PropTypes from 'prop-types'

function supportsNativeClosedBy() {
  return typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype
}

function isPointerOutsideDialog(event, dialog) {
  const rect = dialog.getBoundingClientRect()
  return (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  )
}

/**
 * Native modal `<dialog>` confirmation component.
 * Uses `showModal()`, `closedby="any"` (with pointer-bounds fallback), `<form method="dialog">`,
 * and puts `autoFocus` on the safe Cancel action for destructive confirmations.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  tone = 'danger',
  confirmDisabled = false,
  confirmDataAction,
  cancelDataAction,
  onConfirm,
  onCancel,
}) {
  const dialogRef = useRef(null)
  const titleId = useId()
  const descId = useId()

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    if (open) {
      if (!dialog.open) {
        if (typeof dialog.showModal === 'function') {
          dialog.showModal()
        } else {
          dialog.setAttribute('open', '')
        }
      }
    } else if (dialog.open || dialog.hasAttribute('open')) {
      if (typeof dialog.close === 'function') {
        dialog.close('')
      } else {
        dialog.removeAttribute('open')
      }
    }
  }, [open])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    const handleClose = () => {
      const value = dialog.returnValue
      dialog.returnValue = ''
      if (value === 'confirm') {
        onConfirm?.()
      } else {
        onCancel?.()
      }
    }

    dialog.addEventListener('close', handleClose)

    let removeFallback = null
    if (!supportsNativeClosedBy()) {
      let pressedOutside = false
      const onPointerDown = (event) => {
        pressedOutside = isPointerOutsideDialog(event, dialog)
      }
      const onPointerUp = (event) => {
        if (pressedOutside && isPointerOutsideDialog(event, dialog)) {
          dialog.close?.('')
        }
        pressedOutside = false
      }
      dialog.addEventListener('pointerdown', onPointerDown)
      dialog.addEventListener('pointerup', onPointerUp)
      removeFallback = () => {
        dialog.removeEventListener('pointerdown', onPointerDown)
        dialog.removeEventListener('pointerup', onPointerUp)
      }
    }

    return () => {
      dialog.removeEventListener('close', handleClose)
      removeFallback?.()
    }
  }, [onConfirm, onCancel])

  const confirmClass =
    tone === 'danger' ? 'cgb-btn cgb-btn--danger-solid' : 'cgb-btn cgb-btn--primary'

  return (
    <dialog
      ref={dialogRef}
      className="cgb-dialog"
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      {...{ closedby: 'any' }}
    >
      <form method="dialog" className="cgb-dialog__content">
        <h1 id={titleId} className="cgb-dialog__title">
          {title}
        </h1>
        {description ? (
          <p id={descId} className="cgb-dialog__body">
            {description}
          </p>
        ) : null}
        <div className="cgb-dialog__actions">
          <button
            type="submit"
            value="cancel"
            className="cgb-btn"
            data-action={cancelDataAction}
            autoFocus={open}
          >
            {cancelLabel}
          </button>
          <button
            type="submit"
            value="confirm"
            className={confirmClass}
            data-action={confirmDataAction}
            disabled={confirmDisabled}
          >
            {confirmLabel}
          </button>
        </div>
      </form>
    </dialog>
  )
}

ConfirmDialog.propTypes = {
  open: PropTypes.bool.isRequired,
  title: PropTypes.string.isRequired,
  description: PropTypes.string,
  confirmLabel: PropTypes.string.isRequired,
  cancelLabel: PropTypes.string.isRequired,
  tone: PropTypes.oneOf(['danger', 'primary']),
  confirmDisabled: PropTypes.bool,
  confirmDataAction: PropTypes.string,
  cancelDataAction: PropTypes.string,
  onConfirm: PropTypes.func.isRequired,
  onCancel: PropTypes.func.isRequired,
}

export default ConfirmDialog
