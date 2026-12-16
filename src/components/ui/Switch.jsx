import { useId } from 'react'
import PropTypes from 'prop-types'

/**
 * Accessible native switch control built on `<input type="checkbox" role="switch" switch>`.
 */
export function Switch({
  id: providedId,
  checked,
  disabled = false,
  label,
  hint,
  onChange,
  className = '',
}) {
  const autoId = useId()
  const inputId = providedId || autoId
  const hintId = hint ? `${inputId}-hint` : undefined

  return (
    <div className={`cgb-toggle-group ${className}`.trim()}>
      <label className="cgb-toggle-row" htmlFor={inputId}>
        <span className="cgb-toggle-row__label">{label}</span>
        <input
          id={inputId}
          type="checkbox"
          role="switch"
          className="cgb-switch"
          checked={Boolean(checked)}
          disabled={disabled}
          aria-describedby={hintId}
          onChange={onChange}
          {...{ switch: '' }}
        />
      </label>
      {hint ? (
        <p id={hintId} className="cgb-field__hint">
          {hint}
        </p>
      ) : null}
    </div>
  )
}

Switch.propTypes = {
  id: PropTypes.string,
  checked: PropTypes.bool,
  disabled: PropTypes.bool,
  label: PropTypes.node.isRequired,
  hint: PropTypes.node,
  onChange: PropTypes.func.isRequired,
  className: PropTypes.string,
}

export default Switch
