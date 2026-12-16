import { useState } from 'react'
import PropTypes from 'prop-types'
import { useTranslation } from 'react-i18next'
import { TrashIcon } from '@primer/octicons-react'
import { ConfirmDialog } from '../ui/ConfirmDialog.jsx'

DeleteButton.propTypes = {
  onConfirm: PropTypes.func.isRequired,
  size: PropTypes.number.isRequired,
  text: PropTypes.string.isRequired,
}

function DeleteButton({ onConfirm, size, text }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)

  return (
    <>
      <button
        type="button"
        title={text}
        aria-label={text}
        className="cgb-icon-btn gpt-util-icon"
        onClick={(event) => {
          event.stopPropagation()
          setOpen(true)
        }}
      >
        <TrashIcon size={size} aria-hidden="true" />
      </button>
      <ConfirmDialog
        open={open}
        title={text}
        confirmLabel={t('Confirm')}
        cancelLabel={t('Cancel')}
        tone="danger"
        onConfirm={() => {
          setOpen(false)
          onConfirm()
        }}
        onCancel={() => setOpen(false)}
      />
    </>
  )
}

export default DeleteButton
