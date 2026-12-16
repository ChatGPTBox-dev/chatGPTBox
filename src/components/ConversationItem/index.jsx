import { memo, useState } from 'react'
import { ChevronDownIcon, ChevronUpIcon, SyncIcon } from '@primer/octicons-react'
import CopyButton from '../CopyButton'
import ReadButton from '../ReadButton'
import PropTypes from 'prop-types'
import MarkdownRender from '../MarkdownRender/markdown.jsx'
import { useTranslation } from 'react-i18next'

function AnswerTitle({ descName }) {
  const { t } = useTranslation()

  return <span className="cgb-msg__author">{descName ? descName : t('Loading...')}</span>
}

AnswerTitle.propTypes = {
  descName: PropTypes.string,
}

export function ConversationItem({ type, content, descName, onRetry }) {
  const { t } = useTranslation()
  const [collapsed, setCollapsed] = useState(false)

  const renderCollapseButton = () => (
    <button
      type="button"
      title={collapsed ? t('Expand') : t('Collapse')}
      aria-label={collapsed ? t('Expand') : t('Collapse')}
      aria-expanded={!collapsed}
      className="cgb-icon-btn gpt-util-icon"
      onClick={() => setCollapsed((prev) => !prev)}
    >
      {collapsed ? (
        <ChevronDownIcon size={14} aria-hidden="true" />
      ) : (
        <ChevronUpIcon size={14} aria-hidden="true" />
      )}
    </button>
  )

  const renderRetryButton = () =>
    onRetry ? (
      <button
        type="button"
        title={t('Retry')}
        aria-label={t('Retry')}
        className="cgb-icon-btn gpt-util-icon"
        onClick={onRetry}
      >
        <SyncIcon size={14} aria-hidden="true" />
      </button>
    ) : null

  switch (type) {
    case 'question':
      return (
        <article className="chatgptbox-question cgb-msg cgb-msg--question" dir="auto">
          <div className="gpt-header cgb-msg__header">
            <span className="cgb-msg__author">{t('You')}</span>
            <div className="gpt-util-group">
              <CopyButton contentFn={() => content.replace(/\n<hr\/>$/, '')} size={14} />
              <ReadButton contentFn={() => content} size={14} />
              {renderCollapseButton()}
            </div>
          </div>
          {!collapsed && <MarkdownRender>{content}</MarkdownRender>}
        </article>
      )
    case 'answer':
      return (
        <article className="chatgptbox-answer cgb-msg cgb-msg--answer" dir="auto">
          <div className="gpt-header cgb-msg__header">
            <AnswerTitle descName={descName} />
            <div className="gpt-util-group">
              {renderRetryButton()}
              {descName && (
                <CopyButton contentFn={() => content.replace(/\n<hr\/>$/, '')} size={14} />
              )}
              {descName && <ReadButton contentFn={() => content} size={14} />}
              {renderCollapseButton()}
            </div>
          </div>
          {!collapsed && <MarkdownRender>{content}</MarkdownRender>}
        </article>
      )
    case 'error':
      return (
        <article className="chatgptbox-error cgb-msg cgb-msg--error" dir="auto" role="alert">
          <div className="gpt-header cgb-msg__header">
            <span className="cgb-msg__author">{t('Error')}</span>
            <div className="gpt-util-group">
              {renderRetryButton()}
              <CopyButton contentFn={() => content.replace(/\n<hr\/>$/, '')} size={14} />
              {renderCollapseButton()}
            </div>
          </div>
          {!collapsed && <MarkdownRender>{content}</MarkdownRender>}
        </article>
      )
  }
}

ConversationItem.propTypes = {
  type: PropTypes.oneOf(['question', 'answer', 'error']).isRequired,
  content: PropTypes.string.isRequired,
  descName: PropTypes.string,
  onRetry: PropTypes.func,
}

export default memo(ConversationItem)
