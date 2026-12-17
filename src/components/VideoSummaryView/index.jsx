import PropTypes from 'prop-types'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatVideoOffset } from '../../video-summary/time.mjs'

const MESSAGE_KEYS = {
  MODEL_LOGIN_REQUIRED: 'Sign in to the selected AI provider, then retry the summary.',
  MODEL_PROVIDER_PAGE_REQUIRED: 'Open the selected AI provider page, then retry the summary.',
  MODEL_OUTPUT_INCOMPLETE:
    'The model response reached its output limit; available content was preserved.',
  VIDEO_SUMMARY_LOCATIONS_PARTIALLY_UNAVAILABLE:
    'Some chapter or key-moment locations are unavailable.',
  YOUTUBE_VIDEO_UNAVAILABLE: 'This YouTube video is unavailable or restricted.',
  YOUTUBE_INVALID_VIDEO_ID: 'The YouTube video changed or could not be identified.',
  YOUTUBE_PLAYER_RESPONSE_UNAVAILABLE: 'YouTube video information could not be loaded.',
  YOUTUBE_SUBTITLES_NOT_FOUND: 'No usable YouTube subtitles were found.',
  YOUTUBE_SUBTITLE_REQUEST_FAILED: 'YouTube subtitles could not be loaded.',
  YOUTUBE_SUBTITLE_PARSE_FAILED: 'YouTube subtitles could not be read.',
  YOUTUBE_AUDIO_NOT_FOUND: 'No usable YouTube audio source was found.',
  VIDEO_MEDIA_SOURCE_EXPIRED: 'The video source expired. Refresh the page and try again.',
  MEDIAKIT_API_KEY_REQUIRED: 'Configure the MediaKit API key, then try again.',
  VIDEO_MEDIA_LOCAL_HEADERS_UNSUPPORTED:
    'Local media fallback is unavailable because this source requires unsupported request headers.',
  VIDEO_SUMMARY_SUBMISSION_UNKNOWN:
    'The transcription submission outcome is unknown and was not retried.',
  VIDEO_SUMMARY_PORT_DISCONNECTED:
    'The video summary connection was interrupted. Reopen or reload the video page to start again.',
}

const STAGE_KEYS = {
  'resolving-source': 'Preparing video source…',
  'loading-native-subtitles': 'Reading subtitles…',
  'submitting-url': 'Submitting audio for transcription…',
  downloading: 'Downloading audio…',
  uploading: 'Uploading audio…',
  'submitting-upload': 'Submitting audio for transcription…',
  transcribing: 'Transcribing audio…',
  'summarizing-chunks': 'Summarizing transcript…',
  'synthesizing-summary': 'Writing the summary…',
}

const PLATFORM_LABELS = {
  bilibili: 'Bilibili',
  youtube: 'YouTube',
}

function messageFor(code, t) {
  return t(MESSAGE_KEYS[code] || 'Video Summary Unknown Error')
}

function timestampLabel(startMs, endMs = null, unknownLabel = 'Unknown') {
  const start = formatVideoOffset(startMs) || unknownLabel
  return Number.isFinite(endMs) ? `${start} - ${formatVideoOffset(endMs) || unknownLabel}` : start
}

function isBusyPhase(phase) {
  return ['starting', 'running', 'cancelling', 'reattaching'].includes(phase)
}

/**
 * One human-readable line describing what the task is doing right now.
 * Returns null when there is nothing worth saying (idle, or a finished result).
 */
function statusText({ taskState, canCancel, t }) {
  const phase = taskState?.phase
  if (phase === 'cancelling') return t('Cancelling summary')
  if (phase === 'reattaching') return t('Reattaching summary')
  if (phase === 'starting' || phase === 'running') {
    const stage = taskState?.activeStage
    if (stage && STAGE_KEYS[stage]) return t(STAGE_KEYS[stage])
    return t('Summarizing video…')
  }
  if (phase === 'complete') return null
  if (phase === 'failed') return null
  if (canCancel) return t('Summarizing video…')
  return null
}

function SourceSelection({
  sourceChoice,
  subtitleTracks,
  selectedSubtitleTrackId,
  subtitleDiscoveryStatus,
  sourceActionsDisabled,
  onSelectSubtitleTrack,
  onChooseSource,
}) {
  const { t } = useTranslation()
  const selectId = useId()
  const hasTracks = subtitleTracks.length > 0
  const nativeDisabled = sourceActionsDisabled || !hasTracks || !selectedSubtitleTrackId
  const notice =
    !hasTracks && subtitleDiscoveryStatus === 'login-required'
      ? t('Sign in to Bilibili to check for AI subtitles')
      : !hasTracks
      ? t('No video subtitles available')
      : null

  return (
    <section className="video-summary-view__source" aria-labelledby={`${selectId}-title`}>
      <h3 id={`${selectId}-title`} className="video-summary-view__section-title">
        {t('Source')}
      </h3>
      <div className="video-summary-view__field">
        <label htmlFor={selectId}>{t('Subtitle track')}</label>
        <select
          id={selectId}
          data-source-choice="native-subtitle"
          disabled={sourceActionsDisabled || !hasTracks}
          value={selectedSubtitleTrackId || ''}
          onChange={(event) => onSelectSubtitleTrack(event.currentTarget.value)}
        >
          {subtitleTracks.map((track) => (
            <option key={track.id} value={track.id}>
              {track.label} · {t(`Video Summary Source ${track.sourceKind}`)}
            </option>
          ))}
        </select>
        {notice ? <p className="video-summary-view__hint">{notice}</p> : null}
      </div>
      <div className="video-summary-view__source-actions">
        <button
          type="button"
          data-source-choice="native-subtitle"
          className={`cgb-btn cgb-btn--compact ${
            sourceChoice === 'native-subtitle' ? 'cgb-btn--primary is-selected' : 'cgb-btn--primary'
          }`}
          disabled={nativeDisabled}
          onClick={() => onChooseSource('native-subtitle')}
        >
          {t('Summarize subtitles')}
        </button>
        <button
          type="button"
          data-source-choice="asr"
          className={`cgb-btn cgb-btn--compact ${
            sourceChoice === 'asr' ? 'cgb-btn--tonal is-selected' : 'cgb-btn--tonal'
          }`}
          disabled={sourceActionsDisabled}
          onClick={() => onChooseSource('asr')}
        >
          {t('Transcribe audio instead')}
        </button>
      </div>
    </section>
  )
}

SourceSelection.propTypes = {
  sourceChoice: PropTypes.string,
  subtitleTracks: PropTypes.arrayOf(PropTypes.object).isRequired,
  selectedSubtitleTrackId: PropTypes.string,
  subtitleDiscoveryStatus: PropTypes.string,
  sourceActionsDisabled: PropTypes.bool.isRequired,
  onSelectSubtitleTrack: PropTypes.func.isRequired,
  onChooseSource: PropTypes.func.isRequired,
}

function AsrConfirmation({ disabled, onConfirmAsr, onCancelAsrConfirmation }) {
  const { t } = useTranslation()
  const titleId = useId()
  return (
    <section
      className="video-summary-view__confirm"
      role="alertdialog"
      aria-modal="false"
      aria-labelledby={titleId}
    >
      <h3 id={titleId} className="video-summary-view__section-title">
        {t('Transcribe audio?')}
      </h3>
      <p>
        {t(
          'ASR uploads audio to a remote service. Confirm that you accept remote retention and the cancellation cost before continuing.',
        )}
      </p>
      <div className="video-summary-view__actions">
        <button
          type="button"
          className="cgb-btn cgb-btn--primary cgb-btn--compact"
          data-action="confirm-asr"
          disabled={disabled}
          onClick={onConfirmAsr}
        >
          {t('Confirm ASR')}
        </button>
        <button
          type="button"
          className="cgb-btn cgb-btn--compact"
          data-action="cancel-asr"
          onClick={onCancelAsrConfirmation}
        >
          {t('Cancel')}
        </button>
      </div>
    </section>
  )
}

AsrConfirmation.propTypes = {
  disabled: PropTypes.bool.isRequired,
  onConfirmAsr: PropTypes.func.isRequired,
  onCancelAsrConfirmation: PropTypes.func.isRequired,
}

function TimestampButton({ startMs, endMs = null, label, onSeekTo }) {
  const { t } = useTranslation()
  return (
    <button
      type="button"
      className="video-summary-view__timestamp"
      data-seek-ms={String(startMs)}
      aria-label={`${t('Jump to')} ${timestampLabel(startMs, endMs, t('Unknown'))}`}
      onClick={() => onSeekTo(startMs)}
    >
      {label || timestampLabel(startMs, endMs, t('Unknown'))}
    </button>
  )
}

TimestampButton.propTypes = {
  startMs: PropTypes.number.isRequired,
  endMs: PropTypes.number,
  label: PropTypes.string,
  onSeekTo: PropTypes.func.isRequired,
}

function ResultActions({ hasResult, onArchive, onAskAboutVideo, onDownloadMarkdown }) {
  const { t } = useTranslation()
  return (
    <div className="video-summary-view__actions video-summary-view__actions--result">
      <button
        type="button"
        className="cgb-btn cgb-btn--primary cgb-btn--compact"
        data-action="ask-about-video"
        disabled={!hasResult}
        onClick={onAskAboutVideo}
      >
        {t('Ask about this video')}
      </button>
      <button
        type="button"
        className="cgb-btn cgb-btn--compact"
        data-action="archive"
        disabled={!hasResult}
        onClick={onArchive}
      >
        {t('Archive summary')}
      </button>
      <button
        type="button"
        className="cgb-btn cgb-btn--compact"
        data-action="download-markdown"
        disabled={!hasResult}
        onClick={onDownloadMarkdown}
      >
        {t('Download Markdown')}
      </button>
    </div>
  )
}

ResultActions.propTypes = {
  hasResult: PropTypes.bool.isRequired,
  onArchive: PropTypes.func.isRequired,
  onAskAboutVideo: PropTypes.func.isRequired,
  onDownloadMarkdown: PropTypes.func.isRequired,
}

function TaskStatus({
  taskState,
  canCancel,
  canRetrySummary,
  retryFromCheckpoint,
  onCancelTask,
  onRetrySummary,
}) {
  const { t } = useTranslation()
  const cancelPendingRef = useRef(false)
  const [cancelPending, setCancelPending] = useState(false)
  const phase = taskState?.phase
  const busy = isBusyPhase(phase)
  const text = statusText({ taskState, canCancel, t })

  // A new task (or a retry) re-enables the cancel button after a previous cancel click.
  useEffect(() => {
    if (!cancelPendingRef.current) return
    if (phase === 'running' || phase === 'starting') {
      cancelPendingRef.current = false
      setCancelPending(false)
    }
  }, [phase, taskState?.taskId])

  if (!busy && !canRetrySummary) return null

  return (
    <div className="video-summary-view__status" role="status" aria-live="polite">
      {busy ? (
        <>
          <progress
            className="video-summary-view__progress"
            aria-label={text || t('Summarizing video…')}
          />
          <span className="video-summary-view__status-text">{text}</span>
          {canCancel ? (
            <button
              type="button"
              className="cgb-btn cgb-btn--danger cgb-btn--compact"
              data-action="cancel-task"
              disabled={cancelPending}
              onClick={() => {
                if (cancelPendingRef.current) return
                cancelPendingRef.current = true
                setCancelPending(true)
                onCancelTask()
              }}
            >
              {t(cancelPending ? 'Cancelling summary' : 'Cancel summary')}
            </button>
          ) : null}
        </>
      ) : null}
      {canRetrySummary ? (
        <button
          type="button"
          className="cgb-btn cgb-btn--tonal cgb-btn--compact"
          data-action="retry-summary"
          onClick={onRetrySummary}
        >
          {t(retryFromCheckpoint ? 'Retry summary only' : 'Retry')}
        </button>
      ) : null}
    </div>
  )
}

TaskStatus.propTypes = {
  taskState: PropTypes.object,
  canCancel: PropTypes.bool.isRequired,
  retryFromCheckpoint: PropTypes.bool,
  canRetrySummary: PropTypes.bool.isRequired,
  onCancelTask: PropTypes.func.isRequired,
  onRetrySummary: PropTypes.func.isRequired,
}

export default function VideoSummaryView({
  platform,
  videoTitle,
  sourceChoice,
  subtitleTracks = [],
  selectedSubtitleTrackId,
  subtitleDiscoveryStatus,
  asrConfirmationVisible = false,
  sourceActionsDisabled = false,
  canCancel = false,
  canRetrySummary = false,
  retryFromCheckpoint = true,
  taskState,
  onSelectSubtitleTrack,
  onChooseSource,
  onConfirmAsr,
  onCancelAsrConfirmation,
  onArchive,
  onAskAboutVideo,
  onDownloadMarkdown,
  onDownloadTranscript,
  onSeekTo,
  onCancelTask,
  onRetrySummary,
}) {
  const { t } = useTranslation()
  const [showAsrConfirmation, setShowAsrConfirmation] = useState(asrConfirmationVisible)
  const headingId = useId()

  useEffect(() => setShowAsrConfirmation(asrConfirmationVisible), [asrConfirmationVisible])

  const result = taskState?.result || null
  const warnings = Array.isArray(result?.warnings) ? result.warnings : []
  const chapters = Array.isArray(result?.chapters) ? result.chapters : []
  const keyMoments = Array.isArray(result?.keyMoments) ? result.keyMoments : []
  const resultTranscriptSegments = Array.isArray(result?.transcriptSegments)
    ? result.transcriptSegments
    : []
  // Before a result exists, the selected subtitle track's cues are the transcript.
  // The side panel only receives cues for the selected track.
  const selectedTrack = subtitleTracks.find((track) => track.id === selectedSubtitleTrackId)
  const selectedTrackSegments = Array.isArray(selectedTrack?.cues)
    ? selectedTrack.cues
        .filter((cue) => Number.isFinite(cue?.startMs) && typeof cue?.text === 'string')
        .map((cue, index) => ({
          id: `cue-${index}`,
          startMs: cue.startMs,
          endMs: cue.endMs,
          text: cue.text,
        }))
    : []
  const transcriptSegments =
    selectedTrackSegments.length > 0 ? selectedTrackSegments : resultTranscriptSegments
  const hasTranscript = transcriptSegments.length > 0
  const busy = isBusyPhase(taskState?.phase)

  const sourceSelection = (
    <SourceSelection
      sourceChoice={sourceChoice}
      subtitleTracks={subtitleTracks}
      selectedSubtitleTrackId={selectedSubtitleTrackId}
      subtitleDiscoveryStatus={subtitleDiscoveryStatus}
      sourceActionsDisabled={sourceActionsDisabled}
      onSelectSubtitleTrack={onSelectSubtitleTrack}
      onChooseSource={(choice) => {
        setShowAsrConfirmation(choice === 'asr')
        onChooseSource(choice)
      }}
    />
  )

  return (
    <section className="video-summary-view" data-platform={platform} aria-labelledby={headingId}>
      <header className="video-summary-view__header">
        <h2 id={headingId}>{videoTitle || t('Video summary')}</h2>
        <p className="video-summary-view__meta">
          {PLATFORM_LABELS[platform] ? (
            <span className="video-summary-view__platform">{t(PLATFORM_LABELS[platform])}</span>
          ) : null}
        </p>
      </header>

      {!result || busy ? sourceSelection : null}

      {showAsrConfirmation ? (
        <AsrConfirmation
          disabled={sourceActionsDisabled}
          onConfirmAsr={() => {
            setShowAsrConfirmation(false)
            onConfirmAsr()
          }}
          onCancelAsrConfirmation={() => {
            setShowAsrConfirmation(false)
            onCancelAsrConfirmation()
          }}
        />
      ) : null}

      <TaskStatus
        taskState={taskState}
        canCancel={canCancel}
        canRetrySummary={canRetrySummary}
        retryFromCheckpoint={retryFromCheckpoint}
        onCancelTask={onCancelTask}
        onRetrySummary={onRetrySummary}
      />

      {taskState?.errorMessage ? (
        <p className="video-summary-view__error" role="alert">
          {messageFor(taskState.errorMessage, t)}
        </p>
      ) : null}

      {warnings.length > 0 ? (
        <ul className="video-summary-view__warnings" role="status">
          {warnings.map((warning, index) => (
            <li key={`${warning}-${index}`}>{messageFor(warning, t)}</li>
          ))}
        </ul>
      ) : null}

      {result ? (
        <section className="video-summary-view__result" aria-label={t('Summary')}>
          <h3 className="video-summary-view__section-title">{t('Summary')}</h3>
          {result.overview || result.rawSummaryText ? (
            <p className="video-summary-view__overview">
              {result.overview || result.rawSummaryText}
            </p>
          ) : null}
          {chapters.length > 0 ? (
            <details className="cgb-disclosure" data-section="chapters" open>
              <summary>{t('Chapters')}</summary>
              <div className="cgb-disclosure__body">
                <ol className="video-summary-view__chapters">
                  {chapters.map((chapter, index) => (
                    <li key={`${chapter.title}-${chapter.startMs}-${index}`}>
                      {Number.isFinite(chapter.startMs) ? (
                        <TimestampButton
                          startMs={chapter.startMs}
                          endMs={chapter.endMs}
                          onSeekTo={onSeekTo}
                        />
                      ) : null}
                      <strong>{chapter.title}</strong>
                      <p>{chapter.summary}</p>
                    </li>
                  ))}
                </ol>
              </div>
            </details>
          ) : null}
          {keyMoments.length > 0 ? (
            <details className="cgb-disclosure" data-section="key-content">
              <summary>{t('Key content')}</summary>
              <div className="cgb-disclosure__body">
                <ul className="video-summary-view__moments">
                  {keyMoments.map((item, index) => (
                    <li key={`${item.point}-${item.startMs}-${index}`}>
                      {Number.isFinite(item.startMs) ? (
                        <TimestampButton
                          startMs={item.startMs}
                          label={timestampLabel(item.startMs, null, t('Unknown'))}
                          onSeekTo={onSeekTo}
                        />
                      ) : null}
                      <span>{item.point}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </details>
          ) : null}
          <ResultActions
            hasResult={Boolean(result)}
            onArchive={onArchive}
            onAskAboutVideo={onAskAboutVideo}
            onDownloadMarkdown={onDownloadMarkdown}
          />
        </section>
      ) : (
        !busy && (
          <p className="video-summary-view__empty">
            {t('Choose a subtitle track or transcribe the audio to get a summary.')}
          </p>
        )
      )}

      {result && !busy && (
        <details className="cgb-disclosure" data-section="sources">
          <summary>{t('Summary source')}</summary>
          <div className="cgb-disclosure__body">{sourceSelection}</div>
        </details>
      )}

      <details className="cgb-disclosure" data-section="transcript" open={hasTranscript && !result}>
        <summary>{t('Transcript')}</summary>
        <div className="cgb-disclosure__body video-summary-view__transcript-scroll">
          <div className="video-summary-view__actions video-summary-view__actions--transcript">
            <button
              type="button"
              className="cgb-btn cgb-btn--compact"
              data-action="download-transcript"
              disabled={!hasTranscript}
              onClick={onDownloadTranscript}
            >
              {t('Download transcript')}
            </button>
          </div>
          {hasTranscript ? (
            <ol className="video-summary-view__transcript">
              {transcriptSegments.map((segment) => (
                <li key={segment.id || `${segment.startMs}-${segment.endMs}`}>
                  <TimestampButton
                    startMs={segment.startMs}
                    endMs={segment.endMs}
                    onSeekTo={onSeekTo}
                  />
                  <span>
                    {segment.speaker ? `${segment.speaker}: ` : ''}
                    {segment.text}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="video-summary-view__hint">
              {t('The transcript appears here after the video is summarized or transcribed.')}
            </p>
          )}
        </div>
      </details>
    </section>
  )
}

VideoSummaryView.propTypes = {
  platform: PropTypes.oneOf(['bilibili', 'youtube']).isRequired,
  videoTitle: PropTypes.string,
  sourceChoice: PropTypes.string,
  subtitleTracks: PropTypes.arrayOf(
    PropTypes.shape({
      id: PropTypes.string.isRequired,
      label: PropTypes.string.isRequired,
      language: PropTypes.string,
      sourceKind: PropTypes.oneOf(['author', 'automatic', 'bilibili-ai', 'ai', 'unknown'])
        .isRequired,
      cues: PropTypes.array,
    }),
  ),
  selectedSubtitleTrackId: PropTypes.string,
  subtitleDiscoveryStatus: PropTypes.string,
  asrConfirmationVisible: PropTypes.bool,
  sourceActionsDisabled: PropTypes.bool.isRequired,
  canCancel: PropTypes.bool,
  canRetrySummary: PropTypes.bool,
  retryFromCheckpoint: PropTypes.bool,
  taskState: PropTypes.object,
  onSelectSubtitleTrack: PropTypes.func.isRequired,
  onChooseSource: PropTypes.func.isRequired,
  onConfirmAsr: PropTypes.func.isRequired,
  onCancelAsrConfirmation: PropTypes.func.isRequired,
  onArchive: PropTypes.func.isRequired,
  onAskAboutVideo: PropTypes.func.isRequired,
  onDownloadMarkdown: PropTypes.func.isRequired,
  onDownloadTranscript: PropTypes.func.isRequired,
  onSeekTo: PropTypes.func.isRequired,
  onCancelTask: PropTypes.func.isRequired,
  onRetrySummary: PropTypes.func.isRequired,
}
