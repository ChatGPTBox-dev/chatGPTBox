import { useEffect, useState } from 'react'
import {
  ArrowUpRightIcon,
  CommentDiscussionIcon,
  GearIcon,
  VideoIcon,
} from '@primer/octicons-react'
import Browser from 'webextension-polyfill'
import { useTranslation } from 'react-i18next'
import { getPreferredLanguageKey } from '../config/index.mjs'
import { useConfig } from '../hooks/use-config.mjs'
import {
  OPEN_TOOLBAR_WORKSPACE_TYPE,
  TOOLBAR_VIDEO_SUMMARY_AVAILABLE_TYPE,
} from '../video-summary/side-panel-contract.mjs'

export default function ToolbarPopup() {
  const { t, i18n } = useTranslation()
  const config = useConfig()
  const [tab, setTab] = useState(null)
  const [videoAvailable, setVideoAvailable] = useState(false)
  const [launching, setLaunching] = useState(false)
  const [launchError, setLaunchError] = useState(false)

  useEffect(() => {
    document.documentElement.dataset.theme = config.themeMode || 'auto'
  }, [config.themeMode])

  useEffect(() => {
    let mounted = true
    void getPreferredLanguageKey()
      .then((lang) => {
        if (!mounted || !lang) return
        document.documentElement.lang = lang
        return i18n.changeLanguage(lang)
      })
      .catch(() => {})
    void Browser.tabs
      .query({ active: true, currentWindow: true })
      .then(async ([activeTab]) => {
        if (!mounted || !Number.isSafeInteger(activeTab?.id)) return
        setTab(activeTab)
        const available = await Browser.tabs.sendMessage(
          activeTab.id,
          { type: TOOLBAR_VIDEO_SUMMARY_AVAILABLE_TYPE },
          { frameId: 0 },
        )
        if (mounted) setVideoAvailable(available === true)
      })
      .catch(() => {})
    return () => {
      mounted = false
    }
  }, [i18n])

  const launch = async (workspace) => {
    setLaunching(true)
    setLaunchError(false)
    try {
      const result = tab
        ? await Browser.runtime.sendMessage({
            type: OPEN_TOOLBAR_WORKSPACE_TYPE,
            data: { workspace, tabId: tab.id, windowId: tab.windowId },
          })
        : null
      if (!result?.ok) {
        if (workspace !== 'chat') throw new Error('Could not open the video summary panel')
        await Browser.tabs.create({
          url: Browser.runtime.getURL('IndependentPanel.html?from=store'),
        })
      }
      window.close()
    } catch {
      setLaunchError(true)
      setLaunching(false)
    }
  }

  const openSettings = async () => {
    try {
      await Browser.runtime.openOptionsPage()
      window.close()
    } catch {
      setLaunchError(true)
    }
  }

  return (
    <main className="cgb-root cgb-toolbar-popup" data-theme={config.themeMode || 'auto'}>
      <header className="cgb-toolbar-popup__brand">
        <img src={Browser.runtime.getURL('logo.png')} alt="" width="28" height="28" />
        <h1>LumoPage</h1>
      </header>
      <div className="cgb-toolbar-popup__actions">
        <button
          type="button"
          className="cgb-btn cgb-btn--primary"
          disabled={launching}
          onClick={() => void launch('chat')}
        >
          <CommentDiscussionIcon size={17} aria-hidden="true" />
          <span>{t('Open chat')}</span>
          <ArrowUpRightIcon size={14} aria-hidden="true" />
        </button>
        {videoAvailable && (
          <button
            type="button"
            className="cgb-btn cgb-btn--tonal"
            disabled={launching}
            onClick={() => void launch('summary')}
          >
            <VideoIcon size={17} aria-hidden="true" />
            <span>{t('Summarize this video')}</span>
            <ArrowUpRightIcon size={14} aria-hidden="true" />
          </button>
        )}
      </div>
      <button type="button" className="cgb-btn cgb-toolbar-popup__settings" onClick={openSettings}>
        <GearIcon size={16} aria-hidden="true" />
        {t('All settings')}
      </button>
      {launchError && <p role="alert">{t('Could not open this view. Try again.')}</p>}
    </main>
  )
}
