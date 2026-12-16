import PropTypes from 'prop-types'
import { useEffect, useId, useState } from 'react'
import Browser from 'webextension-polyfill'
import { useTranslation } from 'react-i18next'
import {
  MAX_VIDEO_SUMMARY_MAX_OUTPUT_TOKENS,
  MIN_VIDEO_SUMMARY_MAX_OUTPUT_TOKENS,
  normalizeVideoSummaryMaxOutputTokens,
} from '../../video-summary/settings.mjs'
import { Switch } from '../../components/ui/Switch.jsx'

export function buildExportCredentialWarningMessage() {
  return 'Exporting all data writes plaintext API credentials to disk, including the MediaKit API key.'
}

VideoSummarySettings.propTypes = {
  config: PropTypes.object.isRequired,
  updateConfig: PropTypes.func.isRequired,
}

export function VideoSummarySettings({ config, updateConfig }) {
  const { t } = useTranslation()
  const maxTokensId = useId()
  const maxTokensHintId = useId()
  const mediaKitKeyId = useId()
  const [keyDraft, setKeyDraft] = useState('')
  const [keyState, setKeyState] = useState({ present: false })
  const [isKeyStateLoading, setIsKeyStateLoading] = useState(false)
  const [isKeyActionPending, setIsKeyActionPending] = useState(false)

  useEffect(() => {
    let cancelled = false
    const loadState = async () => {
      setIsKeyStateLoading(true)
      try {
        const response = await Browser.runtime.sendMessage({
          type: 'VIDEO_SUMMARY_MEDIAKIT_KEY_STATE',
        })
        if (!cancelled && response && typeof response.present === 'boolean') {
          setKeyState({ present: response.present })
        }
      } catch (error) {
        console.warn('[popup] Failed to load MediaKit key state:', error)
      } finally {
        if (!cancelled) setIsKeyStateLoading(false)
      }
    }

    void loadState()
    return () => {
      cancelled = true
    }
  }, [])

  const normalizedDraft = String(keyDraft || '').trim()
  const hasDraft = normalizedDraft.length > 0

  const setMediaKitKey = async () => {
    if (!hasDraft) return
    setIsKeyActionPending(true)
    try {
      const response = await Browser.runtime.sendMessage({
        type: 'VIDEO_SUMMARY_SET_MEDIAKIT_KEY',
        data: { apiKey: normalizedDraft },
      })
      if (response && typeof response.present === 'boolean') {
        setKeyState({ present: response.present })
      } else {
        setKeyState({ present: true })
      }
      setKeyDraft('')
    } finally {
      setIsKeyActionPending(false)
    }
  }

  const deleteMediaKitKey = async () => {
    setIsKeyActionPending(true)
    try {
      const response = await Browser.runtime.sendMessage({
        type: 'VIDEO_SUMMARY_DELETE_MEDIAKIT_KEY',
      })
      if (response && typeof response.present === 'boolean') {
        setKeyState({ present: response.present })
      } else {
        setKeyState({ present: false })
      }
    } finally {
      setIsKeyActionPending(false)
    }
  }

  const keyStatusLabel = isKeyStateLoading
    ? t('Loading...')
    : keyState.present
    ? t('Configured (masked)')
    : t('Not configured')

  return (
    <section className="cgb-card popup-section">
      <h3 className="cgb-card__title">{t('Video summary')}</h3>
      <div className="cgb-settings-stack">
        <Switch
          label={t('Enable speaker identification for ASR')}
          checked={config.bilibiliSpeakerIdentificationEnabled !== false}
          onChange={(event) =>
            updateConfig({
              bilibiliSpeakerIdentificationEnabled: event.target.checked,
            })
          }
        />

        <div className="cgb-field">
          <label className="cgb-field__label" htmlFor={maxTokensId}>
            <span>{t('Video summary max output tokens')}</span>
            <span className="cgb-range-value">
              {normalizeVideoSummaryMaxOutputTokens(config.bilibiliSummaryMaxOutputTokens)}
            </span>
          </label>
          <input
            id={maxTokensId}
            className="cgb-input"
            type="number"
            min={MIN_VIDEO_SUMMARY_MAX_OUTPUT_TOKENS}
            max={MAX_VIDEO_SUMMARY_MAX_OUTPUT_TOKENS}
            step="1000"
            aria-describedby={maxTokensHintId}
            value={normalizeVideoSummaryMaxOutputTokens(config.bilibiliSummaryMaxOutputTokens)}
            onChange={(event) =>
              updateConfig({
                bilibiliSummaryMaxOutputTokens: normalizeVideoSummaryMaxOutputTokens(
                  event.target.value,
                ),
              })
            }
          />
          <p id={maxTokensHintId} className="cgb-field__hint">
            {t('This budget is shared by model reasoning and the final summary output.')}
          </p>
        </div>

        <div className="cgb-inline-notice">
          {t(
            'ASR uploads audio to a remote service. You will be asked to confirm remote retention and the cancellation cost each time you run ASR.',
          )}
        </div>

        <div className="cgb-field">
          <label className="cgb-field__label" htmlFor={mediaKitKeyId}>
            <span>{t('MediaKit API key')}</span>
            <span className={`cgb-badge ${keyState.present ? 'cgb-badge--success' : ''}`}>
              {keyStatusLabel}
              {keyState.present ? <span aria-label="masked-key"> ••••••••</span> : null}
            </span>
          </label>
          <input
            id={mediaKitKeyId}
            className="cgb-input"
            type="password"
            value={keyDraft}
            placeholder={t('Enter MediaKit API key')}
            onChange={(event) => setKeyDraft(event.target.value)}
            autoComplete="off"
          />
          <div className="cgb-settings-row">
            <button
              type="button"
              className="cgb-btn cgb-btn--tonal cgb-btn--compact"
              disabled={!hasDraft || isKeyActionPending}
              onClick={() => void setMediaKitKey()}
            >
              {keyState.present ? t('Replace API key') : t('Set API key')}
            </button>
            <button
              type="button"
              className="cgb-btn cgb-btn--danger cgb-btn--compact"
              disabled={!keyState.present || isKeyActionPending}
              onClick={() => void deleteMediaKitKey()}
            >
              {t('Delete API key')}
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}
