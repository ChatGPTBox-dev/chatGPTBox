import { changeLanguage } from 'i18next'

export function handleIndependentPanelMessage(message) {
  if (message?.type !== 'CHANGE_LANG') return
  changeLanguage(message.data.lang)
}
