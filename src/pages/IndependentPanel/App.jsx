import {
  createSession,
  resetSessions,
  getSessions,
  updateSession,
  getSession,
  deleteSession,
} from '../../services/local-session-client.mjs'
import { useEffect, useRef, useState } from 'react'
import './styles.scss'
import { useConfig } from '../../hooks/use-config.mjs'
import { useTranslation } from 'react-i18next'
import ConfirmButton from '../../components/ConfirmButton'
import ConversationCard from '../../components/ConversationCard'
import { getSessionContentRevision } from '../../components/ConversationCard/session.mjs'
import DeleteButton from '../../components/DeleteButton'
import { openUrl } from '../../utils/index.mjs'
import Browser from 'webextension-polyfill'
import FileSaver from 'file-saver'

function App() {
  const { t } = useTranslation()
  const [collapsed, setCollapsed] = useState(true)
  const config = useConfig(null, false)
  const [sessions, setSessions] = useState([])
  const [sessionId, setSessionId] = useState(null)
  const [currentSession, setCurrentSession] = useState(null)
  const [renderContent, setRenderContent] = useState(false)
  const [startupError, setStartupError] = useState(false)
  const currentPort = useRef(null)
  const activeRequestRef = useRef(false)
  const activeSessionIdRef = useRef(null)
  const selectionGenerationRef = useRef(0)
  const pendingSelectionGenerationRef = useRef(null)
  const persistQueueRef = useRef(Promise.resolve())
  const lastPersistedSnapshotRef = useRef('')
  const lastRequestedSnapshotRef = useRef('')
  const unsavedSnapshotRef = useRef(null)
  const lastSettledUnsafeSnapshotRef = useRef('')

  const enqueueSessionMutation = (operation) => {
    persistQueueRef.current = persistQueueRef.current.catch(() => {}).then(operation)
    return persistQueueRef.current
  }

  const sessionFingerprint = (session) => JSON.stringify({ ...session, updatedAt: undefined })

  const getPersistedSession = (id) => {
    if (!lastPersistedSnapshotRef.current) return null
    const previous = JSON.parse(lastPersistedSnapshotRef.current)
    return previous.sessionId === id ? previous : null
  }

  const getPersistedApiMode = (id) => {
    const previous = lastRequestedSnapshotRef.current
      ? JSON.parse(lastRequestedSnapshotRef.current)
      : null
    const apiMode = previous?.sessionId === id ? previous.apiMode : null
    if (apiMode?.groupName !== 'customApiModelKeys') return null
    const { groupName, itemName, customName, isCustom, customUrl, providerId } = apiMode
    return { groupName, itemName, customName, isCustom, customUrl, providerId }
  }

  // A provider adopted from storage is the baseline for this request, not a
  // user edit. A later rollback must still win when the answer is saved.
  const onProviderReconciled = ({ sessionId, apiMode }) => {
    enqueueSessionMutation(() => {
      if (activeSessionIdRef.current !== sessionId) return
      const previous = JSON.parse(lastRequestedSnapshotRef.current)
      lastRequestedSnapshotRef.current = sessionFingerprint({ ...previous, apiMode })
    })
  }

  const persistSession = (session, { completed, cleared }) => {
    const snapshot = { ...session }
    return enqueueSessionMutation(async () => {
      const fingerprint = sessionFingerprint(snapshot)
      if (
        fingerprint === lastRequestedSnapshotRef.current ||
        (unsavedSnapshotRef.current?.conflict &&
          fingerprint === unsavedSnapshotRef.current.fingerprint)
      )
        return
      const previous = getPersistedSession(snapshot.sessionId)
      const writeMode =
        cleared &&
        previous &&
        (snapshot.createdAt !== previous.createdAt || previous.conversationRecords.length > 0)
          ? 'clear'
          : completed || cleared
          ? 'full'
          : 'unsafe'
      if (writeMode === 'unsafe' && fingerprint === lastSettledUnsafeSnapshotRef.current) return
      const { receipt, currentSessions: nextSessions } = await updateSession(
        snapshot,
        getPersistedApiMode(snapshot.sessionId),
        getSessionContentRevision(previous),
        writeMode,
      ).catch((error) => {
        // A transport or storage failure is retryable, but its transcript still
        // needs protection before the user leaves this conversation.
        if (writeMode !== 'unsafe' && activeSessionIdRef.current === snapshot.sessionId)
          unsavedSnapshotRef.current = { fingerprint, conflict: false }
        throw error
      })
      // An acknowledged safety-only no-op is not a successful full transcript save.
      // Cache it separately so storage failures and later completed turns can still retry.
      if (activeSessionIdRef.current === snapshot.sessionId) {
        lastSettledUnsafeSnapshotRef.current = writeMode === 'unsafe' ? fingerprint : ''
      }
      if (receipt.matches) {
        if (activeSessionIdRef.current === snapshot.sessionId) {
          lastPersistedSnapshotRef.current = sessionFingerprint({
            ...snapshot,
            apiMode: receipt.apiMode,
            ...(receipt.unsafe ? { geminiWeb_conversationUnsafe: true } : {}),
          })
          if (writeMode !== 'unsafe') {
            lastRequestedSnapshotRef.current = fingerprint
            unsavedSnapshotRef.current = null
          }
        }
      } else if (completed || cleared) {
        // Do not rebase stale local history onto the newer stored transcript.
        if (activeSessionIdRef.current === snapshot.sessionId)
          unsavedSnapshotRef.current = { fingerprint, conflict: true }
        if (
          window.confirm(
            t(
              'This conversation changed elsewhere and was not saved. Export your unsaved conversation before reopening it?',
            ),
          )
        ) {
          const blob = new Blob([JSON.stringify([snapshot], null, 2)], {
            type: 'text/json;charset=utf-8',
          })
          FileSaver.saveAs(blob, 'unsaved-conversation.json')
        }
      }
      if (nextSessions) setSessions(nextSessions)
    })
  }

  const disconnectCurrentPort = () => {
    if (currentPort.current) {
      try {
        currentPort.current.postMessage({ stop: true })
        currentPort.current.disconnect()
      } catch (e) {
        /* empty */
      }
      currentPort.current = null
    }
  }

  // Once the user explicitly removes an archive, its old deep link must not
  // prevent this panel from reopening. Keep strict matching for external links.
  const forgetRemovedArchive = (removedId) => {
    const url = new URL(window.location.href)
    if (
      url.searchParams.get('from') !== 'store' ||
      !url.searchParams.has('sessionId') ||
      (removedId !== undefined && url.searchParams.get('sessionId') !== removedId)
    )
      return
    url.searchParams.delete('sessionId')
    window.history.replaceState(window.history.state, '', url)
  }

  const invalidateMissingSelection = (nextSessions, removedId, removedImportId) => {
    const active = activeSessionIdRef.current
    if (
      !active ||
      (nextSessions ? nextSessions.some((item) => item.sessionId === active) : active !== removedId)
    )
      return
    // Losing a card to a deletion in another panel does not discard its unsaved copy.
    if (
      active === removedId &&
      (removedImportId === undefined ||
        removedImportId === (getPersistedSession(active)?.localSessionImportId ?? null))
    )
      unsavedSnapshotRef.current = null
    activeSessionIdRef.current = null
    disconnectCurrentPort()
    setSessionId(null)
    setCurrentSession(null)
    setRenderContent(false)
    setStartupError(true)
  }

  const exportUnsavedConversation = () => {
    if (!unsavedSnapshotRef.current) return
    FileSaver.saveAs(
      new Blob([`[${unsavedSnapshotRef.current.fingerprint}]`], {
        type: 'text/json;charset=utf-8',
      }),
      'unsaved-conversation.json',
    )
  }

  const selectSession = async (nextSessionId, generation, requireMatch) => {
    // A save or deletion queued during the lookup invalidates its snapshot.
    // Read again only when the local mutation queue actually changed.
    let pending
    let result
    do {
      pending = persistQueueRef.current
      await pending.catch(() => {})
      if (generation !== selectionGenerationRef.current) return
      result = await getSession(nextSessionId)
    } while (pending !== persistQueueRef.current)
    if (generation !== selectionGenerationRef.current) return
    const { session, currentSessions } = result
    const targetSession = session ?? (requireMatch ? null : currentSessions[0])
    if (!targetSession?.sessionId || !Array.isArray(targetSession.conversationRecords)) {
      throw new Error('Could not access local conversations')
    }
    const target = targetSession.sessionId
    const reopening = target === activeSessionIdRef.current
    // A turn started during the lookup may not have a saved snapshot yet.
    if (reopening && activeRequestRef.current) return
    if (
      reopening &&
      !unsavedSnapshotRef.current &&
      getSessionContentRevision(targetSession) ===
        getSessionContentRevision(getPersistedSession(target))
    ) {
      setStartupError(false)
      return
    }
    if (unsavedSnapshotRef.current) {
      const message = unsavedSnapshotRef.current.conflict
        ? t(
            'This conversation changed elsewhere and was not saved. Export your unsaved conversation before reopening it?',
          )
        : `${t('Could not access local conversations')}. ${t('Export')}?`
      if (!window.confirm(message)) return
      exportUnsavedConversation()
    }
    setStartupError(false)
    if (reopening) {
      window.location.replace(
        Browser.runtime.getURL('IndependentPanel.html') +
          '?from=store&sessionId=' +
          encodeURIComponent(target),
      )
      return
    }
    activeSessionIdRef.current = target
    disconnectCurrentPort()
    setSessionId(target)
    // Use the final acknowledged selection snapshot as its persistence baseline.
    lastPersistedSnapshotRef.current = sessionFingerprint(targetSession)
    lastRequestedSnapshotRef.current = lastPersistedSnapshotRef.current
    unsavedSnapshotRef.current = null
    lastSettledUnsafeSnapshotRef.current = ''
    setCurrentSession(targetSession)
    setRenderContent(false)
    setTimeout(() => {
      if (activeSessionIdRef.current === target) setRenderContent(true)
    })
  }

  const setSessionIdSafe = async (
    nextSessionId,
    generation = ++selectionGenerationRef.current,
    requireMatch = false,
  ) => {
    if (generation !== selectionGenerationRef.current) return
    pendingSelectionGenerationRef.current = generation
    try {
      await selectSession(nextSessionId, generation, requireMatch)
    } catch (error) {
      if (generation === selectionGenerationRef.current && !activeSessionIdRef.current)
        setStartupError(true)
      throw error
    } finally {
      if (pendingSelectionGenerationRef.current === generation)
        pendingSelectionGenerationRef.current = null
    }
  }

  useEffect(() => {
    document.documentElement.dataset.theme = config.themeMode
  }, [config.themeMode])

  const loadInitialConversation = async () => {
    const generation = ++selectionGenerationRef.current
    if (!unsavedSnapshotRef.current) setStartupError(false)
    try {
      const params = new URLSearchParams(window.location.search)
      const urlFrom = params.get('from')
      const sessions = await getSessions()
      if (generation !== selectionGenerationRef.current) return
      if (
        urlFrom !== 'store' &&
        Array.isArray(sessions[0]?.conversationRecords) &&
        sessions[0].conversationRecords.length > 0
      ) {
        await createNewChat(generation)
      } else {
        setSessions(sessions)
        const archiveId = urlFrom === 'store' && params.get('sessionId')
        const initial = archiveId
          ? sessions.find((item) => item.sessionId === archiveId)
          : sessions[0]
        if (!initial?.sessionId) throw new Error('Could not access local conversations')
        await setSessionIdSafe(initial.sessionId, generation, Boolean(archiveId))
      }
    } catch (error) {
      console.error('[IndependentPanel] Failed to load conversations:', error)
      if (generation === selectionGenerationRef.current) setStartupError(true)
    }
  }

  useEffect(() => {
    void loadInitialConversation()
  }, [])

  useEffect(() => {
    if ('sessions' in config && config['sessions']) setSessions(config['sessions'])
  }, [config])

  const toggleSidebar = () => {
    setCollapsed(!collapsed)
  }

  const createNewChat = async (startupGeneration) => {
    const generation =
      typeof startupGeneration === 'number' ? startupGeneration : ++selectionGenerationRef.current
    if (generation !== selectionGenerationRef.current) return
    pendingSelectionGenerationRef.current = generation
    try {
      const { session, currentSessions } = await enqueueSessionMutation(() => createSession())
      setSessions(currentSessions)
      if (generation === selectionGenerationRef.current)
        await setSessionIdSafe(session.sessionId, generation, true)
    } catch (error) {
      if (typeof startupGeneration === 'number') throw error
      console.error('[IndependentPanel] Failed to create conversation:', error)
      if (generation === selectionGenerationRef.current && !activeSessionIdRef.current)
        setStartupError(true)
      window.alert(t(error.message || String(error)))
    } finally {
      if (pendingSelectionGenerationRef.current === generation)
        pendingSelectionGenerationRef.current = null
    }
  }

  const exportConversations = async () => {
    try {
      await persistQueueRef.current.catch(() => {})
      const sessions = await getSessions()
      const blob = new Blob([JSON.stringify(sessions, null, 2)], {
        type: 'text/json;charset=utf-8',
      })
      FileSaver.saveAs(blob, 'conversations.json')
    } catch (error) {
      console.error('[IndependentPanel] Failed to export conversations:', error)
      window.alert(t('Could not access local conversations'))
    }
  }

  const clearConversations = async () => {
    const generation = ++selectionGenerationRef.current
    const previousId = activeSessionIdRef.current
    try {
      const sessions = await enqueueSessionMutation(() => resetSessions())
      forgetRemovedArchive()
      setSessions(sessions ?? [])
      invalidateMissingSelection(sessions, previousId)
      if (generation === selectionGenerationRef.current) {
        if (sessions) await setSessionIdSafe(sessions[0].sessionId, generation)
        else setStartupError(true)
      }
    } catch (error) {
      console.error('[IndependentPanel] Failed to reset conversations:', error)
      if (generation === selectionGenerationRef.current && !activeSessionIdRef.current)
        setStartupError(true)
      window.alert(t(error.message || String(error)))
    }
  }

  return (
    <div className="IndependentPanel">
      <div className="chat-container">
        <div className={`chat-sidebar ${collapsed ? 'collapsed' : ''}`}>
          <div className="chat-sidebar-button-group">
            <button className="normal-button" onClick={toggleSidebar}>
              {collapsed ? t('Pin') : t('Unpin')}
            </button>
            <button className="normal-button" onClick={createNewChat}>
              {t('New Chat')}
            </button>
            <button className="normal-button" onClick={exportConversations}>
              {t('Export')}
            </button>
          </div>
          <hr />
          <div className="chat-list">
            {sessions.map(
              (
                session, // TODO editable session name
              ) => (
                <button
                  key={JSON.stringify([session.sessionId, session.localSessionImportId])}
                  className={`normal-button ${sessionId === session.sessionId ? 'active' : ''}`}
                  style="display: flex; align-items: center; justify-content: space-between;"
                  onClick={() => {
                    setSessionIdSafe(session.sessionId, undefined, true).catch((error) => {
                      console.error('[IndependentPanel] Failed to open conversation:', error)
                      window.alert(t('Could not access local conversations'))
                    })
                  }}
                >
                  {session.sessionName}
                  <span className="gpt-util-group" onClick={(event) => event.stopPropagation()}>
                    <DeleteButton
                      size={14}
                      text={t('Delete Conversation')}
                      onConfirm={() => {
                        const selectionGeneration = selectionGenerationRef.current
                        const importId = session.localSessionImportId ?? null
                        return enqueueSessionMutation(() =>
                          deleteSession(session.sessionId, importId),
                        )
                          .then((nextSessions) => {
                            forgetRemovedArchive(session.sessionId)
                            const wasActive = activeSessionIdRef.current === session.sessionId
                            setSessions(
                              (current) =>
                                nextSessions ??
                                current.filter((item) => item.sessionId !== session.sessionId),
                            )
                            invalidateMissingSelection(nextSessions, session.sessionId, importId)
                            if (
                              nextSessions &&
                              wasActive &&
                              !activeSessionIdRef.current &&
                              selectionGenerationRef.current === selectionGeneration &&
                              pendingSelectionGenerationRef.current !== selectionGeneration
                            ) {
                              return setSessionIdSafe(nextSessions[0].sessionId)
                            }
                            if (!nextSessions && !activeSessionIdRef.current) setStartupError(true)
                          })
                          .catch((error) => {
                            console.error(
                              '[IndependentPanel] Failed to delete conversation:',
                              error,
                            )
                            getSessions()
                              .then(setSessions)
                              .catch(() => {})
                            window.alert(t('Could not access local conversations'))
                          })
                      }}
                    />
                  </span>
                </button>
              ),
            )}
          </div>
          <hr />
          <div className="chat-sidebar-button-group">
            <ConfirmButton text={t('Clear conversations')} onConfirm={clearConversations} />
            <button
              className="normal-button"
              onClick={() => {
                openUrl(Browser.runtime.getURL('popup.html'))
              }}
            >
              {t('Settings')}
            </button>
          </div>
        </div>
        <div className="chat-content">
          {startupError && (
            <div role="alert">
              <p>{t('Could not access local conversations')}</p>
              <button className="normal-button" onClick={loadInitialConversation}>
                {t('Retry')}
              </button>
              {unsavedSnapshotRef.current && (
                <button className="normal-button" onClick={exportUnsavedConversation}>
                  {t('Export')}
                </button>
              )}
            </div>
          )}
          {renderContent && currentSession && currentSession.conversationRecords && (
            <div className="chatgptbox-container" style="height:100%;">
              <ConversationCard
                session={currentSession}
                notClampSize={true}
                pageMode={true}
                getPersistedApiMode={getPersistedApiMode}
                onProviderReconciled={onProviderReconciled}
                onUpdate={(port, session, cData, isReady) => {
                  const isActive = activeSessionIdRef.current === session.sessionId
                  if (isActive) {
                    currentPort.current = port
                    activeRequestRef.current = isReady === false
                  }
                  const completed = cData.length > 0 && cData[cData.length - 1].done
                  const cleared =
                    cData.length === 0 &&
                    session.conversationRecords.length === 0 &&
                    session.question == null
                  if (completed || cleared || session.geminiWeb_conversationUnsafe === true) {
                    persistSession(session, { completed, cleared }).catch((error) => {
                      console.error('[IndependentPanel] Failed to save conversation:', error)
                      if (
                        (completed || cleared) &&
                        window.confirm(
                          `${t('Error')}: ${t(error.message || String(error))}\n${t('Export')}?`,
                        )
                      ) {
                        const blob = new Blob([JSON.stringify([session], null, 2)], {
                          type: 'text/json;charset=utf-8',
                        })
                        FileSaver.saveAs(blob, 'unsaved-conversation.json')
                      }
                    })
                    if (isActive && (completed || cleared)) setCurrentSession(session)
                  }
                }}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default App
