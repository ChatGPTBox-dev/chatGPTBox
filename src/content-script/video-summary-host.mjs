import Browser from 'webextension-polyfill'
import { downloadBlob } from '../utils/download-blob.mjs'
import { buildVideoSummaryMarkdown } from '../video-summary/markdown-export.mjs'
import { createVideoSummarySettingsSnapshot } from '../video-summary/settings.mjs'
import { selectPreferredSubtitleTrack } from '../video-summary/subtitle-tracks.mjs'
import { pageIdentitiesEqual } from '../video-summary/protocol.mjs'
import {
  TOOLBAR_VIDEO_SUMMARY_AVAILABLE_TYPE,
  isTrustedToolbarPopupSender,
  VIDEO_SUMMARY_PANEL_PORT_NAME,
  VIDEO_SUMMARY_PANEL_VIEW_STATE_TYPE,
  createVideoSummaryPanelView,
  isTrustedVideoSummaryPanelSender,
  parseVideoSummaryPanelMessage,
} from '../video-summary/side-panel-contract.mjs'
import { createSession, initDefaultSession } from '../services/local-session.mjs'
import { OPEN_SIDE_PANEL_CHAT_TYPE } from '../background/side-panel-chat.mjs'
import { getPreferredLanguageKey, getUserConfig } from '../config/index.mjs'
import { createVideoSummaryPortClient } from './video-summary-port.mjs'
import { registerVideoSummaryLauncherIntent } from './video-summary-launcher.mjs'
import { createDiagnosticLogger } from '../utils/diagnostic-logger.mjs'

const logger = createDiagnosticLogger('content', {
  allowedCodes: { has: (code) => typeof code === 'string' && /^[A-Z][A-Z0-9_]{2,63}$/.test(code) },
})

const PLATFORM_METADATA = Object.freeze({
  bilibili: Object.freeze({ productName: 'Bilibili', fileNameFallback: 'bilibili-summary' }),
  youtube: Object.freeze({ productName: 'YouTube', fileNameFallback: 'youtube-video-summary' }),
})
const BUSY_PHASES = new Set(['starting', 'running', 'cancelling', 'reattaching'])
const TASK_BY_PAGE = new Map()

function createPageKey(pageIdentity) {
  return `${pageIdentity.platform}:${pageIdentity.mediaId}`
}

function sanitizeFileName(value, fallback) {
  return String(value || fallback)
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-')
    .toLowerCase()
}

function formatTranscriptTimestamp(value) {
  const milliseconds = Math.max(0, Math.trunc(Number(value) || 0))
  const hours = Math.floor(milliseconds / 3_600_000)
  const minutes = Math.floor((milliseconds % 3_600_000) / 60_000)
  const seconds = Math.floor((milliseconds % 60_000) / 1000)
  const remainder = milliseconds % 1000
  return (
    [hours, minutes, seconds].map((part) => String(part).padStart(2, '0')).join(':') +
    `.${String(remainder).padStart(3, '0')}`
  )
}

function buildTranscriptText(segments) {
  return segments
    .map((segment) => {
      const range = `${formatTranscriptTimestamp(segment.startMs)} - ${formatTranscriptTimestamp(
        segment.endMs,
      )}`
      const speaker = segment.speaker ? `${String(segment.speaker).trim()}: ` : ''
      const text = String(segment.text || '')
        .replace(/\s+/g, ' ')
        .trim()
      return `[${range}] ${speaker}${text}`.trimEnd()
    })
    .join('\n')
}

function buildVideoQuestionDraft({ title, result }) {
  const chapterLines = (Array.isArray(result?.chapters) ? result.chapters : [])
    .map((chapter) => `- ${chapter.title}: ${chapter.summary || ''}`.trim())
    .join('\n')
  return [
    `Use only the structured video summary below when answering questions about "${
      title || 'this video'
    }".`,
    '',
    `Overview: ${result?.overview || result?.rawSummaryText || 'Unavailable'}`,
    '',
    'Key content:',
    ...(Array.isArray(result?.keyMoments) ? result.keyMoments : []).map(
      (item) => `- ${String(item?.point || '').trim()}`,
    ),
    '',
    'Chapter summaries:',
    chapterLines || '- None',
    '',
    'Question: ',
  ].join('\n')
}

function createInitialTaskState() {
  return {
    phase: 'idle',
    activeStage: null,
    checkpointAvailable: false,
    activeAttempt: false,
    retryable: false,
    taskId: null,
    generation: null,
    result: null,
    errorMessage: null,
  }
}

export { createInitialTaskState as __createInitialTaskState }

/**
 * Content-script host for the video summary side panel.
 *
 * Renders one compact launcher button in the page and owns the per-page workflow
 * (source discovery, task lifecycle, archive/downloads). The UI lives in the
 * extension side panel, which connects a tab port and drives this host through
 * validated actions. No video data beyond the button is placed in the site DOM,
 * and no provider data ever crosses the panel port.
 */
export function mountVideoSummaryHost({
  platform,
  bridge,
  pageIdentity: mountedPageIdentity,
  pageGeneration = 0,
  isPageCurrent = () => true,
  // Availability of the summarizable player. Kept separate from isCurrentPage so
  // a temporarily missing player never tears down task state or subscriptions.
  canOpenSummary = () => true,
  connect = Browser.runtime.connect.bind(Browser.runtime),
  runtime = Browser.runtime,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
}) {
  const metadata = PLATFORM_METADATA[platform]
  if (!metadata) throw new Error('VIDEO_SUMMARY_PLATFORM_REQUIRED')
  if (!bridge) throw new Error('VIDEO_SUMMARY_HOST_BRIDGE_REQUIRED')
  const pageIdentity = mountedPageIdentity || bridge.getCurrentPageIdentity?.()
  if (!pageIdentity) throw new Error('VIDEO_SUMMARY_PAGE_IDENTITY_REQUIRED')
  const videoId = pageIdentity.videoId
  const pageKey = createPageKey(pageIdentity)

  const state = {
    videoTitle: '',
    sourceChoice: null,
    sourceSnapshot: null,
    selectedSubtitleTrackId: null,
    asrConfirmationVisible: false,
    taskState: createInitialTaskState(),
    loading: false,
  }
  let disposed = false
  let snapshotRetryTimer = null
  let pendingAction = null
  let pendingStart = null
  let client = null
  let clientDisconnected = false
  let panelPort = null
  let panelGeneration = 0
  let discoveryStarted = false
  // The last explicit start, and which step failed, decide what "Retry" does
  // when no task checkpoint exists to resume from.
  let lastStartChoice = null
  let failureKind = null

  const isCurrentPage = () =>
    !disposed &&
    isPageCurrent(pageIdentity, pageGeneration) &&
    pageIdentitiesEqual(bridge.getCurrentPageIdentity?.(), pageIdentity)

  // The host owns the workflow; the document's single edge launcher only needs a
  // synchronous answer to "may this click open the video summary?". The answer
  // re-checks the SPA identity and the adapter's player predicate at click time.
  const unregisterLauncherIntent = registerVideoSummaryLauncherIntent({
    pageIdentity,
    platform,
    isCurrent: () => isCurrentPage() && canOpenSummary() === true,
  })

  const publish = () => {
    if (!panelPort || !isCurrentPage()) return
    const taskState = state.taskState
    panelPort.postMessage({
      type: VIDEO_SUMMARY_PANEL_VIEW_STATE_TYPE,
      generation: panelGeneration,
      view: createVideoSummaryPanelView({
        platform,
        videoTitle: state.videoTitle,
        sourceChoice: state.sourceChoice,
        subtitleTracks: state.sourceSnapshot?.nativeSubtitleTracks || [],
        selectedSubtitleTrackId: state.selectedSubtitleTrackId,
        subtitleDiscoveryStatus: state.sourceSnapshot?.subtitleDiscovery?.conclusionStatus,
        asrConfirmationVisible: state.asrConfirmationVisible,
        sourceActionsDisabled: BUSY_PHASES.has(taskState.phase) || pendingAction !== null,
        canCancel:
          ['starting', 'running', 'cancelling'].includes(taskState.phase) &&
          Boolean(taskState.taskId) &&
          pendingAction !== 'cancel',
        canRetrySummary:
          ['complete', 'failed'].includes(taskState.phase) &&
          pendingAction === null &&
          (canRetryFromCheckpoint(taskState) || canRestart()),
        retryFromCheckpoint: canRetryFromCheckpoint(taskState),
        taskState,
        loading: state.loading,
      }),
    })
  }

  function canRetryFromCheckpoint(taskState) {
    return (
      taskState.checkpointAvailable === true &&
      taskState.activeAttempt !== true &&
      (taskState.phase === 'complete' || taskState.retryable === true)
    )
  }

  function canRestart() {
    return (
      state.taskState.phase === 'failed' && (failureKind === 'snapshot' || lastStartChoice !== null)
    )
  }

  function handleTaskEvent(event) {
    if (event.type === 'TASK_STATUS') {
      if (pendingAction === 'cancel') return
      state.taskState = {
        ...state.taskState,
        phase: 'running',
        activeStage: event.stage || null,
        checkpointAvailable: event.checkpointAvailable === true,
        activeAttempt: true,
        retryable: false,
        errorMessage: null,
      }
    } else if (event.type === 'TASK_CANCELLED') {
      pendingAction = null
      pendingStart = null
      TASK_BY_PAGE.delete(pageKey)
      state.taskState = createInitialTaskState()
    } else if (event.type === 'TASK_COMPLETED') {
      state.taskState = {
        ...state.taskState,
        phase: 'complete',
        activeStage: null,
        checkpointAvailable: event.checkpointAvailable === true,
        activeAttempt: false,
        retryable: false,
        result: event.result || null,
        errorMessage: null,
      }
      pendingAction = null
      if (!state.taskState.checkpointAvailable) TASK_BY_PAGE.delete(pageKey)
    } else if (event.type === 'TASK_ERROR' || event.type === 'TASK_FAILED') {
      failureKind = 'task'
      state.taskState = {
        ...state.taskState,
        phase: 'failed',
        activeStage: null,
        checkpointAvailable: event.checkpointAvailable === true,
        activeAttempt: false,
        retryable: event.checkpointAvailable === true,
        errorMessage: event.errorCode || event.message || 'VIDEO_SUMMARY_TASK_FAILED',
      }
      pendingAction = null
      if (!state.taskState.checkpointAvailable) TASK_BY_PAGE.delete(pageKey)
    }
    publish()
  }

  // The task port is opened lazily: on first SUBSCRIBE (to reattach a retained
  // task) or when a task starts. It is never held open from button injection.
  function ensureClient() {
    if (client && !clientDisconnected) return client
    clientDisconnected = false
    client = createVideoSummaryPortClient({
      pageIdentity,
      pageGeneration,
      pageBridge: bridge,
      connect,
      onEvent(event) {
        if (isCurrentPage()) handleTaskEvent(event)
      },
      onDisconnect() {
        if (!isCurrentPage()) return
        clientDisconnected = true
        if (state.taskState.phase !== 'complete') TASK_BY_PAGE.delete(pageKey)
        state.taskState = {
          ...state.taskState,
          phase: state.taskState.phase === 'complete' ? 'complete' : 'failed',
          activeAttempt: false,
          retryable: false,
          errorMessage:
            state.taskState.phase === 'complete'
              ? state.taskState.errorMessage
              : state.taskState.errorMessage || 'VIDEO_SUMMARY_PORT_DISCONNECTED',
          taskId: state.taskState.phase === 'complete' ? state.taskState.taskId : null,
          generation: state.taskState.phase === 'complete' ? state.taskState.generation : null,
        }
        pendingAction = null
        pendingStart = null
        publish()
      },
    })
    return client
  }

  const snapshotNeedsRetry = (snapshot) => {
    const tracks = snapshot?.nativeSubtitleTracks
    const status =
      snapshot?.subtitleDiscovery?.status || snapshot?.subtitleDiscovery?.conclusionStatus
    return (
      Array.isArray(tracks) && tracks.length === 0 && ['unavailable', 'not-found'].includes(status)
    )
  }

  async function applySnapshot(sourceSnapshot) {
    if (!isCurrentPage()) return false
    const selectedSubtitleTrackId = selectPreferredSubtitleTrack(
      sourceSnapshot?.nativeSubtitleTracks,
      await getPreferredLanguageKey(),
    )?.id
    if (!isCurrentPage()) return false
    state.sourceSnapshot = sourceSnapshot
    state.videoTitle = sourceSnapshot?.title || state.videoTitle
    state.selectedSubtitleTrackId = selectedSubtitleTrackId
    publish()
    return true
  }

  async function retryInitialSnapshot() {
    snapshotRetryTimer = null
    if (!isCurrentPage()) return
    try {
      await applySnapshot(await bridge.getSnapshot())
    } catch {
      // Discovery stays on the last known state; the user can still run ASR.
    }
  }

  async function loadInitialSnapshot() {
    if (!isCurrentPage() || discoveryStarted) return
    discoveryStarted = true
    state.loading = true
    publish()
    try {
      const sourceSnapshot = await bridge.getSnapshot()
      if (!(await applySnapshot(sourceSnapshot))) return
      if (snapshotNeedsRetry(sourceSnapshot)) {
        snapshotRetryTimer = setTimeoutFn(() => void retryInitialSnapshot(), 1000)
      }
    } catch (error) {
      if (!isCurrentPage()) return
      logger.warn('video-summary.snapshot.failed', { code: error?.message })
      failureKind = 'snapshot'
      state.taskState = {
        ...state.taskState,
        phase: 'failed',
        errorMessage: error?.message || 'VIDEO_SOURCE_SNAPSHOT_FAILED',
      }
    } finally {
      if (isCurrentPage()) {
        state.loading = false
        publish()
      }
    }
  }

  async function getSettingsSnapshot() {
    return createVideoSummarySettingsSnapshot({
      userConfig: await getUserConfig(),
      preferredLanguage: await getPreferredLanguageKey(),
    })
  }

  async function getModelSnapshot() {
    const userConfig = await getUserConfig()
    return {
      modelName: userConfig.modelName,
      apiMode:
        userConfig.apiMode && typeof userConfig.apiMode === 'object'
          ? { ...userConfig.apiMode }
          : userConfig.apiMode,
    }
  }

  async function ensureSourceSnapshot() {
    if (!isCurrentPage()) return null
    if (pageIdentitiesEqual(state.sourceSnapshot?.pageIdentity, pageIdentity)) {
      return state.sourceSnapshot
    }
    const sourceSnapshot = await bridge.getSnapshot()
    if (!isCurrentPage()) return null
    state.sourceSnapshot = sourceSnapshot
    state.videoTitle = sourceSnapshot?.title || state.videoTitle
    return sourceSnapshot
  }

  // A live task (starting/running/cancelling/reattaching) blocks a new start even
  // after the pending action has cleared, so a late TASK_STATUS can never allow a
  // duplicate start. A completed task keeps its retained entry for retry but does
  // not block a fresh run.
  const hasLiveTask = () =>
    BUSY_PHASES.has(state.taskState.phase) ||
    (TASK_BY_PAGE.has(pageKey) && state.taskState.phase !== 'complete')

  async function startTask(choice) {
    // A disconnected client is not a blocker: the next explicit start opens a
    // fresh task port. Nothing is ever started automatically.
    if (!isCurrentPage() || pendingAction !== null || hasLiveTask()) return
    if (choice === 'asr' && !state.asrConfirmationVisible) return
    lastStartChoice = choice
    failureKind = null
    state.asrConfirmationVisible = false
    state.sourceChoice = choice
    pendingAction = 'start'
    state.taskState = {
      ...createInitialTaskState(),
      phase: 'starting',
      activeStage: 'resolving-source',
    }
    publish()
    try {
      const sourceSnapshot = await ensureSourceSnapshot()
      if (!sourceSnapshot || !isCurrentPage()) return
      const settingsSnapshot = await getSettingsSnapshot()
      if (!isCurrentPage()) return
      const modelSnapshot = await getModelSnapshot()
      if (!isCurrentPage()) return
      // Paid media operations are denied by the background unless this is true.
      // It is derived only from an explicit, user-confirmed ASR choice on this
      // page; native-subtitle starts never carry it.
      const startedPromise = ensureClient().startTask({
        sourceChoice: choice,
        subtitleTrackId:
          choice === 'native-subtitle' ? state.selectedSubtitleTrackId || undefined : undefined,
        sourceSnapshot,
        settingsSnapshot: { ...settingsSnapshot, asrConfirmed: choice === 'asr' },
        modelSnapshot,
      })
      pendingStart = {
        requestId: startedPromise.requestId,
        taskId: startedPromise.taskId,
      }
      state.taskState = { ...state.taskState, taskId: startedPromise.taskId }
      publish()
      const started = await startedPromise
      if (!isCurrentPage()) return
      pendingStart = null
      if (!started.fence) return
      const task = { taskId: started.taskId, generation: started.generation }
      TASK_BY_PAGE.set(pageKey, task)
      state.taskState = {
        ...state.taskState,
        taskId: task.taskId,
        generation: task.generation,
        activeAttempt: true,
      }
    } catch (error) {
      if (!isCurrentPage()) return
      failureKind = 'start'
      TASK_BY_PAGE.delete(pageKey)
      pendingStart = null
      state.taskState = {
        ...createInitialTaskState(),
        phase: 'failed',
        errorMessage: error?.message || 'VIDEO_SUMMARY_TASK_FAILED',
      }
    } finally {
      if (isCurrentPage() && pendingAction === 'start') {
        pendingAction = null
        publish()
      }
    }
  }

  async function cancelTask() {
    if (!isCurrentPage() || ['cancel', 'retry'].includes(pendingAction)) return
    const task = TASK_BY_PAGE.get(pageKey)
    const start = pendingStart
    if (!task && !start) return
    pendingAction = 'cancel'
    state.taskState = { ...state.taskState, phase: 'cancelling' }
    publish()
    if (task) {
      await ensureClient().cancelTask(task)
      return
    }
    const cancelled = await ensureClient().cancelStart({
      targetStartRequestId: start.requestId,
      taskId: start.taskId,
    })
    if (!isCurrentPage()) return
    if (cancelled.status === 'cancelled') {
      pendingAction = null
      pendingStart = null
      state.taskState = createInitialTaskState()
    } else if (cancelled.fence) {
      const cancellingTask = {
        taskId: cancelled.fence.taskId,
        generation: cancelled.fence.generation,
      }
      TASK_BY_PAGE.set(pageKey, cancellingTask)
      state.taskState = {
        ...state.taskState,
        taskId: cancellingTask.taskId,
        generation: cancellingTask.generation,
      }
    }
    publish()
  }

  async function retrySummary() {
    if (!isCurrentPage() || pendingAction !== null) return
    const task = TASK_BY_PAGE.get(pageKey)
    if (state.taskState.phase === 'failed' && !canRetryFromCheckpoint(state.taskState)) {
      if (!canRestart()) return
      if (failureKind === 'snapshot') {
        state.taskState = createInitialTaskState()
        publish()
        discoveryStarted = false
        void loadInitialSnapshot()
        return
      }
      // A retried audio transcription is a new paid task, so it asks again.
      if (lastStartChoice === 'asr') {
        state.asrConfirmationVisible = true
        state.taskState = createInitialTaskState()
        publish()
        return
      }
      // The failed task has nothing to resume, so it must not block a new one.
      TASK_BY_PAGE.delete(pageKey)
      void startTask(lastStartChoice)
      return
    }
    if (
      !task ||
      !['complete', 'failed'].includes(state.taskState.phase) ||
      state.taskState.checkpointAvailable !== true ||
      state.taskState.activeAttempt === true ||
      (state.taskState.phase === 'failed' && state.taskState.retryable !== true)
    ) {
      return
    }
    pendingAction = 'retry'
    state.taskState = {
      ...state.taskState,
      phase: 'running',
      activeStage: 'synthesizing-summary',
      activeAttempt: true,
    }
    publish()
    try {
      const modelSnapshot = await getModelSnapshot()
      if (!isCurrentPage()) return
      const started = await ensureClient().retryTask({
        taskId: task.taskId,
        generation: task.generation,
        fromStage: 'synthesis',
        modelSnapshot,
      })
      if (!isCurrentPage()) return
      state.taskState = {
        ...state.taskState,
        taskId: started.taskId,
        generation: started.generation,
      }
    } finally {
      if (isCurrentPage() && pendingAction === 'retry') {
        pendingAction = null
        publish()
      }
    }
  }

  async function archiveSummary() {
    if (!isCurrentPage() || !state.taskState.result) return
    const session = await initDefaultSession()
    if (!isCurrentPage()) return
    const preferredLanguage = await getPreferredLanguageKey()
    if (!isCurrentPage()) return
    const markdown = buildVideoSummaryMarkdown({
      title: state.videoTitle,
      result: state.taskState.result,
      preferredLanguage,
    })
    const displayTitle = state.videoTitle || videoId
    session.sessionName = `${metadata.productName} summary: ${displayTitle}`
    session.question = `Summarize the ${metadata.productName} video "${displayTitle}".`
    session.conversationRecords = [{ question: session.question, answer: markdown }]
    if (!isCurrentPage()) return
    await createSession(session)
  }

  function askAboutVideo() {
    if (!isCurrentPage() || !state.taskState.result) return
    const displayTitle = state.videoTitle || videoId
    const draft = buildVideoQuestionDraft({
      title: displayTitle,
      result: state.taskState.result,
    })
    // The panel is already open: the background must reuse it rather than open
    // another pane or fall back to a normal tab (the relayed action has no
    // Chrome user activation).
    const sendResult = runtime.sendMessage({
      type: OPEN_SIDE_PANEL_CHAT_TYPE,
      data: {
        draft,
        sessionName: `${metadata.productName} Q&A: ${displayTitle}`,
        reuseOpenPanel: true,
        pageIdentity,
      },
    })
    if (sendResult && typeof sendResult.catch === 'function') {
      sendResult.catch((error) => {
        console.error('[video-summary-host] Failed to open side panel for video Q&A:', error)
      })
    }
  }

  function downloadTranscript() {
    if (!isCurrentPage()) return
    const resultSegments = state.taskState.result?.transcriptSegments
    const selectedTrack = state.sourceSnapshot?.nativeSubtitleTracks?.find(
      (track) => track.id === state.selectedSubtitleTrackId,
    )
    const segments =
      Array.isArray(selectedTrack?.cues) && selectedTrack.cues.length > 0
        ? selectedTrack.cues
        : resultSegments
    if (!Array.isArray(segments) || segments.length === 0) return
    const transcript = buildTranscriptText(segments)
    const blob = new Blob([transcript], { type: 'text/plain;charset=utf-8' })
    const filename = sanitizeFileName(state.videoTitle, metadata.fileNameFallback)
    downloadBlob(blob, `${filename}-transcript.txt`)
  }

  async function downloadMarkdown() {
    if (!isCurrentPage() || !state.taskState.result) return
    const preferredLanguage = await getPreferredLanguageKey()
    if (!isCurrentPage()) return
    const markdown = buildVideoSummaryMarkdown({
      title: state.videoTitle,
      result: state.taskState.result,
      preferredLanguage,
    })
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
    downloadBlob(blob, `${sanitizeFileName(state.videoTitle, metadata.fileNameFallback)}.md`)
  }

  function handleAction(message) {
    if (!isCurrentPage() || message.generation !== panelGeneration) return
    if (pendingAction !== null && message.action !== 'cancel-task') return
    switch (message.action) {
      case 'select-subtitle-track':
        if (state.sourceSnapshot?.nativeSubtitleTracks?.some((t) => t.id === message.value)) {
          state.selectedSubtitleTrackId = message.value
          publish()
        }
        return
      case 'choose-source':
        if (hasLiveTask()) return
        if (message.value === 'asr') {
          state.sourceChoice = 'asr'
          state.asrConfirmationVisible = true
          publish()
          return
        }
        void startTask('native-subtitle')
        return
      case 'confirm-asr':
        // Billable: only honored after the user explicitly chose ASR on this page.
        if (!state.asrConfirmationVisible) return
        void startTask('asr')
        return
      case 'cancel-asr-confirmation':
        state.asrConfirmationVisible = false
        publish()
        return
      case 'archive':
        void archiveSummary()
        return
      case 'ask-about-video':
        askAboutVideo()
        return
      case 'download-markdown':
        void downloadMarkdown()
        return
      case 'download-transcript':
        downloadTranscript()
        return
      case 'seek':
        try {
          bridge.seekTo(message.value)
        } catch {
          // The player element may be momentarily absent; ignore.
        }
        return
      case 'cancel-task':
        void cancelTask()
        return
      case 'retry-summary':
        void retrySummary()
        return
      default:
    }
  }

  function handlePanelMessage(value) {
    const message = parseVideoSummaryPanelMessage(value)
    if (!message || !isCurrentPage()) return
    if (message.type === 'SUBSCRIBE') {
      // A new subscription supersedes any earlier one: bump the generation so
      // stale actions from a closed panel are rejected.
      panelGeneration += 1
      if (!discoveryStarted) state.loading = true
      publish()
      void loadInitialSnapshot()
      const previousTask = TASK_BY_PAGE.get(pageKey)
      if (previousTask && pendingAction === null) {
        pendingAction = 'attach'
        state.taskState = {
          ...state.taskState,
          phase: 'reattaching',
          taskId: previousTask.taskId,
          generation: previousTask.generation,
          activeAttempt: true,
        }
        publish()
        ensureClient()
          .attachTask(previousTask)
          .catch((error) => {
            if (!isCurrentPage() || pendingAction !== 'attach') return
            failureKind = 'start'
            TASK_BY_PAGE.delete(pageKey)
            state.taskState = {
              ...createInitialTaskState(),
              phase: 'failed',
              errorMessage: error?.message || 'VIDEO_SUMMARY_TASK_FAILED',
            }
          })
          .finally(() => {
            if (!isCurrentPage() || pendingAction !== 'attach') return
            pendingAction = null
            publish()
          })
      }
      return
    }
    handleAction(message)
  }

  function handleConnect(port) {
    if (disposed || port?.name !== VIDEO_SUMMARY_PANEL_PORT_NAME) return
    if (!isTrustedVideoSummaryPanelSender(port.sender, runtime)) {
      port.disconnect?.()
      return
    }
    const onMessage = (value) => {
      if (panelPort === port) handlePanelMessage(value)
    }
    const onDisconnect = () => {
      port.onMessage.removeListener(onPortMessage)
      port.onDisconnect.removeListener(onDisconnect)
      if (panelPort === port) panelPort = null
    }
    // Exactly one listener per port so each message is handled once. A port
    // becomes current (and may act) only once it has sent SUBSCRIBE.
    const onPortMessage = (value) => {
      if (parseVideoSummaryPanelMessage(value)?.type === 'SUBSCRIBE' && isCurrentPage()) {
        panelPort?.disconnect?.()
        panelPort = port
        port.onDisconnect.addListener(onDisconnect)
      }
      onMessage(value)
    }
    port.onMessage.addListener(onPortMessage)
  }
  function handleToolbarProbe(message, sender) {
    if (
      message?.type !== TOOLBAR_VIDEO_SUMMARY_AVAILABLE_TYPE ||
      !isTrustedToolbarPopupSender(sender, runtime)
    )
      return undefined
    return isCurrentPage() ? Promise.resolve(true) : undefined
  }

  runtime.onConnect.addListener(handleConnect)
  runtime.onMessage?.addListener(handleToolbarProbe)

  return {
    dispose() {
      if (disposed) return
      disposed = true
      unregisterLauncherIntent()
      if (snapshotRetryTimer !== null) {
        clearTimeoutFn(snapshotRetryTimer)
        snapshotRetryTimer = null
      }
      runtime.onConnect.removeListener(handleConnect)
      runtime.onMessage?.removeListener(handleToolbarProbe)
      panelPort?.disconnect?.()
      panelPort = null
      client?.dispose()
    },
  }
}
