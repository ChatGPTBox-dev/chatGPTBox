import { useTranslation } from 'react-i18next'
import { useEffect, useState } from 'react'
import { isEdge, isMobile, openUrl } from '../../utils/index.mjs'
import Browser from 'webextension-polyfill'
import PropTypes from 'prop-types'
import { Switch } from '../../components/ui/Switch.jsx'

FeaturePages.propTypes = {
  config: PropTypes.object.isRequired,
  updateConfig: PropTypes.func.isRequired,
}

export function FeaturePages({ config, updateConfig }) {
  const { t } = useTranslation()
  const [backgroundPermission, setBackgroundPermission] = useState(false)

  useEffect(() => {
    if (isMobile()) return
    let cancelled = false
    Browser.permissions
      .contains({ permissions: ['background'] })
      .then((result) => {
        if (!cancelled) setBackgroundPermission(result)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div className="cgb-settings-stack">
      <section className="cgb-card">
        <h2 className="cgb-card__title">{t('Feature Pages')}</h2>
        <div className="cgb-settings-row">
          <button
            type="button"
            className="cgb-btn cgb-btn--primary"
            onClick={() => {
              Browser.runtime.sendMessage({
                type: 'OPEN_URL',
                data: {
                  url: Browser.runtime.getURL('IndependentPanel.html'),
                },
              })
            }}
          >
            {t('Open Conversation Page')}
          </button>
          {!isMobile() && (
            <button
              type="button"
              className="cgb-btn cgb-btn--tonal"
              onClick={() => {
                Browser.runtime.sendMessage({
                  type: 'OPEN_CHAT_WINDOW',
                  data: {},
                })
              }}
            >
              {t('Open Conversation Window')}
            </button>
          )}
          {!isMobile() && (
            <button
              type="button"
              className="cgb-btn"
              onClick={() => {
                if (isEdge()) openUrl('edge://extensions/shortcuts')
                else openUrl('chrome://extensions/shortcuts')
              }}
            >
              {t('Keyboard Shortcuts')}
            </button>
          )}
        </div>
      </section>

      {!isMobile() && (
        <section className="cgb-card">
          <Switch
            label={t('Keep Conversation Window in Background')}
            checked={backgroundPermission}
            onChange={(e) => {
              const checked = e.target.checked
              if (checked)
                Browser.permissions.request({ permissions: ['background'] }).then((result) => {
                  setBackgroundPermission(result)
                })
              else
                Browser.permissions.remove({ permissions: ['background'] }).then((result) => {
                  setBackgroundPermission(result)
                })
            }}
          />
          <Switch
            label={t('Always Create New Conversation Window')}
            checked={config.alwaysCreateNewConversationWindow}
            onChange={(e) => {
              updateConfig({ alwaysCreateNewConversationWindow: e.target.checked })
            }}
          />
        </section>
      )}
    </div>
  )
}
