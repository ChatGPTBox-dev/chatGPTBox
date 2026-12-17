import {
  createSession,
  resetSessions,
  getSessions,
  updateSession,
  getSession,
  deleteSession,
} from '../../services/local-session.mjs'
import PropTypes from 'prop-types'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './styles.scss'
import '../../components/VideoSummaryView/styles.scss'
import { useConfig } from '../../hooks/use-config.mjs'
import { useTranslation } from 'react-i18next'
import {
  CommentDiscussionIcon,
  DesktopDownloadIcon,
  GearIcon,
  KebabHorizontalIcon,
  PlusIcon,
  SidebarCollapseIcon,
  SidebarExpandIcon,
  VideoIcon,
} from '@primer/octicons-react'
import ConfirmButton from '../../components/ConfirmButton'
import ConversationCard from '../../components/ConversationCard'
import DeleteButton from '../../components/DeleteButton'
import { openUrl } from '../../utils/index.mjs'
import { downloadBlob } from '../../utils/download-blob.mjs'
import {
  CONSUME_SIDE_PANEL_REQUEST_TYPE,
  SIDE_PANEL_CHAT_REQUEST_TYPE,
  SIDE_PANEL_PRESENCE_PORT_NAME,
} from '../../background/side-panel-chat.mjs'
import {
  SIDE_PANEL_VIDEO_SUMMARY_REQUEST_TYPE,
  VIDEO_SUMMARY_SIDE_PANEL_PATH,
} from '../../video-summary/side-panel-contract.mjs'
import {
  createVideoSummaryPanelController,
  createVideoSummaryRequestHandler,
  observeActiveTab,
} from './video-summary-panel.mjs'
import Tabs from '../../components/ui/Tabs'
import VideoSummaryView from '../../components/VideoSummaryView'
import Browser from 'webextension-polyfill'

/** True only for the real Chrome side panel (served from /SidePanel.html). */
export function isVideoSummarySidePanel() {
  return (
    typeof window !== 'undefined' &&
    window.location?.pathname === `/${VIDEO_SUMMARY_SIDE_PANEL_PATH}`
  )
}

const SIDE_PANEL_TABS = Object.freeze({ chat: 0, summary: 1 })
const logo = Browser.runtime.getURL('logo.png')

/**
 * Side panel "Video summary" page. Renders the shared VideoSummaryView once the
 * content script of the bound tab has published a view; otherwise shows a
 * translated loading / unsupported / connection-lost state.
 */
function VideoSummaryPage({ snapshot, onAction }) {
  const { t } = useTranslation()
  const { connection, view } = snapshot

  if (connection === 'idle') {
    return (
      <div className="cgb-side-panel-state" role="status">
        <p>{t('Open a YouTube or Bilibili video in the active tab to summarize it.')}</p>
      </div>
    )
  }
  if (connection === 'connecting') {
    return (
      <div className="cgb-side-panel-state" role="status">
        <p>{t('Connecting to the video…')}</p>
      </div>
    )
  }
  if (connection === 'disconnected') {
    return (
      <div className="cgb-side-panel-state" role="status">
        <p>
          {t('The video page connection was lost. Reload the page or switch tabs to reconnect.')}
        </p>
      </div>
    )
  }
  if (!view) {
    return (
      <div className="cgb-side-panel-state" role="status">
        <p>{t('Video summary is not available on this page.')}</p>
      </div>
    )
  }
  if (view.loading) {
    return (
      <div className="cgb-side-panel-state" role="status">
        <p>{t('Loading video information…')}</p>
      </div>
    )
  }
  return (
    <div className="cgb-side-panel-summary">
      <VideoSummaryView
        {...view}
        onSelectSubtitleTrack={(trackId) => onAction('select-subtitle-track', trackId)}
        onChooseSource={(choice) => onAction('choose-source', choice)}
        onConfirmAsr={() => onAction('confirm-asr')}
        onCancelAsrConfirmation={() => onAction('cancel-asr-confirmation')}
        onArchive={() => onAction('archive')}
        onAskAboutVideo={() => onAction('ask-about-video')}
        onDownloadMarkdown={() => onAction('download-markdown')}
        onDownloadTranscript={() => onAction('download-transcript')}
        onSeekTo={(ms) => onAction('seek', ms)}
        onCancelTask={() => onAction('cancel-task')}
        onRetrySummary={() => onAction('retry-summary')}
      />
    </div>
  )
}

VideoSummaryPage.propTypes = {
  snapshot: PropTypes.shape({
    connection: PropTypes.string,
    view: PropTypes.object,
  }).isRequired,
  onAction: PropTypes.func.isRequired,
}

function useVideoSummaryPanel({ enabled }) {
  const [snapshot, setSnapshot] = useState({
    tabId: null,
    connection: 'idle',
    view: null,
    generation: 0,
  })
  const controllerRef = useRef(null)

  useEffect(() => {
    if (!enabled) return undefined
    const controller = createVideoSummaryPanelController({
      onStateChange: setSnapshot,
    })
    controllerRef.current = controller
    // The panel is per window: only bind to tabs activated in this window.
    let ownWindowId = null
    const stopObserving = observeActiveTab({
      onActivated: (info) => {
        if (Number.isSafeInteger(ownWindowId) && Number.isSafeInteger(info?.windowId)) {
          if (info.windowId !== ownWindowId) return
        }
        void controller.activateTab(info.tabId)
      },
      onUpdated: (tabId, changeInfo) => {
        if (tabId !== controller.getSnapshot().tabId) return
        if (changeInfo.status === 'complete' || changeInfo.url) controller.reconnect()
      },
      onRemoved: (tabId) => {
        if (tabId === controller.getSnapshot().tabId) void controller.activateTab(null)
      },
    })
    void Browser.windows
      .getCurrent()
      .then((current) => {
        ownWindowId = Number.isSafeInteger(current?.id) ? current.id : null
      })
      .catch(() => {
        ownWindowId = null
      })
    void controller.start()
    return () => {
      stopObserving()
      controller.dispose()
      controllerRef.current = null
    }
  }, [enabled])

  return [snapshot, controllerRef]
}

function App() {
  const { t, i18n } = useTranslation()
  const isSidePanel = useMemo(() => isVideoSummarySidePanel(), [])
  const [activeTab, setActiveTab] = useState(SIDE_PANEL_TABS.chat)
  // Latch: set the first time the Video summary tab is shown; never reset, so the
  // summary port stays connected across later Chat/Summary switches.
  const [summaryActivated, setSummaryActivated] = useState(false)
  const selectTab = useCallback((index) => {
    setActiveTab(index)
    if (index === SIDE_PANEL_TABS.summary) setSummaryActivated(true)
  }, [])
  const panelRef = useRef(null)
  const isCompactPanel = useCallback(
    () => (panelRef.current?.clientWidth ?? window.innerWidth) < 720,
    [],
  )
  const [sidebarOpen, setSidebarOpen] = useState(() => !isSidePanel && !isCompactPanel())
  const config = useConfig(null, false)
  const [sessions, setSessions] = useState([])
  const [sessionId, setSessionId] = useState(null)
  const [currentSession, setCurrentSession] = useState(null)
  const [activeRequest, setActiveRequest] = useState(null)
  const [renderContent, setRenderContent] = useState(false)
  const currentPort = useRef(null)
  const historyToggleRef = useRef(null)
  const historyRef = useRef(null)
  const handledRequestIdsRef = useRef(new Set())
  const focusOnlyAppliedRef = useRef(false)

  const stopCurrentPort = useCallback(() => {
    if (currentPort.current) {
      try {
        currentPort.current.postMessage({ stop: true })
        currentPort.current.disconnect()
      } catch {
        /* empty */
      }
      currentPort.current = null
    }
  }, [])

  const setSessionIdSafe = useCallback(
    async (nextSessionId, nextRequest = null) => {
      stopCurrentPort()
      const { session, currentSessions } = await getSession(nextSessionId)
      setSessions(currentSessions)
      if (session) {
        setActiveRequest(nextRequest)
        setSessionId(nextSessionId)
        setCurrentSession(session)
      } else if (currentSessions.length > 0) {
        setActiveRequest(null)
        setSessionId(currentSessions[0].sessionId)
        setCurrentSession(currentSessions[0])
      }
    },
    [stopCurrentPort],
  )

  const applySidePanelRequest = useCallback(
    async (request) => {
      if (!request || !request.id || handledRequestIdsRef.current.has(request.id)) return
      handledRequestIdsRef.current.add(request.id)
      if (request.focusOnly === true) {
        // Enter the Chat workspace without replacing the session, stopping the
        // active port or discarding the current draft.
        focusOnlyAppliedRef.current = true
        if (isSidePanel) selectTab(SIDE_PANEL_TABS.chat)
        return
      }
      await setSessionIdSafe(request.sessionId, request.prompt || request.draft ? request : null)
      if (isCompactPanel()) setSidebarOpen(false)
      // Chat requests (including "Ask about this video") select the Chat tab.
      if (isSidePanel) selectTab(SIDE_PANEL_TABS.chat)
    },
    [setSessionIdSafe, isSidePanel, selectTab, isCompactPanel],
  )

  const [summarySnapshot, summaryControllerRef] = useVideoSummaryPanel({
    // Subscribe only once the Video summary tab has been activated (by the user or
    // by a launcher request), then stay connected across later Chat toggles so the
    // summary controller/session survives workspace tab switches.
    enabled: isSidePanel && summaryActivated,
  })

  const windowIdRef = useRef(null)
  const resolvePanelWindow = useCallback(async () => {
    if (!isSidePanel || windowIdRef.current !== null) return windowIdRef.current
    const current = await Browser.windows.getCurrent().catch(() => null)
    windowIdRef.current = Number.isSafeInteger(current?.id) ? current.id : null
    return windowIdRef.current
  }, [isSidePanel])

  // Tells the background that this window shows the side panel, so the page's
  // floating launcher hides. The port is reconnected after a service-worker
  // restart and closed when the panel unloads.
  useEffect(() => {
    if (!isSidePanel) return undefined
    let disposed = false
    let port = null
    let windowId = null
    const announce = () => {
      if (port && windowId !== null) port.postMessage({ windowId })
    }
    const connect = () => {
      if (disposed) return
      port = Browser.runtime.connect({ name: SIDE_PANEL_PRESENCE_PORT_NAME })
      port.onDisconnect.addListener(() => {
        port = null
        if (!disposed) setTimeout(connect, 500)
      })
      announce()
    }
    Browser.windows
      .getCurrent()
      .then((current) => {
        windowId = Number.isSafeInteger(current?.id) ? current.id : null
        announce()
      })
      .catch(() => {})
    connect()
    return () => {
      disposed = true
      port?.disconnect()
      port = null
    }
  }, [isSidePanel])

  useEffect(() => {
    if (!isSidePanel) return undefined
    const handler = createVideoSummaryRequestHandler({
      onActivate: (request) => {
        if (request.workspace === 'chat') {
          selectTab(SIDE_PANEL_TABS.chat)
          return
        }
        const controller = summaryControllerRef.current
        if (controller && Number.isSafeInteger(request?.tabId)) {
          // An in-place navigation can replace the video host while keeping the same tab ID.
          if (controller.getSnapshot().tabId === request.tabId) controller.reconnect()
          else void controller.activateTab(request.tabId)
        }
        selectTab(SIDE_PANEL_TABS.summary)
      },
    })
    const onMessage = (message) => {
      if (message?.type !== SIDE_PANEL_VIDEO_SUMMARY_REQUEST_TYPE || !message.data) return
      void handler.handleLive(message.data)
    }
    Browser.runtime.onMessage.addListener(onMessage)
    // Pull the queued request (cold start) now that the live listener is installed.
    void handler.consumeQueued()
    return () => {
      Browser.runtime.onMessage.removeListener(onMessage)
    }
  }, [isSidePanel, selectTab, summaryControllerRef])

  useEffect(() => {
    document.documentElement.dataset.theme = config.themeMode || 'auto'
  }, [config.themeMode])

  useEffect(() => {
    if (i18n.language) {
      document.documentElement.lang = i18n.language
    }
  }, [i18n.language])

  useEffect(() => {
    if (sidebarOpen && activeTab === SIDE_PANEL_TABS.chat && isCompactPanel()) {
      historyRef.current?.querySelector('[aria-current="page"]')?.focus()
    }
  }, [activeTab, isCompactPanel, sidebarOpen])

  useEffect(() => {
    const onKeyDown = (event) => {
      if (
        event.key === 'Escape' &&
        sidebarOpen &&
        activeTab === SIDE_PANEL_TABS.chat &&
        isCompactPanel() &&
        !panelRef.current?.querySelector('dialog[open]')
      ) {
        event.preventDefault()
        setSidebarOpen(false)
        historyToggleRef.current?.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [activeTab, isCompactPanel, sidebarOpen])

  useEffect(() => {
    const onMessage = (message) => {
      if (message?.type !== SIDE_PANEL_CHAT_REQUEST_TYPE || !message.data) return
      const request = message.data
      void resolvePanelWindow().then((windowId) => {
        if (isSidePanel && Number.isSafeInteger(request.windowId) && request.windowId !== windowId)
          return
        Browser.runtime
          .sendMessage({
            type: CONSUME_SIDE_PANEL_REQUEST_TYPE,
            data: { id: request.id },
          })
          .catch(() => {})
        void applySidePanelRequest(request)
      })
    }
    Browser.runtime.onMessage.addListener(onMessage)
    return () => {
      Browser.runtime.onMessage.removeListener(onMessage)
    }
  }, [applySidePanelRequest, isSidePanel, resolvePanelWindow])

  const createNewChat = useCallback(async () => {
    const { session, currentSessions } = await createSession()
    setSessions(currentSessions)
    await setSessionIdSafe(session.sessionId, null)
    if (isCompactPanel()) setSidebarOpen(false)
  }, [isCompactPanel, setSessionIdSafe])

  useEffect(() => {
    // eslint-disable-next-line
    ;(async () => {
      let pendingRequest = null
      try {
        const windowId = await resolvePanelWindow()
        if (!isSidePanel || windowId !== null) {
          pendingRequest = await Browser.runtime.sendMessage({
            type: CONSUME_SIDE_PANEL_REQUEST_TYPE,
            ...(isSidePanel ? { data: { windowId } } : {}),
          })
        }
      } catch {
        pendingRequest = null
      }

      if (pendingRequest?.sessionId) {
        await applySidePanelRequest(pendingRequest)
        return
      }
      if (pendingRequest?.focusOnly) {
        await applySidePanelRequest(pendingRequest)
      }

      const urlFrom = new URLSearchParams(window.location.search).get('from')
      const loadedSessions = await getSessions()
      // A focus-only launch keeps the stored history instead of forcing a new chat.
      const keepStoredHistory =
        focusOnlyAppliedRef.current ||
        urlFrom === 'store' ||
        !loadedSessions[0].conversationRecords ||
        loadedSessions[0].conversationRecords.length === 0
      if (!keepStoredHistory) {
        await createNewChat()
      } else {
        setSessions(loadedSessions)
        await setSessionIdSafe(loadedSessions[0].sessionId, null)
      }
    })()
  }, [applySidePanelRequest, createNewChat, isSidePanel, resolvePanelWindow, setSessionIdSafe])

  useEffect(() => {
    if ('sessions' in config && config['sessions']) setSessions(config['sessions'])
  }, [config])

  useEffect(() => {
    let active = true
    ;(async () => {
      if (!sessionId) return
      const { session } = await getSession(sessionId)
      if (!active || !session) return
      setCurrentSession(session)
      setRenderContent(false)
      setTimeout(() => {
        if (active) setRenderContent(true)
      })
    })()
    return () => {
      active = false
    }
  }, [sessionId, activeRequest?.id])

  const exportConversations = async () => {
    const loadedSessions = await getSessions()
    downloadBlob(
      JSON.stringify(loadedSessions, null, 2),
      'conversations.json',
      'application/json;charset=utf-8',
    )
  }

  const clearConversations = async () => {
    const reset = await resetSessions()
    setSessions(reset)
    await setSessionIdSafe(reset[0].sessionId, null)
  }

  const pendingRequest =
    activeRequest?.sessionId === currentSession?.sessionId ? activeRequest : null
  const cardKey = currentSession
    ? `${currentSession.sessionId}:${pendingRequest?.id || ''}`
    : 'empty'

  // The chat workspace is rendered as-is in the standalone panel and inside the
  // Chat tab in side panel mode. Keeping it mounted (Tabs keepMounted) preserves
  // drafts, active generation and history across tab switches.
  const renderChatWorkspace = () => (
    <div className={`cgb-panel-workspace ${sidebarOpen ? 'is-sidebar-open' : ''}`}>
      {sidebarOpen && (
        <div
          className="cgb-panel-backdrop"
          aria-hidden="true"
          onClick={() => {
            setSidebarOpen(false)
            historyToggleRef.current?.focus()
          }}
        />
      )}
      <aside
        id="cgb-panel-sidebar"
        ref={historyRef}
        className="chat-sidebar cgb-panel-sidebar"
        aria-label={t('History')}
        hidden={!sidebarOpen}
      >
        <nav className="cgb-panel-nav" aria-label={t('History')}>
          <ul className="chat-list cgb-session-list">
            {sessions.map((session) => {
              const isActive = sessionId === session.sessionId
              return (
                <li
                  key={session.sessionId}
                  className={`cgb-session-item ${isActive ? 'is-active' : ''}`}
                >
                  <button
                    type="button"
                    className="cgb-session-item__select"
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => {
                      setSessionIdSafe(session.sessionId, null)
                      if (isCompactPanel()) setSidebarOpen(false)
                    }}
                  >
                    <span className="cgb-session-item__name">{session.sessionName}</span>
                  </button>
                  <DeleteButton
                    size={14}
                    text={t('Delete Conversation')}
                    onConfirm={() =>
                      deleteSession(session.sessionId).then((nextSessions) => {
                        setSessions(nextSessions)
                        setSessionIdSafe(nextSessions[0].sessionId, null)
                      })
                    }
                  />
                </li>
              )
            })}
          </ul>
        </nav>
        <div className="cgb-panel-sidebar__footer">
          <ConfirmButton
            text={t('Clear conversations')}
            className="cgb-btn cgb-btn--danger cgb-btn--compact cgb-panel-sidebar__clear"
            onConfirm={clearConversations}
          />
        </div>
      </aside>

      <main className="chat-content cgb-panel-main">
        {renderContent && currentSession && currentSession.conversationRecords && (
          <div className="chatgptbox-container cgb-panel-chat-host">
            <ConversationCard
              key={cardKey}
              session={currentSession}
              question={pendingRequest?.draft ? undefined : pendingRequest?.prompt}
              draft={pendingRequest?.draft}
              notClampSize={true}
              pageMode={true}
              onUpdate={(port, session, cData) => {
                currentPort.current = port
                if (cData.length > 0 && cData[cData.length - 1].done) {
                  updateSession(session).then(setSessions)
                  setCurrentSession(session)
                }
              }}
            />
          </div>
        )}
      </main>
    </div>
  )

  return (
    <div
      ref={panelRef}
      className="IndependentPanel cgb-root"
      data-theme={config.themeMode || 'auto'}
      data-active-tab={
        isSidePanel ? (activeTab === SIDE_PANEL_TABS.summary ? 'summary' : 'chat') : undefined
      }
    >
      <header className="cgb-panel-topbar">
        <div className="cgb-panel-topbar__start">
          <button
            ref={historyToggleRef}
            type="button"
            className="cgb-btn cgb-btn--compact cgb-panel-topbar__chat-only"
            aria-label={t('History')}
            aria-expanded={sidebarOpen}
            aria-controls="cgb-panel-sidebar"
            title={t('History')}
            onClick={() => setSidebarOpen((open) => !open)}
          >
            {sidebarOpen ? (
              <SidebarCollapseIcon size={16} aria-hidden="true" />
            ) : (
              <SidebarExpandIcon size={16} aria-hidden="true" />
            )}
            <span>{t('History')}</span>
          </button>
          <div className="cgb-panel-brand">
            <img className="cgb-panel-brand__logo" src={logo} alt="" width="26" height="26" />
            <h1 className="cgb-panel-topbar__title">LumoPage</h1>
          </div>
        </div>
        <div className="cgb-panel-topbar__actions">
          <button
            type="button"
            className="cgb-btn cgb-btn--primary cgb-btn--compact cgb-panel-topbar__new-chat cgb-panel-topbar__chat-only"
            aria-label={t('New Chat')}
            title={t('New Chat')}
            onClick={createNewChat}
          >
            <PlusIcon size={15} aria-hidden="true" />
            <span>{t('New Chat')}</span>
          </button>
          <button
            type="button"
            className="cgb-icon-btn"
            title={t('More actions')}
            aria-label={t('More actions')}
            popoverTarget="cgb-panel-actions"
          >
            <KebabHorizontalIcon size={17} aria-hidden="true" />
          </button>
          <div id="cgb-panel-actions" className="cgb-panel-actions" popover="auto">
            <button
              type="button"
              className="cgb-btn cgb-btn--compact"
              popoverTarget="cgb-panel-actions"
              popoverTargetAction="hide"
              onClick={exportConversations}
            >
              <DesktopDownloadIcon size={16} aria-hidden="true" />
              {t('Export')}
            </button>
            <button
              type="button"
              className="cgb-btn cgb-btn--compact"
              popoverTarget="cgb-panel-actions"
              popoverTargetAction="hide"
              onClick={() => openUrl(Browser.runtime.getURL('popup.html'))}
            >
              <GearIcon size={16} aria-hidden="true" />
              {t('Settings')}
            </button>
          </div>
        </div>
      </header>

      {isSidePanel ? (
        <Tabs
          className="cgb-side-panel-tabs"
          selectedIndex={activeTab}
          onSelect={selectTab}
          ariaLabel={t('Side panel sections')}
          variant="pills"
          keepMounted
          items={[
            {
              id: 'chat',
              label: t('Chat'),
              icon: <CommentDiscussionIcon size={15} />,
              content: renderChatWorkspace(),
            },
            {
              id: 'video-summary',
              label: t('Video summary'),
              icon: <VideoIcon size={15} />,
              content: (
                <VideoSummaryPage
                  snapshot={summarySnapshot}
                  onAction={(action, value) =>
                    summaryControllerRef.current?.sendAction(action, value)
                  }
                />
              ),
            },
          ]}
        />
      ) : (
        renderChatWorkspace()
      )}
    </div>
  )
}

export default App
