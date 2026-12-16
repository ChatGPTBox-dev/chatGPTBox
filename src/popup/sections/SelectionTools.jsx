import { useTranslation } from 'react-i18next'
import { config as toolsConfig } from '../../content-script/selection-tools/index.mjs'
import PropTypes from 'prop-types'
import { useId, useState } from 'react'
import { defaultConfig } from '../../config/index.mjs'
import { PencilIcon, TrashIcon } from '@primer/octicons-react'
import { Switch } from '../../components/ui/Switch.jsx'

SelectionTools.propTypes = {
  config: PropTypes.object.isRequired,
  updateConfig: PropTypes.func.isRequired,
}

const defaultTool = {
  name: '',
  iconKey: 'explain',
  prompt: 'Explain this: {{selection}}',
  active: true,
}

export function SelectionTools({ config, updateConfig }) {
  const { t } = useTranslation()
  const nameId = useId()
  const iconId = useId()
  const promptId = useId()
  const [editing, setEditing] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [editingTool, setEditingTool] = useState(defaultTool)
  const [editingIndex, setEditingIndex] = useState(-1)

  const editingComponent = (
    <div className="cgb-settings-editor">
      <div className="cgb-settings-split">
        <div className="cgb-field">
          <label className="cgb-field__label" htmlFor={nameId}>
            {t('Name')}
          </label>
          <input
            id={nameId}
            className="cgb-input"
            type="text"
            value={editingTool.name}
            onChange={(e) => setEditingTool({ ...editingTool, name: e.target.value })}
          />
        </div>
        <div className="cgb-field">
          <label className="cgb-field__label" htmlFor={iconId}>
            {t('Icon')}
          </label>
          <select
            id={iconId}
            className="cgb-select"
            value={editingTool.iconKey}
            onChange={(e) => setEditingTool({ ...editingTool, iconKey: e.target.value })}
          >
            {defaultConfig.selectionTools.map((key) => (
              <option key={key} value={key}>
                {t(toolsConfig[key].label)}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="cgb-field">
        <label className="cgb-field__label" htmlFor={promptId}>
          {t('Prompt Template')}
        </label>
        <textarea
          id={promptId}
          className="cgb-textarea cgb-textarea--autogrow"
          placeholder={t('Explain this: {{selection}}')}
          value={editingTool.prompt}
          onChange={(e) => setEditingTool({ ...editingTool, prompt: e.target.value })}
        />
      </div>

      {errorMessage ? (
        <p className="cgb-field__error" role="alert">
          {errorMessage}
        </p>
      ) : null}

      <div className="cgb-settings-row">
        <button
          type="button"
          className="cgb-btn cgb-btn--primary cgb-btn--compact"
          onClick={(e) => {
            e.preventDefault()
            if (!editingTool.name) {
              setErrorMessage(t('Name is required'))
              return
            }
            if (!editingTool.prompt.includes('{{selection}}')) {
              setErrorMessage(t('Prompt template should include {{selection}}'))
              return
            }
            if (editingIndex === -1) {
              updateConfig({
                customSelectionTools: [...config.customSelectionTools, editingTool],
              })
            } else {
              const customSelectionTools = [...config.customSelectionTools]
              customSelectionTools[editingIndex] = editingTool
              updateConfig({ customSelectionTools })
            }
            setEditing(false)
          }}
        >
          {t('Save')}
        </button>
        <button
          type="button"
          className="cgb-btn cgb-btn--compact"
          onClick={(e) => {
            e.preventDefault()
            setEditing(false)
          }}
        >
          {t('Cancel')}
        </button>
      </div>
    </div>
  )

  return (
    <div className="cgb-settings-stack">
      <section className="cgb-card">
        <div className="cgb-settings-list">
          {config.selectionTools.map((key) => (
            <Switch
              key={key}
              label={t(toolsConfig[key].label)}
              checked={config.activeSelectionTools.includes(key)}
              onChange={(e) => {
                const checked = e.target.checked
                const activeSelectionTools = config.activeSelectionTools.filter((i) => i !== key)
                if (checked) activeSelectionTools.push(key)
                updateConfig({ activeSelectionTools })
              }}
            />
          ))}
        </div>

        {config.customSelectionTools.some((tool) => tool.name) ? (
          <>
            <hr className="cgb-settings-divider" />
            <div className="cgb-settings-list">
              {config.customSelectionTools.map(
                (tool, index) =>
                  tool.name &&
                  (editing && editingIndex === index ? (
                    <div key={index}>{editingComponent}</div>
                  ) : (
                    <div key={index} className="cgb-settings-list-item">
                      <label className="cgb-settings-list-item__label">
                        <input
                          type="checkbox"
                          role="switch"
                          className="cgb-switch"
                          checked={tool.active}
                          onChange={(e) => {
                            const customSelectionTools = [...config.customSelectionTools]
                            customSelectionTools[index] = { ...tool, active: e.target.checked }
                            updateConfig({ customSelectionTools })
                          }}
                          {...{ switch: '' }}
                        />
                        <span>{tool.name}</span>
                      </label>
                      <div className="cgb-settings-list-item__actions">
                        <button
                          type="button"
                          className="cgb-icon-btn"
                          title={t('Edit')}
                          aria-label={`${t('Edit')} ${tool.name}`}
                          onClick={(e) => {
                            e.preventDefault()
                            setEditing(true)
                            setEditingTool(tool)
                            setEditingIndex(index)
                            setErrorMessage('')
                          }}
                        >
                          <PencilIcon size={14} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="cgb-icon-btn"
                          title={t('Delete')}
                          aria-label={`${t('Delete')} ${tool.name}`}
                          onClick={(e) => {
                            e.preventDefault()
                            const customSelectionTools = [...config.customSelectionTools]
                            customSelectionTools.splice(index, 1)
                            updateConfig({ customSelectionTools })
                          }}
                        >
                          <TrashIcon size={14} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  )),
              )}
            </div>
          </>
        ) : null}

        {editing ? (
          editingIndex === -1 ? (
            editingComponent
          ) : null
        ) : (
          <div className="cgb-settings-row">
            <button
              type="button"
              className="cgb-btn cgb-btn--tonal cgb-btn--compact"
              onClick={(e) => {
                e.preventDefault()
                setEditing(true)
                setEditingTool(defaultTool)
                setEditingIndex(-1)
                setErrorMessage('')
              }}
            >
              {t('New')}
            </button>
          </div>
        )}
      </section>
    </div>
  )
}
