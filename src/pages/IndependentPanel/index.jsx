import { render } from 'preact'
import '../../_locales/i18n-react'
import App from './App'
import Browser from 'webextension-polyfill'
import { changeLanguage } from 'i18next'
import { getPreferredLanguageKey } from '../../config/index.mjs'
import { handleIndependentPanelMessage } from './runtime-message.mjs'

document.body.style.margin = 0
document.body.style.overflow = 'hidden'
getPreferredLanguageKey().then((lang) => {
  changeLanguage(lang)
})
Browser.runtime.onMessage.addListener(handleIndependentPanelMessage)
render(<App />, document.getElementById('app'))
