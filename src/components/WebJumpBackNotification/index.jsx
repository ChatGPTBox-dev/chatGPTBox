import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import PropTypes from 'prop-types'
import Browser from 'webextension-polyfill'
import { useTheme } from '../../hooks/use-theme.mjs'
import { getUserConfig } from '../../config/index.mjs'
import { ToastRegion } from '../ui/ToastRegion.jsx'

const WebJumpBackNotification = (props) => {
  const { t } = useTranslation()
  const [, config] = useTheme()
  const [open, setOpen] = useState(true)

  const message = props.chatgptMode
    ? t('Please keep this tab open. You can now use the web mode of ChatGPTBox')
    : t('You have successfully logged in for ChatGPTBox and can now return')

  const actions = (
    <>
      {props.chatgptMode && (
        <button
          type="button"
          className="cgb-btn cgb-btn--compact"
          onClick={() => {
            Browser.runtime.sendMessage({
              type: 'PIN_TAB',
              data: {
                saveAsChatgptConfig: true,
              },
            })
          }}
        >
          {t('Pin Tab')}
        </button>
      )}
      <button
        type="button"
        className="cgb-btn cgb-btn--primary cgb-btn--compact"
        onClick={async () => {
          Browser.runtime.sendMessage({
            type: 'ACTIVATE_URL',
            data: {
              tabId: (await getUserConfig()).notificationJumpBackTabId,
            },
          })
        }}
      >
        {t('Go Back')}
      </button>
    </>
  )

  return (
    <ToastRegion
      open={open}
      message={message}
      announcement={`${message}. Actions available`}
      actions={actions}
      autoCloseMs={7000}
      themeMode={config.themeMode || 'auto'}
      closeLabel={t('Close')}
      onClose={() => {
        setOpen(false)
        props.container?.remove?.()
      }}
    />
  )
}

WebJumpBackNotification.propTypes = {
  container: PropTypes.object.isRequired,
  chatgptMode: PropTypes.bool,
}

export default WebJumpBackNotification
