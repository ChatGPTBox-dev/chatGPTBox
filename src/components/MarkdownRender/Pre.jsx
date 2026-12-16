import { useEffect, useRef, useState } from 'react'
import CopyButton from '../CopyButton'
import PropTypes from 'prop-types'
import { changeChildrenFontSize } from '../../utils'

export function Pre({ className, children }) {
  const preRef = useRef(null)
  const [fontSize, setFontSize] = useState(14)
  const sizeList = [10, 12, 14, 16, 18]

  useEffect(() => {
    if (preRef.current?.childNodes?.[1]) {
      changeChildrenFontSize(preRef.current.childNodes[1], fontSize + 'px')
    }
  }, [fontSize, children])

  return (
    <pre
      className={className}
      ref={preRef}
      role="region"
      aria-label="Code block"
      tabIndex={0}
      style={{ position: 'relative' }}
    >
      <span className="code-corner-util gpt-util-group">
        <select
          name="codeFontSize"
          className="cgb-code-size-select"
          aria-label="Code font size"
          value={fontSize}
          onChange={(e) => {
            setFontSize(Number(e.target.value))
          }}
        >
          {sizeList.map((size) => (
            <option value={size} key={size}>
              {size}px
            </option>
          ))}
        </select>
        <CopyButton
          contentFn={() => preRef.current?.childNodes?.[1]?.textContent || ''}
          size={14}
        />
      </span>
      {children}
    </pre>
  )
}

Pre.propTypes = {
  className: PropTypes.string,
  children: PropTypes.node.isRequired,
}
