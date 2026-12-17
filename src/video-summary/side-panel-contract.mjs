export const TOOLBAR_POPUP_PATH = 'popup.html?popup=true'
export const OPEN_TOOLBAR_WORKSPACE_TYPE = 'OPEN_TOOLBAR_WORKSPACE'
export const TOOLBAR_VIDEO_SUMMARY_AVAILABLE_TYPE = 'TOOLBAR_VIDEO_SUMMARY_AVAILABLE'

export function isTrustedToolbarPopupSender(sender, runtime) {
  return (
    Boolean(runtime?.id) &&
    sender?.id === runtime.id &&
    sender?.tab == null &&
    sender?.url === runtime?.getURL?.(TOOLBAR_POPUP_PATH)
  )
}

export const VIDEO_SUMMARY_SIDE_PANEL_PATH = 'SidePanel.html'
export const OPEN_SIDE_PANEL_VIDEO_SUMMARY_TYPE = 'OPEN_SIDE_PANEL_VIDEO_SUMMARY'
export const SIDE_PANEL_VIDEO_SUMMARY_REQUEST_TYPE = 'SIDE_PANEL_VIDEO_SUMMARY_REQUEST'
export const CONSUME_SIDE_PANEL_VIDEO_SUMMARY_REQUEST_TYPE =
  'CONSUME_SIDE_PANEL_VIDEO_SUMMARY_REQUEST'
export const VIDEO_SUMMARY_PANEL_PORT_NAME = 'video-summary-panel'

export const VIDEO_SUMMARY_PANEL_SUBSCRIBE_TYPE = 'SUBSCRIBE'
export const VIDEO_SUMMARY_PANEL_ACTION_TYPE = 'ACTION'
export const VIDEO_SUMMARY_PANEL_VIEW_STATE_TYPE = 'VIEW_STATE'

export const VIDEO_SUMMARY_PANEL_ACTIONS = Object.freeze([
  'select-subtitle-track',
  'choose-source',
  'confirm-asr',
  'cancel-asr-confirmation',
  'archive',
  'ask-about-video',
  'download-markdown',
  'download-transcript',
  'seek',
  'cancel-task',
  'retry-summary',
])

export const VIDEO_SUMMARY_SOURCE_CHOICES = Object.freeze(['native-subtitle', 'asr'])

function isPlainObject(value) {
  if (value === null || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function isGeneration(value) {
  return Number.isSafeInteger(value) && value >= 0
}

/**
 * Parses a message sent from the side panel over the tab port.
 * Returns a normalized `{ type, generation, action, value }`, or `null` when the
 * shape is invalid. Never throws so a malformed message cannot break the listener.
 */
export function parseVideoSummaryPanelMessage(value) {
  if (!isPlainObject(value)) return null
  if (value.type === VIDEO_SUMMARY_PANEL_SUBSCRIBE_TYPE) {
    return { type: VIDEO_SUMMARY_PANEL_SUBSCRIBE_TYPE }
  }
  if (value.type !== VIDEO_SUMMARY_PANEL_ACTION_TYPE) return null
  if (!isGeneration(value.generation)) return null
  if (!VIDEO_SUMMARY_PANEL_ACTIONS.includes(value.action)) return null
  const action = value.action
  let parsedValue = null
  if (action === 'select-subtitle-track') {
    if (typeof value.value !== 'string' || value.value.length === 0) return null
    parsedValue = value.value
  } else if (action === 'choose-source') {
    if (!VIDEO_SUMMARY_SOURCE_CHOICES.includes(value.value)) return null
    parsedValue = value.value
  } else if (action === 'seek') {
    if (typeof value.value !== 'number' || !Number.isFinite(value.value) || value.value < 0) {
      return null
    }
    parsedValue = value.value
  } else if ('value' in value && value.value !== undefined) {
    return null
  }
  return {
    type: VIDEO_SUMMARY_PANEL_ACTION_TYPE,
    generation: value.generation,
    action,
    value: parsedValue,
  }
}

/**
 * Builds the serializable view published to the side panel. Deliberately omits the
 * source snapshot, media candidates, and provider data: the panel only needs display
 * props and the task state.
 */
export function createVideoSummaryPanelView({
  platform,
  videoTitle,
  sourceChoice,
  subtitleTracks,
  selectedSubtitleTrackId,
  subtitleDiscoveryStatus,
  asrConfirmationVisible,
  sourceActionsDisabled,
  canCancel,
  canRetrySummary,
  taskState,
  loading,
}) {
  return {
    platform,
    videoTitle: typeof videoTitle === 'string' ? videoTitle : '',
    sourceChoice: VIDEO_SUMMARY_SOURCE_CHOICES.includes(sourceChoice) ? sourceChoice : null,
    subtitleTracks: Array.isArray(subtitleTracks)
      ? subtitleTracks.map((track) => {
          const isSelected = track?.id === selectedSubtitleTrackId
          return {
            id: String(track?.id ?? ''),
            language: String(track?.language ?? ''),
            label: String(track?.label ?? ''),
            sourceKind: String(track?.sourceKind ?? ''),
            // Only the selected track carries cues, and only plain cue fields:
            // never subtitle URLs or any other source metadata.
            ...(isSelected && Array.isArray(track?.cues)
              ? {
                  cues: track.cues
                    .filter(
                      (cue) =>
                        Number.isFinite(cue?.startMs) &&
                        Number.isFinite(cue?.endMs) &&
                        typeof cue?.text === 'string',
                    )
                    .map((cue) => ({ startMs: cue.startMs, endMs: cue.endMs, text: cue.text })),
                }
              : {}),
          }
        })
      : [],
    selectedSubtitleTrackId:
      typeof selectedSubtitleTrackId === 'string' ? selectedSubtitleTrackId : null,
    subtitleDiscoveryStatus:
      typeof subtitleDiscoveryStatus === 'string' ? subtitleDiscoveryStatus : null,
    asrConfirmationVisible: asrConfirmationVisible === true,
    sourceActionsDisabled: sourceActionsDisabled === true,
    canCancel: canCancel === true,
    canRetrySummary: canRetrySummary === true,
    taskState: taskState ?? null,
    loading: loading === true,
  }
}

/**
 * Authenticates the side-panel end of the tab port. The panel is an extension page,
 * so the sender must be this extension, must not belong to a tab, and its URL must be
 * exactly the SidePanel.html extension URL.
 */
export function isTrustedVideoSummaryPanelSender(sender, runtime) {
  if (!sender || typeof sender !== 'object') return false
  if (!runtime || typeof runtime.getURL !== 'function') return false
  if (sender.id !== runtime.id) return false
  if (sender.tab !== undefined && sender.tab !== null) return false
  const expected = runtime.getURL(VIDEO_SUMMARY_SIDE_PANEL_PATH)
  return sender.url === expected
}
