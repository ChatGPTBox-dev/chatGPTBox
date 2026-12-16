import i18next from 'i18next'
import { OPEN_SIDE_PANEL_CHAT_TYPE } from '../background/side-panel-chat.mjs'
import { OPEN_SIDE_PANEL_VIDEO_SUMMARY_TYPE } from '../video-summary/side-panel-contract.mjs'
import { getVideoSummaryLauncherIntent } from './video-summary-launcher.mjs'

const HOST_ID = 'chatgptbox-video-summary-edge-launcher'
const VIDEO_FAILURE_KEY = 'Could not open the video summary panel. Try again.'
const CHAT_FAILURE_KEY = 'Could not open the chat panel. Try again.'
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'

// The launcher is a single fixed-position shadow host. Every declaration lives
// in the shadow root and the host resets inherited page styles, so a site's
// global button rules cannot change the 44px target or its placement.
const STYLE = `
  :host {
    all: initial;
    position: fixed;
    top: 33.33%;
    right: 0;
    transform: translateY(-50%);
    z-index: 2147483647;
    direction: ltr;
    color-scheme: light dark;
    font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto,
      'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  }

  :host([hidden]) {
    display: none;
  }

  .launcher {
    display: grid;
    place-items: center;
    box-sizing: border-box;
    width: 44px;
    height: 44px;
    padding: 0;
    border: 1px solid light-dark(oklch(88% 0.012 252), oklch(36% 0.014 260));
    border-right: 0;
    border-radius: 12px 0 0 12px;
    background-color: light-dark(oklch(100% 0 0 / 0.94), oklch(24% 0.01 260 / 0.94));
    color: light-dark(oklch(22% 0.015 260), oklch(93% 0.008 250));
    box-shadow: 0 1px 3px rgb(0 0 0 / 0.16), 0 4px 14px rgb(0 0 0 / 0.1);
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }

  .launcher:hover {
    background-color: light-dark(oklch(95.4% 0.012 252 / 0.97), oklch(28.5% 0.014 260 / 0.97));
  }

  .launcher:focus-visible {
    outline: 2px solid light-dark(oklch(51% 0.19 258), oklch(76% 0.14 255));
    outline-offset: -3px;
  }

  .launcher-icon {
    display: block;
    width: 22px;
    height: 22px;
    pointer-events: none;
  }

  .launcher-logo {
    display: block;
    width: 28px;
    height: 28px;
    border-radius: 7px;
    pointer-events: none;
  }

  .failure {
    position: absolute;
    top: 50%;
    right: 52px;
    transform: translateY(-50%);
    box-sizing: border-box;
    width: max-content;
    max-width: min(16rem, calc(100vw - 60px));
    padding: 0.375rem 0.625rem;
    border: 1px solid light-dark(oklch(88% 0.012 252), oklch(36% 0.014 260));
    border-radius: 8px;
    background-color: light-dark(oklch(100% 0 0), oklch(24% 0.01 260));
    color: light-dark(oklch(50% 0.19 25), oklch(73% 0.15 24));
    box-shadow: 0 2px 10px rgb(0 0 0 / 0.14);
    font-size: 12px;
    line-height: 1.35;
    text-align: left;
    white-space: normal;
  }
`

function translate(key, fallback) {
  const translated = i18next?.t?.(key)
  return typeof translated === 'string' && translated.length > 0 ? translated : fallback
}

function applyStyles(shadow) {
  if (typeof CSSStyleSheet === 'function' && CSSStyleSheet.prototype.replaceSync) {
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(STYLE)
    shadow.adoptedStyleSheets = [sheet]
    return
  }
  const style = document.createElement('style')
  style.textContent = STYLE
  shadow.append(style)
}

function createIcon() {
  const icon = document.createElementNS(SVG_NAMESPACE, 'svg')
  icon.setAttribute('class', 'launcher-icon')
  icon.setAttribute('viewBox', '0 0 24 24')
  icon.setAttribute('fill', 'none')
  icon.setAttribute('stroke', 'currentColor')
  icon.setAttribute('stroke-width', '1.8')
  icon.setAttribute('stroke-linecap', 'round')
  icon.setAttribute('stroke-linejoin', 'round')
  icon.setAttribute('aria-hidden', 'true')
  icon.setAttribute('focusable', 'false')
  for (const path of [
    'M11 3.5 12.9 8.1 17.5 10 12.9 11.9 11 16.5 9.1 11.9 4.5 10 9.1 8.1Z',
    'M18.2 14.8 19 16.9 21.1 17.7 19 18.5 18.2 20.6 17.4 18.5 15.3 17.7 17.4 16.9Z',
  ]) {
    const pathElement = document.createElementNS(SVG_NAMESPACE, 'path')
    pathElement.setAttribute('d', path)
    icon.append(pathElement)
  }
  return icon
}

function defaultIsTrusted(event) {
  return event?.isTrusted === true
}

/**
 * The extension logo is web-accessible on every site, so it is the first
 * choice for recognisability. A page CSP that blocks extension images makes
 * the load fail, and the inline sparkle icon takes its place.
 */
function createLogo(getExtensionUrl) {
  let src
  try {
    src = getExtensionUrl('logo.png')
  } catch {
    return null
  }
  if (typeof src !== 'string' || src.length === 0) return null
  const logo = document.createElement('img')
  logo.className = 'launcher-logo'
  logo.alt = ''
  logo.setAttribute('aria-hidden', 'true')
  logo.addEventListener('error', () => logo.replaceWith(createIcon()), { once: true })
  logo.src = src
  return logo
}

function isTopFrame() {
  try {
    return globalThis.top == null || globalThis.top === globalThis.self
  } catch {
    return false
  }
}

/** The side panel page also loads this bundle, but must never show a launcher. */
function isExtensionPage() {
  try {
    return globalThis.location?.protocol === 'chrome-extension:'
  } catch {
    return false
  }
}

/**
 * Mounts the document's single icon-only launcher at the physical right edge.
 * The click handler runs synchronously: a current video intent sends the video
 * summary message, anything else sends the existing chat message with
 * `focusOnly`. Synthetic clicks are ignored so page scripts cannot open panels.
 */
export function mountVideoSummaryEdgeLauncher({
  getIntent = getVideoSummaryLauncherIntent,
  sendMessage,
  isTrusted = defaultIsTrusted,
  translate: translateFn = translate,
  getExtensionUrl = (path) => globalThis.chrome?.runtime?.getURL?.(path),
} = {}) {
  if (typeof sendMessage !== 'function') {
    throw new Error('VIDEO_SUMMARY_EDGE_LAUNCHER_SEND_REQUIRED')
  }
  if (isExtensionPage() || !isTopFrame() || typeof document?.createElement !== 'function') {
    return null
  }

  const host = document.createElement('div')
  host.id = HOST_ID
  const shadow = host.attachShadow({ mode: 'open' })
  applyStyles(shadow)

  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'launcher'
  const label = translateFn('Open Side Panel', 'Open Side Panel')
  button.setAttribute('aria-label', label)
  button.title = label
  button.append(createLogo(getExtensionUrl) ?? createIcon())
  shadow.append(button)

  let failureNode = null
  let disposed = false

  const clearFailure = () => {
    failureNode?.remove()
    failureNode = null
  }

  const showFailure = (key) => {
    if (failureNode || disposed) return
    failureNode = document.createElement('div')
    failureNode.className = 'failure'
    failureNode.setAttribute('role', 'alert')
    failureNode.textContent = translateFn(key, key)
    shadow.append(failureNode)
  }

  const onClick = (event) => {
    if (!isTrusted(event)) return
    clearFailure()
    let intent = null
    try {
      intent = getIntent() || null
    } catch {
      intent = null
    }
    const message = intent
      ? { type: OPEN_SIDE_PANEL_VIDEO_SUMMARY_TYPE, data: { pageIdentity: intent.pageIdentity } }
      : { type: OPEN_SIDE_PANEL_CHAT_TYPE, data: { focusOnly: true } }
    const failureKey = intent ? VIDEO_FAILURE_KEY : CHAT_FAILURE_KEY
    let result
    try {
      // No await before this call: Chrome requires the user gesture here.
      result = sendMessage(message)
    } catch {
      showFailure(failureKey)
      return
    }
    Promise.resolve(result).then(
      (response) => {
        if (response && response.ok === false) showFailure(failureKey)
      },
      () => showFailure(failureKey),
    )
  }

  button.addEventListener('click', onClick)
  ;(document.body ?? document.documentElement).append(host)

  return {
    host,
    button,
    setVisible(visible) {
      if (disposed) return
      host.hidden = !visible
    },
    dispose() {
      if (disposed) return
      disposed = true
      button.removeEventListener('click', onClick)
      clearFailure()
      host.remove()
    },
  }
}

let activeLauncher = null

/** Ensures one launcher per content document, replacing any earlier mount. */
export function ensureVideoSummaryEdgeLauncher(options) {
  activeLauncher?.dispose()
  activeLauncher = mountVideoSummaryEdgeLauncher(options)
  return activeLauncher
}
