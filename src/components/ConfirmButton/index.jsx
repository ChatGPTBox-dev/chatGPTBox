import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import PropTypes from 'prop-types'
import { ConfirmDialog } from '../ui/ConfirmDialog.jsx'

ConfirmButton.propTypes = {
  onConfirm: PropTypes.func.isRequired,
  text: PropTypes.string.isRequired,
  description: PropTypes.string,
  className: PropTypes.string,
}

function ConfirmButton({ onConfirm, text, description, className = 'cgb-btn cgb-btn--danger' }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)

  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {text}
      </button>
      <ConfirmDialog
        open={open}
        title={text}
        description={description}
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

export default ConfirmButton
