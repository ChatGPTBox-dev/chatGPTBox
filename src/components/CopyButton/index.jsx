import { useEffect, useRef, useState } from 'react'
import { CheckIcon, CopyIcon } from '@primer/octicons-react'
import PropTypes from 'prop-types'
import { useTranslation } from 'react-i18next'

CopyButton.propTypes = {
  contentFn: PropTypes.func.isRequired,
  size: PropTypes.number.isRequired,
  className: PropTypes.string,
  label: PropTypes.string,
}

function CopyButton({ className = '', contentFn, size, label }) {
  const { t } = useTranslation()
  const [status, setStatus] = useState('')
  const timerRef = useRef(null)

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current)
    }
  }, [])

  const onClick = async () => {
    const text = contentFn()
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      setStatus('copied')
    } catch {
      setStatus('failed')
    }
    if (timerRef.current !== null) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      setStatus('')
    }, 1500)
  }

  const accessibleLabel = label || t('Copy')

  return (
    <span className={`cgb-copy-wrap ${className}`.trim()}>
      <button
        type="button"
        title={accessibleLabel}
        aria-label={accessibleLabel}
        className="cgb-icon-btn gpt-util-icon"
        data-copy-state={status || undefined}
        onClick={onClick}
      >
        {status === 'copied' ? (
          <CheckIcon size={size} aria-hidden="true" />
        ) : (
          <CopyIcon size={size} aria-hidden="true" />
        )}
      </button>
      <span className="cgb-sr-only" role="status">
        {status === 'copied' ? t('Copied') : status === 'failed' ? t('Copy failed') : ''}
      </span>
    </span>
  )
}

export default CopyButton
