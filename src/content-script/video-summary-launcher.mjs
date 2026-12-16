import i18next from 'i18next'

const LAUNCHER_CLASS = 'video-summary-launcher'
const ERROR_CLASS = 'video-summary-launcher__error'

function translate(key, fallback) {
  const translated = i18next?.t?.(key)
  return typeof translated === 'string' && translated.length > 0 ? translated : fallback
}

/**
 * Renders the single compact "Video summary" launcher button in the page.
 * Only the button (and an optional short failure notice) lives in the site DOM.
 */
export function createVideoSummaryLauncher({ targetElement, onClick }) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = `cgb-btn cgb-btn--compact cgb-btn--tonal ${LAUNCHER_CLASS}`
  button.dataset.videoSummaryLauncher = ''
  // No aria-haspopup: the browser side panel is not a dialog. No aria-label:
  // the visible text already names the button.
  button.textContent = translate('Video summary', 'Video summary')
  button.addEventListener('click', onClick)
  targetElement.prepend(button)

  let errorNode = null

  const clearFailure = () => {
    errorNode?.remove()
    errorNode = null
  }

  const showFailure = () => {
    if (errorNode) return
    errorNode = document.createElement('span')
    errorNode.className = ERROR_CLASS
    errorNode.setAttribute('role', 'alert')
    errorNode.textContent = translate(
      'Could not open the video summary panel. Try again.',
      'Could not open the video summary panel. Try again.',
    )
    button.after(errorNode)
  }

  return {
    button,
    clearFailure,
    showFailure,
    retarget(nextTargetElement) {
      nextTargetElement.prepend(button)
      if (errorNode) button.after(errorNode)
    },
    dispose() {
      button.removeEventListener('click', onClick)
      clearFailure()
      button.remove()
    },
    get isConnected() {
      return button.isConnected
    },
  }
}
