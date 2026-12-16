import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { parseFloatWithClamp, parseIntWithClamp } from '../../utils/index.mjs'
import { getModelValue } from '../../utils/model-name-convert.mjs'
import { isUsingAzureOpenAiApiModel } from '../../config/index.mjs'
import { canApplyTemperatureOverride } from '../../services/apis/temperature-params.mjs'
import PropTypes from 'prop-types'
import Browser from 'webextension-polyfill'
import { Tabs } from '../../components/ui/Tabs.jsx'
import { Switch } from '../../components/ui/Switch.jsx'

ApiParams.propTypes = {
  config: PropTypes.object.isRequired,
  updateConfig: PropTypes.func.isRequired,
}

function ApiParams({ config, updateConfig }) {
  const { t } = useTranslation()
  const maxRespId = useId()
  const maxConvId = useId()
  const tempId = useId()
  const temperatureOverrideEnabled = config.temperatureOverrideEnabled === true
  // Azure deployment names are opaque aliases, not canonical model identifiers.
  const selectedModel = isUsingAzureOpenAiApiModel(config)
    ? null
    : config.modelName === 'customModel' && !config.apiMode
    ? config.customModelName
    : getModelValue(config)
  const temperatureOverrideAvailable = canApplyTemperatureOverride(selectedModel)

  return (
    <section className="cgb-card">
      <div className="cgb-field">
        <label className="cgb-field__label" htmlFor={maxRespId}>
          <span>{t('Max Response Token Length')}</span>
          <span className="cgb-range-value">{config.maxResponseTokenLength}</span>
        </label>
        <input
          id={maxRespId}
          className="cgb-range"
          type="range"
          min="100"
          max="40000"
          step="100"
          value={config.maxResponseTokenLength}
          onChange={(e) => {
            const value = parseIntWithClamp(e.target.value, 1000, 100, 40000)
            updateConfig({ maxResponseTokenLength: value })
          }}
        />
      </div>

      <div className="cgb-field">
        <label className="cgb-field__label" htmlFor={maxConvId}>
          <span>{t('Max Conversation Length')}</span>
          <span className="cgb-range-value">{config.maxConversationContextLength}</span>
        </label>
        <input
          id={maxConvId}
          className="cgb-range"
          type="range"
          min="0"
          max="100"
          step="1"
          value={config.maxConversationContextLength}
          onChange={(e) => {
            const value = parseIntWithClamp(e.target.value, 9, 0, 100)
            updateConfig({ maxConversationContextLength: value })
          }}
        />
      </div>

      <hr className="cgb-settings-divider" />

      <Switch
        label={t('Override provider temperature')}
        checked={temperatureOverrideEnabled}
        hint={
          !temperatureOverrideEnabled
            ? t('The temperature parameter is not sent. The provider or model default is used.')
            : !temperatureOverrideAvailable
            ? t(
                'The current model does not accept a custom temperature. The parameter will not be sent.',
              )
            : undefined
        }
        onChange={(e) => {
          updateConfig({ temperatureOverrideEnabled: e.target.checked })
        }}
      />

      {temperatureOverrideEnabled && temperatureOverrideAvailable ? (
        <div className="cgb-field">
          <label className="cgb-field__label" htmlFor={tempId}>
            <span>{t('Temperature')}</span>
            <span className="cgb-range-value">{config.temperature}</span>
          </label>
          <input
            id={tempId}
            className="cgb-range"
            type="range"
            min="0"
            max="2"
            step="0.1"
            value={config.temperature}
            onChange={(e) => {
              const value = parseFloatWithClamp(e.target.value, 1, 0, 2)
              updateConfig({ temperature: value })
            }}
          />
        </div>
      ) : null}
    </section>
  )
}

ApiUrl.propTypes = {
  config: PropTypes.object.isRequired,
  updateConfig: PropTypes.func.isRequired,
}

function ApiUrl({ config, updateConfig }) {
  const { t } = useTranslation()
  const webUrlId = useId()
  const webPathId = useId()
  const openaiUrlId = useId()
  const anthropicUrlId = useId()

  return (
    <section className="cgb-card">
      <div className="cgb-field">
        <label className="cgb-field__label" htmlFor={webUrlId}>
          {t('Custom ChatGPT Web API Url')}
        </label>
        <input
          id={webUrlId}
          className="cgb-input"
          type="url"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          value={config.customChatGptWebApiUrl}
          onChange={(e) => {
            updateConfig({ customChatGptWebApiUrl: e.target.value })
          }}
        />
      </div>

      <div className="cgb-field">
        <label className="cgb-field__label" htmlFor={webPathId}>
          {t('Custom ChatGPT Web API Path')}
        </label>
        <input
          id={webPathId}
          className="cgb-input"
          type="text"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          value={config.customChatGptWebApiPath}
          onChange={(e) => {
            updateConfig({ customChatGptWebApiPath: e.target.value })
          }}
        />
      </div>

      <div className="cgb-field">
        <label className="cgb-field__label" htmlFor={openaiUrlId}>
          {t('Custom OpenAI API Url')}
        </label>
        <input
          id={openaiUrlId}
          className="cgb-input"
          type="url"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          value={config.customOpenAiApiUrl}
          onChange={(e) => {
            updateConfig({ customOpenAiApiUrl: e.target.value })
          }}
        />
      </div>

      <div className="cgb-field">
        <label className="cgb-field__label" htmlFor={anthropicUrlId}>
          {t('Custom Anthropic API Url')}
        </label>
        <input
          id={anthropicUrlId}
          className="cgb-input"
          type="url"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          value={config.customAnthropicApiUrl}
          onChange={(e) => {
            updateConfig({ customAnthropicApiUrl: e.target.value })
          }}
        />
      </div>
    </section>
  )
}

Others.propTypes = {
  config: PropTypes.object.isRequired,
  updateConfig: PropTypes.func.isRequired,
}

function Others({ config, updateConfig }) {
  const { t } = useTranslation()
  const siteRegexId = useId()
  const inputQueryId = useId()
  const appendQueryId = useId()
  const prependQueryId = useId()

  return (
    <div className="cgb-settings-stack">
      <section className="cgb-card">
        <Switch
          label={t(
            'Disable web mode history for better privacy protection, but it will result in unavailable conversations after a period of time',
          )}
          checked={config.disableWebModeHistory}
          onChange={(e) => {
            updateConfig({ disableWebModeHistory: e.target.checked })
          }}
        />
        <Switch
          label={t('Hide context menu of this extension')}
          checked={config.hideContextMenu}
          onChange={async (e) => {
            const checked = e.target.checked
            const result = await updateConfig({ hideContextMenu: checked })
            if (!result?.ok) return
            Browser.runtime.sendMessage({
              type: 'REFRESH_MENU',
            })
          }}
        />
      </section>

      <section className="cgb-card">
        <div className="cgb-field">
          <label className="cgb-field__label" htmlFor={siteRegexId}>
            {t('Custom Site Regex')}
          </label>
          <input
            id={siteRegexId}
            className="cgb-input"
            type="text"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            value={config.siteRegex}
            onChange={(e) => {
              updateConfig({ siteRegex: e.target.value })
            }}
          />
        </div>

        <Switch
          label={t(
            'Exclusively use Custom Site Regex for website matching, ignoring built-in rules',
          )}
          checked={config.useSiteRegexOnly}
          onChange={(e) => {
            updateConfig({ useSiteRegexOnly: e.target.checked })
          }}
        />

        <hr className="cgb-settings-divider" />

        <div className="cgb-field">
          <label className="cgb-field__label" htmlFor={inputQueryId}>
            {t('Input Query')}
          </label>
          <input
            id={inputQueryId}
            className="cgb-input"
            type="text"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            value={config.inputQuery}
            onChange={(e) => {
              updateConfig({ inputQuery: e.target.value })
            }}
          />
        </div>

        <div className="cgb-field">
          <label className="cgb-field__label" htmlFor={appendQueryId}>
            {t('Append Query')}
          </label>
          <input
            id={appendQueryId}
            className="cgb-input"
            type="text"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            value={config.appendQuery}
            onChange={(e) => {
              updateConfig({ appendQuery: e.target.value })
            }}
          />
        </div>

        <div className="cgb-field">
          <label className="cgb-field__label" htmlFor={prependQueryId}>
            {t('Prepend Query')}
          </label>
          <input
            id={prependQueryId}
            className="cgb-input"
            type="text"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            value={config.prependQuery}
            onChange={(e) => {
              updateConfig({ prependQuery: e.target.value })
            }}
          />
        </div>
      </section>
    </div>
  )
}

AdvancedPart.propTypes = {
  config: PropTypes.object.isRequired,
  updateConfig: PropTypes.func.isRequired,
}

export function AdvancedPart({ config, updateConfig }) {
  const { t } = useTranslation()

  const items = [
    {
      id: 'api-params',
      label: t('API Params'),
      content: <ApiParams config={config} updateConfig={updateConfig} />,
    },
    {
      id: 'api-url',
      label: t('API Url'),
      content: <ApiUrl config={config} updateConfig={updateConfig} />,
    },
    {
      id: 'others',
      label: t('Others'),
      content: <Others config={config} updateConfig={updateConfig} />,
    },
  ]

  return <Tabs ariaLabel={t('Advanced')} items={items} variant="pills" />
}
