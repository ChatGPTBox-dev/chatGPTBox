import {
  createSession,
  resetSessions,
  getSessions,
  updateSession,
  getSession,
  deleteSession,
} from '../../services/local-session.mjs'
import { useCallback, useEffect, useRef, useState } from 'react'
import './styles.scss'
import { useConfig } from '../../hooks/use-config.mjs'
import { useTranslation } from 'react-i18next'
import {
  DesktopDownloadIcon,
  GearIcon,
  PlusIcon,
  SidebarCollapseIcon,
  SidebarExpandIcon,
} from '@primer/octicons-react'
import ConfirmButton from '../../components/ConfirmButton'
import ConversationCard from '../../components/ConversationCard'
import DeleteButton from '../../components/DeleteButton'
import { openUrl } from '../../utils/index.mjs'
import { downloadBlob } from '../../utils/download-blob.mjs'
import {
  CONSUME_SIDE_PANEL_REQUEST_TYPE,
  SIDE_PANEL_CHAT_REQUEST_TYPE,
} from '../../background/side-panel-chat.mjs'
import Browser from 'webextension-polyfill'

function App() {
  const { t, i18n } = useTranslation()
  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 720 : false,
  )
  const config = useConfig(null, false)
  const [sessions, setSessions] = useState([])
  const [sessionId, setSessionId] = useState(null)
  const [currentSession, setCurrentSession] = useState(null)
  const [activePrompt, setActivePrompt] = useState(null)
  const [renderContent, setRenderContent] = useState(false)
  const currentPort = useRef(null)
  const handledRequestIdsRef = useRef(new Set())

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
    async (nextSessionId, nextPrompt = null) => {
      stopCurrentPort()
      const { session, currentSessions } = await getSession(nextSessionId)
      setSessions(currentSessions)
      if (session) {
        setActivePrompt(nextPrompt)
        setSessionId(nextSessionId)
        setCurrentSession(session)
      } else if (currentSessions.length > 0) {
        setActivePrompt(null)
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
      const nextPrompt = request.prompt
        ? {
            sessionId: request.sessionId,
            prompt: request.prompt,
            requestId: request.id,
          }
        : null
      await setSessionIdSafe(request.sessionId, nextPrompt)
      if (window.innerWidth < 720) setSidebarOpen(false)
    },
    [setSessionIdSafe],
  )

  useEffect(() => {
    document.documentElement.dataset.theme = config.themeMode || 'auto'
  }, [config.themeMode])

  useEffect(() => {
    if (i18n.language) {
      document.documentElement.lang = i18n.language
    }
  }, [i18n.language])

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && sidebarOpen && window.innerWidth < 720) {
        setSidebarOpen(false)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [sidebarOpen])

  useEffect(() => {
    const onMessage = (message) => {
      if (message?.type !== SIDE_PANEL_CHAT_REQUEST_TYPE || !message.data) return
      const request = message.data
      Browser.runtime
        .sendMessage({
          type: CONSUME_SIDE_PANEL_REQUEST_TYPE,
          data: { id: request.id },
        })
        .catch(() => {})
      void applySidePanelRequest(request)
    }
    Browser.runtime.onMessage.addListener(onMessage)
    return () => {
      Browser.runtime.onMessage.removeListener(onMessage)
    }
  }, [applySidePanelRequest])

  const createNewChat = useCallback(async () => {
    const { session, currentSessions } = await createSession()
    setSessions(currentSessions)
    await setSessionIdSafe(session.sessionId, null)
    if (window.innerWidth < 720) setSidebarOpen(false)
  }, [setSessionIdSafe])

  useEffect(() => {
    // eslint-disable-next-line
    ;(async () => {
      let pendingRequest = null
      try {
        pendingRequest = await Browser.runtime.sendMessage({
          type: CONSUME_SIDE_PANEL_REQUEST_TYPE,
        })
      } catch {
        pendingRequest = null
      }

      if (pendingRequest?.sessionId) {
        await applySidePanelRequest(pendingRequest)
        return
      }

      const urlFrom = new URLSearchParams(window.location.search).get('from')
      const loadedSessions = await getSessions()
      if (
        urlFrom !== 'store' &&
        loadedSessions[0].conversationRecords &&
        loadedSessions[0].conversationRecords.length > 0
      ) {
        await createNewChat()
      } else {
        setSessions(loadedSessions)
        await setSessionIdSafe(loadedSessions[0].sessionId, null)
      }
    })()
  }, [applySidePanelRequest, createNewChat, setSessionIdSafe])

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
  }, [sessionId, activePrompt?.requestId])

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

  const pendingQuestion =
    currentSession && activePrompt && activePrompt.sessionId === currentSession.sessionId
      ? activePrompt.prompt
      : undefined
  const cardKey = currentSession
    ? `${currentSession.sessionId}:${activePrompt?.requestId || ''}`
    : 'empty'

  return (
    <div className="IndependentPanel cgb-root" data-theme={config.themeMode || 'auto'}>
      <header className="cgb-panel-topbar">
        <div className="cgb-panel-topbar__start">
          <button
            type="button"
            className="cgb-icon-btn"
            aria-label={sidebarOpen ? t('Collapse') : t('Expand')}
            aria-expanded={sidebarOpen}
            aria-controls="cgb-panel-sidebar"
            onClick={() => setSidebarOpen((open) => !open)}
          >
            {sidebarOpen ? (
              <SidebarCollapseIcon size={16} aria-hidden="true" />
            ) : (
              <SidebarExpandIcon size={16} aria-hidden="true" />
            )}
          </button>
          <h1 className="cgb-panel-topbar__title">ChatGPTBox</h1>
        </div>
        <div className="cgb-panel-topbar__actions">
          <button
            type="button"
            className="cgb-btn cgb-btn--tonal cgb-btn--compact"
            onClick={createNewChat}
          >
            <PlusIcon size={14} aria-hidden="true" />
            <span>{t('New Chat')}</span>
          </button>
          <button
            type="button"
            className="cgb-icon-btn"
            title={t('Export')}
            aria-label={t('Export')}
            onClick={exportConversations}
          >
            <DesktopDownloadIcon size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="cgb-icon-btn"
            title={t('Settings')}
            aria-label={t('Settings')}
            onClick={() => {
              openUrl(Browser.runtime.getURL('popup.html'))
            }}
          >
            <GearIcon size={16} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className={`cgb-panel-workspace ${sidebarOpen ? 'is-sidebar-open' : ''}`}>
        {sidebarOpen && (
          <div
            className="cgb-panel-backdrop"
            aria-hidden="true"
            onClick={() => setSidebarOpen(false)}
          />
        )}
        <aside
          id="cgb-panel-sidebar"
          className="chat-sidebar cgb-panel-sidebar"
          aria-label="Conversations"
          hidden={!sidebarOpen}
        >
          <nav className="cgb-panel-nav" aria-label="Conversation history">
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
                        if (window.innerWidth < 720) setSidebarOpen(false)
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
                question={pendingQuestion}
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
    </div>
  )
}

export default App
