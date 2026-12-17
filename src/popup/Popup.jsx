import { useEffect, useRef, useState } from 'react'
import {
  defaultConfig,
  getPreferredLanguageKey,
  getUserConfig,
  setUserConfig,
} from '../config/index.mjs'
import './styles.scss'
import Browser from 'webextension-polyfill'
import { useTranslation } from 'react-i18next'
import {
  buildConfigRollbackPatch,
  mergeConfigUpdate,
  queueConfigWrite,
} from './popup-config-utils.mjs'
import { expandApiModeListConfigUpdate } from './api-mode-config-utils.mjs'
import { GeneralPart } from './sections/GeneralPart'
import { FeaturePages } from './sections/FeaturePages'
import { AdvancedPart } from './sections/AdvancedPart'
import { ModulesPart } from './sections/ModulesPart'
import { ApiModes } from './sections/ApiModes'
import { PreferencesPart } from './sections/PreferencesPart.jsx'
import { VideoSummarySettings } from './sections/VideoSummarySettings.jsx'
import ToolbarPopup from './ToolbarPopup.jsx'
import { Tabs } from '../components/ui/Tabs.jsx'

const logo = Browser.runtime.getURL('logo.png')

// eslint-disable-next-line react/prop-types
function Footer({ currentVersion }) {
  const { t } = useTranslation()

  return (
    <footer className="cgb-popup-footer">
      <div className="cgb-popup-footer__version">
        <span>{`${t('Current Version')}: ${currentVersion}`}</span>
      </div>
    </footer>
  )
}

function SettingsPage() {
  const { t, i18n } = useTranslation()
  const [config, setConfig] = useState(defaultConfig)
  const [configLoaded, setConfigLoaded] = useState(false)
  const [currentVersion, setCurrentVersion] = useState('')
  const [tabIndex, setTabIndex] = useState(0)
  const [modelTab, setModelTab] = useState(0)
  const initialConfigLoadGateRef = useRef(null)
  if (!initialConfigLoadGateRef.current) {
    initialConfigLoadGateRef.current = Promise.withResolvers()
  }
  const updateConfigRequestIdRef = useRef(0)
  const latestTouchedRequestByKeyRef = useRef({})
  const writeQueueRef = useRef(initialConfigLoadGateRef.current.promise)
  const persistedConfigRef = useRef(defaultConfig)
  const latestConfigRef = useRef(defaultConfig)

  // Most popup field edits are fire-and-forget. Callers that must abort
  // follow-up work on persist failure opt into propagateError.
  const updateConfig = async (value, options = {}) => {
    const rawValue = value && typeof value === 'object' ? value : {}
    const nextValue = expandApiModeListConfigUpdate(latestConfigRef.current, rawValue)
    const { propagateError = false } = options && typeof options === 'object' ? options : {}
    const requestId = ++updateConfigRequestIdRef.current
    for (const key of Object.keys(nextValue)) {
      latestTouchedRequestByKeyRef.current[key] = requestId
    }
    latestConfigRef.current = mergeConfigUpdate(latestConfigRef.current, nextValue)
    setConfig((currentConfig) => {
      return mergeConfigUpdate(currentConfig, nextValue)
    })
    const { writePromise, nextQueue } = queueConfigWrite(writeQueueRef.current, () =>
      setUserConfig(nextValue),
    )
    writeQueueRef.current = nextQueue
    try {
      await writePromise
      persistedConfigRef.current = mergeConfigUpdate(persistedConfigRef.current, nextValue)
      return { ok: true, error: null }
    } catch (error) {
      const rollbackPatch = buildConfigRollbackPatch(
        persistedConfigRef.current,
        nextValue,
        latestTouchedRequestByKeyRef.current,
        requestId,
      )
      if (Object.keys(rollbackPatch).length > 0) {
        latestConfigRef.current = mergeConfigUpdate(latestConfigRef.current, rollbackPatch)
        setConfig((currentConfig) => mergeConfigUpdate(currentConfig, rollbackPatch))
      }
      console.error('[popup] Failed to persist config update', error)
      if (propagateError) throw error
      return { ok: false, error }
    }
  }

  const getPersistedConfig = () => persistedConfigRef.current
  const getCommittedConfig = async () => {
    await writeQueueRef.current
    return persistedConfigRef.current
  }

  useEffect(() => {
    getPreferredLanguageKey().then((lang) => {
      i18n.changeLanguage(lang)
    })
    setCurrentVersion(Browser.runtime.getManifest().version.replace('v', ''))
    const initialConfigLoadGate = initialConfigLoadGateRef.current
    getUserConfig()
      .then((loadedConfig) => {
        persistedConfigRef.current = loadedConfig
        latestConfigRef.current = loadedConfig
        setConfig(loadedConfig)
      })
      .catch((error) => {
        console.error('[popup] Failed to load initial config', error)
      })
      .finally(() => {
        setConfigLoaded(true)
        initialConfigLoadGate.resolve()
      })
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = config.themeMode || 'auto'
  }, [config.themeMode])

  useEffect(() => {
    if (i18n.language) {
      document.documentElement.lang = i18n.language
    }
  }, [i18n.language])

  const tabItems = [
    {
      id: 'models',
      label: t('Models and providers'),
      content: (
        <Tabs
          ariaLabel={t('Models and providers')}
          selectedIndex={modelTab}
          onSelect={setModelTab}
          variant="pills"
          items={[
            {
              id: 'default-model',
              label: t('Default model'),
              content: (
                <GeneralPart
                  config={config}
                  updateConfig={updateConfig}
                  getPersistedConfig={getPersistedConfig}
                  getCommittedConfig={getCommittedConfig}
                  onEditApiModes={() => setModelTab(1)}
                />
              ),
            },
            {
              id: 'api-modes',
              label: t('API Modes'),
              content: <ApiModes config={config} updateConfig={updateConfig} />,
            },
          ]}
        />
      ),
    },
    {
      id: 'web-tools',
      label: t('Web tools'),
      content: <ModulesPart config={config} updateConfig={updateConfig} />,
    },
    {
      id: 'video-summary',
      label: t('Video summary'),
      content: <VideoSummarySettings config={config} updateConfig={updateConfig} />,
    },
    {
      id: 'preferences',
      label: t('Appearance and shortcuts'),
      content: (
        <div className="cgb-settings-stack">
          <PreferencesPart config={config} updateConfig={updateConfig} />
          <FeaturePages config={config} updateConfig={updateConfig} />
        </div>
      ),
    },
    {
      id: 'advanced',
      label: t('Advanced'),
      content: <AdvancedPart config={config} updateConfig={updateConfig} />,
    },
  ]

  return (
    <div
      className="cgb-root cgb-popup-shell container-page-mode"
      data-theme={config.themeMode || 'auto'}
    >
      <header className="cgb-popup-header">
        <div className="cgb-popup-header__brand">
          <img src={logo} alt="" width="24" height="24" className="cgb-popup-header__logo" />
          <h1 className="cgb-popup-header__title">LumoPage</h1>
        </div>
      </header>

      <main className="cgb-popup-main">
        {configLoaded ? (
          <form
            className="cgb-popup-form"
            onSubmit={(event) => {
              event.preventDefault()
            }}
          >
            <Tabs
              ariaLabel={t('Settings')}
              items={tabItems}
              selectedIndex={tabIndex}
              onSelect={setTabIndex}
              variant="underline"
            />
          </form>
        ) : null}
      </main>

      <Footer currentVersion={currentVersion} />
    </div>
  )
}

export default function Popup() {
  const isToolbarPopup = new URLSearchParams(window.location.search).get('popup') === 'true'
  return isToolbarPopup ? <ToolbarPopup /> : <SettingsPage />
}
