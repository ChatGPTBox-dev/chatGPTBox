import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import PropTypes from 'prop-types'
import Browser from 'webextension-polyfill'
import InputBox from '../InputBox'
import ConversationItem from '../ConversationItem'
import {
  apiModeToModelName,
  getApiModesFromConfig,
  getUniquelySelectedApiModeIndex,
  isUsingModelName,
  modelNameToDesc,
} from '../../utils'
import {
  ArchiveIcon,
  DesktopDownloadIcon,
  LinkExternalIcon,
  MoveToBottomIcon,
  SearchIcon,
  SidebarExpandIcon,
} from '@primer/octicons-react'
import { downloadBlob } from '../../utils/download-blob.mjs'
import { useClampWindowSize } from '../../hooks/use-clamp-window-size'
import { getUserConfig, isUsingBingWebModel, Models } from '../../config/index.mjs'
import { OPEN_SIDE_PANEL_CHAT_TYPE } from '../../background/side-panel-chat.mjs'
import { useTranslation } from 'react-i18next'
import DeleteButton from '../DeleteButton'
import { useConfig } from '../../hooks/use-config.mjs'
import { createSession } from '../../services/local-session.mjs'
import { v4 as uuidv4 } from 'uuid'
import { initSession } from '../../services/init-session.mjs'
import { findLastIndex } from 'lodash-es'
import { generateAnswersWithBingWebApi } from '../../services/apis/bing-web.mjs'
import { handlePortError } from '../../services/wrappers.mjs'
import {
  getApiModeDisplayLabel,
  getConversationAiName,
} from '../../popup/sections/api-modes-provider-utils.mjs'
import { getDisplayErrorText } from '../../utils/error-text.mjs'
import {
  createConversationPortMessage,
  createRetrySession,
  finalizeInterruptedSession,
  getCompletedAnswerUpdate,
  getInterruptedCompletionState,
  isSupersededGenerationMessage,
  isSupersededRequestMessage,
} from './session.mjs'

const logo = Browser.runtime.getURL('logo.png')
const UNMATCHED_API_MODE_VALUE = '__current-session-api-mode__'

class ConversationItemData extends Object {
  /**
   * @param {'question'|'answer'|'error'} type
   * @param {string} content
   * @param {bool} done
   */
  constructor(type, content, done = false) {
    super()
    this.type = type
    this.content = content
    this.done = done
  }
}

function ConversationCard(props) {
  const { t } = useTranslation()
  const [isReady, setIsReady] = useState(!props.question)
  const [port, setPort] = useState(() => Browser.runtime.connect())
  const [triggered, setTriggered] = useState(!props.waitForTrigger)
  const [session, setSession] = useState(props.session)
  const windowSize = useClampWindowSize([750, 1500], [250, 1100])
  const bodyRef = useRef(null)
  const replacedPortRef = useRef(null)
  const partialAnswerRef = useRef('')
  const retryRecordRef = useRef(null)
  const retryGenerationIdRef = useRef(0)
  const requestGenerationIdRef = useRef(0)
  const disposedRef = useRef(false)
  const portRef = useRef(port)
  const foregroundMessageListeners = useRef([])
  const foregroundPortsRef = useRef(new Set())
  const useForegroundFetch = isUsingBingWebModel(session)
  const [apiModes, setApiModes] = useState([])

  /**
   * @type {[ConversationItemData[], (conversationItemData: ConversationItemData[]) => void]}
   */
  const [conversationItemData, setConversationItemData] = useState([])
  const config = useConfig()
  const customOpenAIProviders = Array.isArray(config.customOpenAIProviders)
    ? config.customOpenAIProviders
    : []
  const currentAiName = getConversationAiName(session, t, customOpenAIProviders)
  const selectedApiModeIndex = useMemo(
    () => getUniquelySelectedApiModeIndex(apiModes, session, { sessionCompat: true }),
    [apiModes, session],
  )
  const selectedApiModeLabel =
    selectedApiModeIndex !== -1
      ? getApiModeDisplayLabel(apiModes[selectedApiModeIndex], t, customOpenAIProviders)
      : ''
  const selectedApiModeValue = selectedApiModeLabel
    ? String(selectedApiModeIndex)
    : !session.apiMode && session.modelName === 'customModel'
    ? '-1'
    : UNMATCHED_API_MODE_VALUE

  const disposeOwnedTransports = () => {
    if (disposedRef.current) return
    disposedRef.current = true
    requestGenerationIdRef.current += 1
    retryGenerationIdRef.current += 1

    const foregroundPorts = Array.from(foregroundPortsRef.current)
    foregroundPortsRef.current.clear()
    for (const foregroundPort of foregroundPorts) foregroundPort.disconnect()
    foregroundMessageListeners.current = []

    try {
      portRef.current?.disconnect()
    } catch (e) {
      // The runtime Port may already be disconnected.
    }
  }

  useLayoutEffect(() => {
    portRef.current = port
  }, [port])

  useLayoutEffect(() => {
    disposedRef.current = false
    return () => {
      disposeOwnedTransports()
    }
  }, [])

  useLayoutEffect(() => {
    if (session.conversationRecords.length === 0) {
      if (props.question && triggered) {
        const initialItems = []
        if (props.pageMode) {
          initialItems.push(new ConversationItemData('question', props.question, true))
        }
        initialItems.push(
          new ConversationItemData(
            'answer',
            `<p class="gpt-loading">${t(`Waiting for response...`)}</p>`,
          ),
        )
        setConversationItemData(initialItems)
      }
    } else {
      const ret = []
      for (const record of session.conversationRecords) {
        ret.push(new ConversationItemData('question', record.question, true))
        ret.push(new ConversationItemData('answer', record.answer, true))
      }
      setConversationItemData(ret)
    }
  }, [])

  useEffect(() => {
    if (props.onUpdate) props.onUpdate(port, session, conversationItemData)
  }, [port, session, conversationItemData])

  useEffect(() => {
    const { offsetHeight, scrollHeight, scrollTop } = bodyRef.current
    if (
      config.lockWhenAnswer &&
      scrollHeight <= scrollTop + offsetHeight + config.answerScrollMargin
    ) {
      bodyRef.current.scrollTo({
        top: scrollHeight,
        behavior: 'instant',
      })
    }
  }, [conversationItemData])

  useEffect(async () => {
    // when the page is responsive, session may accumulate redundant data and needs to be cleared after remounting and before making a new request
    if (props.question && triggered) {
      const newSession = initSession({ ...session, question: props.question })
      if (session.sessionId) newSession.sessionId = session.sessionId
      if (session.sessionName) newSession.sessionName = session.sessionName
      partialAnswerRef.current = ''
      retryRecordRef.current = null
      setSession(newSession)
      await postMessage({ session: newSession })
    }
  }, [props.question, triggered]) // usually only triggered once

  useLayoutEffect(() => {
    setApiModes(getApiModesFromConfig(config, true))
  }, [
    config.activeApiModes,
    config.customApiModes,
    config.azureDeploymentName,
    config.ollamaModelName,
  ])

  /**
   * @param {string} value
   * @param {boolean} appended
   * @param {'question'|'answer'|'error'} newType
   * @param {boolean} done
   */
  const updateAnswer = (value, appended, newType, done = false) => {
    setConversationItemData((old) => {
      const copy = [...old]
      const index = findLastIndex(copy, (v) => v.type === 'answer' || v.type === 'error')
      if (index === -1) return copy
      copy[index] = new ConversationItemData(
        newType,
        appended ? copy[index].content + value : value,
      )
      copy[index].done = done
      return copy
    })
  }

  const portMessageListener = (msg) => {
    if (disposedRef.current) return
    if (isSupersededRequestMessage(msg, requestGenerationIdRef.current)) return
    if (isSupersededGenerationMessage(msg, retryGenerationIdRef.current)) return

    if (msg.answer) {
      partialAnswerRef.current = msg.answer
      updateAnswer(msg.answer, false, 'answer')
    }
    if (msg.session) {
      setSession(msg.done ? { ...msg.session, isRetry: false } : msg.session)
    }
    if (msg.done) {
      const partialAnswer = partialAnswerRef.current
      const retryRecord = retryRecordRef.current
      const completionState = getInterruptedCompletionState(msg, partialAnswer, retryRecord)
      if (completionState.shouldFinalize) {
        setSession((currentSession) =>
          finalizeInterruptedSession(currentSession, partialAnswer, retryRecord),
        )
      }
      partialAnswerRef.current = ''
      retryRecordRef.current = null
      const answerUpdate = getCompletedAnswerUpdate(completionState.restoredRetryAnswer)
      updateAnswer(answerUpdate.value, answerUpdate.appended, 'answer', true)
      setIsReady(true)
    }
    if (msg.error) {
      const retryRecord = retryRecordRef.current
      setSession((currentSession) => finalizeInterruptedSession(currentSession, '', retryRecord))
      switch (msg.error) {
        case 'UNAUTHORIZED':
          updateAnswer(
            `${t('UNAUTHORIZED')}<br>${t('Please login at https://chatgpt.com first')}<br>${t(
              'And refresh this page or type you question again',
            )}` +
              `<br><br>${t(
                'Consider creating an api key at https://platform.openai.com/account/api-keys',
              )}`,
            false,
            'error',
          )
          break
        case 'CLOUDFLARE':
          updateAnswer(
            `${t('OpenAI Security Check Required')}<br>${t(
              'Please open https://chatgpt.com',
            )}<br>${t('And refresh this page or type you question again')}` +
              `<br><br>${t(
                'Consider creating an api key at https://platform.openai.com/account/api-keys',
              )}`,
            false,
            'error',
          )
          break
        default: {
          let formattedError = msg.error
          if (typeof msg.error === 'string' && msg.error.trimStart().startsWith('{'))
            try {
              formattedError = JSON.stringify(JSON.parse(msg.error), null, 2)
            } catch (e) {
              /* empty */
            }
          const displayError = getDisplayErrorText(formattedError, t)

          setConversationItemData((currentItems) => {
            const lastItem = currentItems[currentItems.length - 1]
            if (
              lastItem &&
              (lastItem.content.includes('gpt-loading') || lastItem.type === 'error')
            ) {
              const updatedItems = [...currentItems]
              updatedItems[updatedItems.length - 1] = new ConversationItemData(
                'error',
                displayError,
              )
              return updatedItems
            }
            return [...currentItems, new ConversationItemData('error', displayError)]
          })
          break
        }
      }
      partialAnswerRef.current = ''
      retryRecordRef.current = null
      setIsReady(true)
    }
  }

  /**
   * @param {Session|undefined} session
   * @param {boolean|undefined} stop
   * @param {number|undefined} stopGenerationId
   */
  const postMessage = async ({ session, stop, stopGenerationId }) => {
    if (disposedRef.current) return
    const requestGenerationId = session ? ++requestGenerationIdRef.current : undefined
    if (useForegroundFetch) {
      if (stop && stopGenerationId === undefined) {
        const stoppedRequestGenerationId = requestGenerationIdRef.current
        const foregroundPorts = Array.from(foregroundPortsRef.current)
        foregroundPortsRef.current.clear()
        for (const foregroundPort of foregroundPorts) foregroundPort.disconnect()
        foregroundMessageListeners.current = []
        portMessageListener({ done: true, requestGenerationId: stoppedRequestGenerationId })
        requestGenerationIdRef.current += 1
        return
      }
      for (const listener of [...foregroundMessageListeners.current]) {
        listener({ session, stop, stopGenerationId, requestGenerationId })
      }
      if (session) {
        let disconnected = false
        const messageListeners = new Set()
        const disconnectListeners = new Set()
        const removeForegroundMessageListener = (listener) => {
          const index = foregroundMessageListeners.current.indexOf(listener)
          if (index !== -1) foregroundMessageListeners.current.splice(index, 1)
        }
        const fakePort = {
          postMessage: (msg) => {
            if (disconnected || disposedRef.current) return
            portMessageListener({ ...msg, requestGenerationId })
          },
          onMessage: {
            addListener: (listener) => {
              if (disconnected) return
              messageListeners.add(listener)
              foregroundMessageListeners.current.push(listener)
            },
            removeListener: (listener) => {
              messageListeners.delete(listener)
              removeForegroundMessageListener(listener)
            },
          },
          onDisconnect: {
            addListener: (listener) => {
              if (disconnected) {
                listener()
                return
              }
              disconnectListeners.add(listener)
            },
            removeListener: (listener) => {
              disconnectListeners.delete(listener)
            },
          },
          disconnect: () => {
            if (disconnected) return
            disconnected = true
            for (const listener of messageListeners) removeForegroundMessageListener(listener)
            messageListeners.clear()
            const listeners = Array.from(disconnectListeners)
            disconnectListeners.clear()
            for (const listener of listeners) {
              try {
                listener()
              } catch (error) {
                console.warn('[ConversationCard] Foreground disconnect listener failed:', error)
              }
            }
          },
        }
        foregroundPortsRef.current.add(fakePort)
        try {
          const bingToken = (await getUserConfig()).bingAccessToken
          if (
            disposedRef.current ||
            disconnected ||
            requestGenerationId !== requestGenerationIdRef.current
          ) {
            return
          }
          if (isUsingModelName('bingFreeSydney', session))
            await generateAnswersWithBingWebApi(
              fakePort,
              session.question,
              session,
              bingToken,
              true,
            )
          else await generateAnswersWithBingWebApi(fakePort, session.question, session, bingToken)
        } catch (err) {
          if (!disposedRef.current && !disconnected) handlePortError(session, fakePort, err, t)
        } finally {
          fakePort.disconnect()
          foregroundPortsRef.current.delete(fakePort)
        }
      }
    } else {
      port.postMessage(
        createConversationPortMessage({
          session,
          stop,
          stopGenerationId,
          requestGenerationId,
        }),
      )
    }
  }

  useEffect(() => {
    const portListener = () => {
      if (replacedPortRef.current === port) {
        replacedPortRef.current = null
        return
      }
      if (disposedRef.current) return
      const nextPort = Browser.runtime.connect()
      portRef.current = nextPort
      setPort(nextPort)
      setIsReady(true)
    }

    port.onDisconnect.addListener(portListener)
    return () => {
      port.onDisconnect.removeListener(portListener)
    }
  }, [port])
  useEffect(() => {
    if (useForegroundFetch) {
      return () => {}
    } else {
      port.onMessage.addListener(portMessageListener)
      return () => {
        port.onMessage.removeListener(portMessageListener)
      }
    }
  }, [port, conversationItemData])

  const getRetryFn = (session) => async () => {
    updateAnswer(`<p class="gpt-loading">${t('Waiting for response...')}</p>`, false, 'answer')
    setIsReady(false)

    const conversationRecords = session.conversationRecords.map((record) => ({ ...record }))
    if (retryRecordRef.current === null && conversationRecords.length > 0) {
      const lastRecord = conversationRecords[conversationRecords.length - 1]
      if (
        conversationItemData[conversationItemData.length - 1].done &&
        conversationItemData.length > 1 &&
        lastRecord.question === conversationItemData[conversationItemData.length - 2].content
      ) {
        retryRecordRef.current = conversationRecords.pop()
      }
    }
    const newSession = createRetrySession(session, conversationRecords, retryRecordRef.current)
    setSession(newSession)
    try {
      partialAnswerRef.current = ''
      if (!isReady) {
        ++requestGenerationIdRef.current
        const stopGenerationId = ++retryGenerationIdRef.current
        await postMessage({ stop: true, stopGenerationId })
      }
      await postMessage({ session: newSession })
    } catch (e) {
      const retryRecord = retryRecordRef.current
      setSession((currentSession) => finalizeInterruptedSession(currentSession, '', retryRecord))
      partialAnswerRef.current = ''
      retryRecordRef.current = null
      updateAnswer(e, false, 'error')
      setIsReady(true)
    }
  }

  const retryFn = useMemo(() => getRetryFn(session), [session, isReady, conversationItemData, port])

  return (
    <div className="gpt-inner cgb-chat-card">
      <div className="gpt-header cgb-chat-header">
        <div
          className="gpt-util-group cgb-chat-header__start"
          style={props.notClampSize ? undefined : { flexGrow: 1 }}
        >
          <img src={logo} alt="" width="20" height="20" className="cgb-chat-header__logo" />
          <select
            name="model"
            aria-label={t('Model')}
            className="normal-button cgb-chat-model-select"
            required
            value={selectedApiModeValue}
            onChange={(e) => {
              if (e.target.value === UNMATCHED_API_MODE_VALUE) return

              let apiMode = null
              let modelName = 'customModel'
              if (e.target.value !== '-1') {
                const selectedApiMode = apiModes[Number(e.target.value)]
                if (!selectedApiMode) return
                apiMode = selectedApiMode
                modelName = apiModeToModelName(apiMode)
              }
              const newSession = {
                ...session,
                modelName,
                apiMode,
                aiName: apiMode
                  ? getApiModeDisplayLabel(apiMode, t, customOpenAIProviders)
                  : modelNameToDesc(modelName, t, config.customModelName),
              }
              if (config.autoRegenAfterSwitchModel && conversationItemData.length > 0)
                getRetryFn(newSession)()
              else setSession(newSession)
            }}
          >
            {selectedApiModeValue === UNMATCHED_API_MODE_VALUE && (
              <option value={UNMATCHED_API_MODE_VALUE} disabled>
                {currentAiName}
              </option>
            )}
            {apiModes.map((apiMode, index) => {
              const desc = getApiModeDisplayLabel(apiMode, t, customOpenAIProviders)
              if (desc) {
                return (
                  <option value={index} key={index}>
                    {desc}
                  </option>
                )
              }
            })}
            <option value={-1}>{t(Models.customModel.desc)}</option>
          </select>
        </div>
        <div className="gpt-util-group cgb-chat-header__end" style={{ flexGrow: 1 }}>
          {!config.disableWebModeHistory && session && session.conversationId && (
            <a
              title={t('Continue on official website')}
              aria-label={t('Continue on official website')}
              href={'https://chatgpt.com/chat/' + session.conversationId}
              target="_blank"
              rel="nofollow noopener noreferrer"
              className="cgb-icon-btn gpt-util-icon"
            >
              <LinkExternalIcon size={15} aria-hidden="true" />
            </a>
          )}
          {!props.pageMode && (
            <button
              type="button"
              className="cgb-icon-btn gpt-util-icon"
              title={t('Open Side Panel')}
              aria-label={t('Open Side Panel')}
              onClick={() => {
                const sendResult = Browser.runtime.sendMessage({
                  type: OPEN_SIDE_PANEL_CHAT_TYPE,
                  data: { session },
                })
                if (sendResult && typeof sendResult.catch === 'function') {
                  sendResult.catch((error) => {
                    console.error('[ConversationCard] Failed to open side panel:', error)
                  })
                }
              }}
            >
              <SidebarExpandIcon size={15} aria-hidden="true" />
            </button>
          )}
          <DeleteButton
            size={15}
            text={t('Clear Conversation')}
            onConfirm={async () => {
              ++requestGenerationIdRef.current
              const stopGenerationId = ++retryGenerationIdRef.current
              try {
                await postMessage({ stop: true, stopGenerationId })
              } catch (error) {
                console.warn(
                  '[ConversationCard] Failed to stop generation before clearing conversation:',
                  error,
                )
              }
              if (disposedRef.current) return
              if (!useForegroundFetch) {
                replacedPortRef.current = port
                port.disconnect()
                const nextPort = Browser.runtime.connect()
                portRef.current = nextPort
                setPort(nextPort)
              }
              partialAnswerRef.current = ''
              retryRecordRef.current = null
              Browser.runtime.sendMessage({
                type: 'DELETE_CONVERSATION',
                data: {
                  conversationId: session.conversationId,
                },
              })
              setConversationItemData([])
              const newSession = initSession({
                ...session,
                question: null,
                conversationRecords: [],
              })
              newSession.sessionId = session.sessionId
              setSession(newSession)
              setIsReady(true)
            }}
          />
          {!props.pageMode && (
            <button
              type="button"
              title={t('Store to Independent Conversation Page')}
              aria-label={t('Store to Independent Conversation Page')}
              className="cgb-icon-btn gpt-util-icon"
              onClick={() => {
                const newSession = {
                  ...session,
                  sessionName: new Date().toLocaleString(),
                  autoClean: false,
                  sessionId: uuidv4(),
                }
                setSession(newSession)
                createSession(newSession).then(() =>
                  Browser.runtime.sendMessage({
                    type: 'OPEN_URL',
                    data: {
                      url: Browser.runtime.getURL('IndependentPanel.html') + '?from=store',
                    },
                  }),
                )
              }}
            >
              <ArchiveIcon size={15} aria-hidden="true" />
            </button>
          )}
          {conversationItemData.length > 0 && (
            <button
              type="button"
              title={t('Jump to bottom')}
              aria-label={t('Jump to bottom')}
              className="cgb-icon-btn gpt-util-icon"
              onClick={() => {
                bodyRef.current.scrollTo({
                  top: bodyRef.current.scrollHeight,
                  behavior: 'smooth',
                })
              }}
            >
              <MoveToBottomIcon size={15} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            title={t('Save Conversation')}
            aria-label={t('Save Conversation')}
            className="cgb-icon-btn gpt-util-icon"
            onClick={() => {
              let output = ''
              session.conversationRecords.forEach((data) => {
                output += `${t('Question')}:\n\n${data.question}\n\n${t('Answer')}:\n\n${
                  data.answer
                }\n\n<hr/>\n\n`
              })
              downloadBlob(output, 'conversation.md', 'text/plain;charset=utf-8')
            }}
          >
            <DesktopDownloadIcon size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div
        ref={bodyRef}
        className="markdown-body cgb-chat-body"
        style={
          props.notClampSize
            ? { flexGrow: 1, minHeight: 0 }
            : { maxHeight: windowSize[1] * 0.55 + 'px', resize: 'vertical' }
        }
      >
        {conversationItemData.map((data, idx) => (
          <ConversationItem
            content={data.content}
            key={idx}
            type={data.type}
            descName={data.type === 'answer' && currentAiName}
            onRetry={idx === conversationItemData.length - 1 ? retryFn : null}
          />
        ))}
      </div>
      {props.waitForTrigger && !triggered ? (
        <div className="cgb-chat-trigger-bar">
          <button
            type="button"
            className="cgb-btn cgb-btn--tonal manual-btn"
            onClick={() => {
              setConversationItemData([
                new ConversationItemData(
                  'answer',
                  `<p class="gpt-loading">${t(`Waiting for response...`)}</p>`,
                ),
              ])
              setTriggered(true)
              setIsReady(false)
            }}
          >
            <SearchIcon size="small" aria-hidden="true" />
            <span>{t('Ask ChatGPT')}</span>
          </button>
        </div>
      ) : (
        <InputBox
          enabled={isReady}
          postMessage={postMessage}
          reverseResizeDir={props.pageMode}
          onSubmit={async (question) => {
            const newQuestion = new ConversationItemData('question', question)
            const newAnswer = new ConversationItemData(
              'answer',
              `<p class="gpt-loading">${t('Waiting for response...')}</p>`,
            )
            partialAnswerRef.current = ''
            retryRecordRef.current = null
            setConversationItemData([...conversationItemData, newQuestion, newAnswer])
            setIsReady(false)

            const newSession = { ...session, question, isRetry: false }
            setSession(newSession)
            try {
              await postMessage({ session: newSession })
            } catch (e) {
              if (disposedRef.current) return
              updateAnswer(e, false, 'error')
            }
            if (disposedRef.current || !bodyRef.current) return
            bodyRef.current.scrollTo({
              top: bodyRef.current.scrollHeight,
              behavior: 'instant',
            })
          }}
        />
      )}
    </div>
  )
}

ConversationCard.propTypes = {
  session: PropTypes.object.isRequired,
  question: PropTypes.string,
  onUpdate: PropTypes.func,
  notClampSize: PropTypes.bool,
  pageMode: PropTypes.bool,
  waitForTrigger: PropTypes.bool,
}

export default memo(ConversationCard)
