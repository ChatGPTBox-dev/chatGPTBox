import { useId } from 'react'
import PropTypes from 'prop-types'
import Browser from 'webextension-polyfill'
import { useTranslation } from 'react-i18next'
import { ThemeMode, TriggerMode } from '../../config/index.mjs'
import { languageList } from '../../config/language.mjs'
import { config as menuConfig } from '../../content-script/menu-tools'

export function PreferencesPart({ config, updateConfig }) {
  const { t, i18n } = useTranslation()
  const languageSelectId = useId()
  const clickIconSelectId = useId()
  return (
    <section className="cgb-card">
      <fieldset className="cgb-field">
        <legend className="cgb-field__label">{t('Theme')}</legend>
        <div className="cgb-segmented">
          {Object.entries(ThemeMode).map(([key, desc]) => (
            <label key={key} className="cgb-segmented__option">
              <input
                type="radio"
                name="themeMode"
                value={key}
                checked={config.themeMode === key}
                onChange={(e) => {
                  updateConfig({ themeMode: e.target.value })
                }}
              />
              <span>{t(desc)}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="cgb-field">
        <legend className="cgb-field__label">{t('Triggers')}</legend>
        <div className="cgb-segmented">
          {Object.entries(TriggerMode).map(([key, desc]) => (
            <label key={key} className="cgb-segmented__option">
              <input
                type="radio"
                name="triggerMode"
                value={key}
                checked={config.triggerMode === key}
                onChange={(e) => {
                  updateConfig({ triggerMode: e.target.value })
                }}
              />
              <span>{t(desc)}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="cgb-settings-split">
        <div className="cgb-field">
          <label className="cgb-field__label" htmlFor={languageSelectId}>
            {t('Preferred Language')}
          </label>
          <select
            id={languageSelectId}
            className="cgb-select"
            required
            value={config.preferredLanguage}
            onChange={(e) => {
              const preferredLanguageKey = e.target.value
              updateConfig({ preferredLanguage: preferredLanguageKey })

              let lang
              if (preferredLanguageKey === 'auto') lang = config.userLanguage
              else lang = preferredLanguageKey
              i18n.changeLanguage(lang)

              Browser.tabs.query({}).then((tabs) => {
                tabs.forEach((tab) => {
                  Browser.tabs
                    .sendMessage(tab.id, {
                      type: 'CHANGE_LANG',
                      data: {
                        lang,
                      },
                    })
                    .catch(() => {})
                })
              })
            }}
          >
            {Object.entries(languageList).map(([k, v]) => (
              <option value={k} key={k}>
                {v.native}
              </option>
            ))}
          </select>
        </div>

        <div className="cgb-field">
          <label className="cgb-field__label" htmlFor={clickIconSelectId}>
            {t('When Icon Clicked')}
          </label>
          <select
            id={clickIconSelectId}
            className="cgb-select"
            required
            value={config.clickIconAction}
            onChange={(e) => {
              updateConfig({ clickIconAction: e.target.value })
            }}
          >
            <option value="popup">{t('Open quick actions')}</option>
            {Object.entries(menuConfig).map(([k, v]) => (
              <option value={k} key={k}>
                {t(v.label)}
              </option>
            ))}
          </select>
        </div>
      </div>
    </section>
  )
}

PreferencesPart.propTypes = {
  config: PropTypes.object.isRequired,
  updateConfig: PropTypes.func.isRequired,
}
