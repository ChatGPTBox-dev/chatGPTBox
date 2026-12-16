import { useEffect, useRef, useState } from 'react'
import {
  defaultConfig,
  getPreferredLanguageKey,
  getUserConfig,
  setUserConfig,
} from '../config/index.mjs'
import './styles.scss'
import { MarkGithubIcon } from '@primer/octicons-react'
import Browser from 'webextension-polyfill'
import { isMobile } from '../utils/index.mjs'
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
import { Tabs } from '../components/ui/Tabs.jsx'

const logo = Browser.runtime.getURL('logo.png')

// eslint-disable-next-line react/prop-types
function Footer({ currentVersion, latestVersion }) {
  const { t } = useTranslation()

  return (
    <footer className="cgb-popup-footer">
      <div className="cgb-popup-footer__version">
        <span>{`${t('Current Version')}: ${currentVersion}`}</span>
        {currentVersion && latestVersion ? (
          currentVersion >= latestVersion ? (
            <span className="cgb-badge cgb-badge--success">{t('Latest')}</span>
          ) : (
            <a
              className="cgb-badge cgb-badge--accent"
              href={'https://github.com/ChatGPTBox-dev/chatGPTBox/releases/tag/v' + latestVersion}
              target="_blank"
              rel="nofollow noopener noreferrer"
            >
              {`${t('Latest')}: ${latestVersion}`}
            </a>
          )
        ) : null}
      </div>
      <a
        className="cgb-popup-footer__link"
        href="https://github.com/ChatGPTBox-dev/chatGPTBox"
        target="_blank"
        rel="nofollow noopener noreferrer"
      >
        <span>{t('Help | Changelog ')}</span>
        <MarkGithubIcon size={15} aria-hidden="true" />
      </a>
    </footer>
  )
}

function Popup() {
  const { t, i18n } = useTranslation()
  const [config, setConfig] = useState(defaultConfig)
  const [configLoaded, setConfigLoaded] = useState(false)
  const [currentVersion, setCurrentVersion] = useState('')
  const [latestVersion, setLatestVersion] = useState('')
  const [tabIndex, setTabIndex] = useState(0)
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
    fetch('https://api.github.com/repos/ChatGPTBox-dev/chatGPTBox/releases/latest')
      .then((response) => response.json())
      .then((data) => {
        if (data?.tag_name) setLatestVersion(data.tag_name.replace('v', ''))
      })
      .catch(() => {
        // Ignore offline or rate-limited GitHub release checks.
      })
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

  const search = new URLSearchParams(window.location.search)
  const isPopupMode = !isMobile() && search.get('popup') === 'true'

  const tabItems = [
    {
      id: 'general',
      label: t('General'),
      content: (
        <GeneralPart
          config={config}
          updateConfig={updateConfig}
          getPersistedConfig={getPersistedConfig}
          getCommittedConfig={getCommittedConfig}
          setTabIndex={setTabIndex}
        />
      ),
    },
    {
      id: 'feature-pages',
      label: t('Feature Pages'),
      content: <FeaturePages config={config} updateConfig={updateConfig} />,
    },
    {
      id: 'modules',
      label: t('Modules'),
      content: <ModulesPart config={config} updateConfig={updateConfig} />,
    },
    {
      id: 'advanced',
      label: t('Advanced'),
      content: <AdvancedPart config={config} updateConfig={updateConfig} />,
    },
  ]

  return (
    <div
      className={`cgb-root cgb-popup-shell ${
        isPopupMode ? 'container-popup-mode' : 'container-page-mode'
      }`}
      data-theme={config.themeMode || 'auto'}
    >
      <header className="cgb-popup-header">
        <div className="cgb-popup-header__brand">
          <img src={logo} alt="" width="24" height="24" className="cgb-popup-header__logo" />
          <h1 className="cgb-popup-header__title">ChatGPTBox</h1>
        </div>
        {currentVersion ? <span className="cgb-badge">v{currentVersion}</span> : null}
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
              ariaLabel="Settings sections"
              items={tabItems}
              selectedIndex={tabIndex}
              onSelect={setTabIndex}
              variant="underline"
            />
          </form>
        ) : null}
      </main>

      <Footer currentVersion={currentVersion} latestVersion={latestVersion} />
    </div>
  )
}

export default Popup
