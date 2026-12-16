import PropTypes from 'prop-types'
import { memo, useCallback, useState } from 'react'
import { ThumbsupIcon, ThumbsdownIcon } from '@primer/octicons-react'
import Browser from 'webextension-polyfill'
import { useTranslation } from 'react-i18next'

const FeedbackForChatGPTWeb = (props) => {
  const { t } = useTranslation()
  const [action, setAction] = useState(null)

  const clickThumbsUp = useCallback(async () => {
    if (action) {
      return
    }
    setAction('thumbsUp')
    await Browser.runtime.sendMessage({
      type: 'FEEDBACK',
      data: {
        conversation_id: props.conversationId,
        message_id: props.messageId,
        rating: 'thumbsUp',
      },
    })
  }, [props, action])

  const clickThumbsDown = useCallback(async () => {
    if (action) {
      return
    }
    setAction('thumbsDown')
    await Browser.runtime.sendMessage({
      type: 'FEEDBACK',
      data: {
        conversation_id: props.conversationId,
        message_id: props.messageId,
        rating: 'thumbsDown',
        text: '',
        tags: [],
      },
    })
  }, [props, action])

  return (
    <div role="group" aria-label={t('Feedback')} className="gpt-feedback">
      <button
        type="button"
        aria-label={`${t('Feedback')}: +1`}
        aria-pressed={action === 'thumbsUp' ? 'true' : 'false'}
        onClick={clickThumbsUp}
        className={`cgb-icon-btn gpt-util-icon ${
          action === 'thumbsUp' ? 'gpt-feedback-selected' : ''
        }`.trim()}
      >
        <ThumbsupIcon size={14} aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label={`${t('Feedback')}: -1`}
        aria-pressed={action === 'thumbsDown' ? 'true' : 'false'}
        onClick={clickThumbsDown}
        className={`cgb-icon-btn gpt-util-icon ${
          action === 'thumbsDown' ? 'gpt-feedback-selected' : ''
        }`.trim()}
      >
        <ThumbsdownIcon size={14} aria-hidden="true" />
      </button>
    </div>
  )
}

FeedbackForChatGPTWeb.propTypes = {
  messageId: PropTypes.string.isRequired,
  conversationId: PropTypes.string.isRequired,
}

export default memo(FeedbackForChatGPTWeb)
