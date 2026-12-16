import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { JSDOM } from 'jsdom'
import {
  ensureVideoSummaryEdgeLauncher,
  mountVideoSummaryEdgeLauncher,
} from '../../../src/content-script/video-summary-edge-launcher.mjs'
import {
  getVideoSummaryLauncherIntent,
  registerVideoSummaryLauncherIntent,
} from '../../../src/content-script/video-summary-launcher.mjs'

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))
const identity = (videoId) => ({ platform: 'youtube', videoId, mediaId: videoId })

let dom
const originals = new Map()
const names = ['window', 'document', 'Node', 'Event', 'MouseEvent', 'HTMLElement']

before(() => {
  dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'https://www.youtube.com/',
  })
  for (const name of names) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
    Object.defineProperty(globalThis, name, { configurable: true, value: dom.window[name] })
  }
})

after(() => {
  dom.window.close()
  for (const name of names) {
    const descriptor = originals.get(name)
    if (descriptor) Object.defineProperty(globalThis, name, descriptor)
    else delete globalThis[name]
  }
})

beforeEach(() => {
  document.body.replaceChildren()
})

function createFixture({ getIntent, isTrusted = () => true, sendMessage } = {}) {
  const sent = []
  const launcher = mountVideoSummaryEdgeLauncher({
    ...(getIntent ? { getIntent } : {}),
    isTrusted,
    sendMessage:
      sendMessage ||
      ((message) => {
        sent.push(message)
        return Promise.resolve({ ok: true })
      }),
  })
  return { launcher, sent }
}

function failureText(launcher) {
  return launcher.host.shadowRoot.querySelector('[role="alert"]')?.textContent || ''
}

test('an ordinary page opens the existing chat flow with focusOnly', () => {
  const { launcher, sent } = createFixture()
  launcher.button.click()
  assert.deepEqual(sent, [{ type: 'OPEN_SIDE_PANEL_CHAT', data: { focusOnly: true } }])
  launcher.dispose()
})

test('a current video intent opens the video summary with its page identity', () => {
  const pageIdentity = identity('video-ready')
  const unregister = registerVideoSummaryLauncherIntent({
    pageIdentity,
    isCurrent: () => true,
  })
  const { launcher, sent } = createFixture()

  launcher.button.click()
  assert.equal(sent.length, 1, 'message must be sent synchronously in the click')
  assert.deepEqual(sent, [{ type: 'OPEN_SIDE_PANEL_VIDEO_SUMMARY', data: { pageIdentity } }])
  launcher.dispose()
  unregister()
})

test('a stale SPA identity falls back to chat instead of opening the old video', () => {
  let identityIsCurrent = true
  const unregister = registerVideoSummaryLauncherIntent({
    pageIdentity: identity('stale-video'),
    isCurrent: () => identityIsCurrent,
  })
  const { launcher, sent } = createFixture()

  identityIsCurrent = false
  launcher.button.click()
  assert.deepEqual(sent, [{ type: 'OPEN_SIDE_PANEL_CHAT', data: { focusOnly: true } }])
  launcher.dispose()
  unregister()
})

test('a missing main player falls back to chat even with a current identity', () => {
  let playerReady = false
  const unregister = registerVideoSummaryLauncherIntent({
    pageIdentity: identity('no-player'),
    isCurrent: () => playerReady,
  })
  const { launcher, sent } = createFixture()

  launcher.button.click()
  assert.deepEqual(sent, [{ type: 'OPEN_SIDE_PANEL_CHAT', data: { focusOnly: true } }])

  playerReady = true
  launcher.button.click()
  assert.equal(sent[1].type, 'OPEN_SIDE_PANEL_VIDEO_SUMMARY')
  launcher.dispose()
  unregister()
})

test('synthetic clicks are ignored so page scripts cannot open a panel', () => {
  const sent = []
  const launcher = mountVideoSummaryEdgeLauncher({
    sendMessage: (message) => {
      sent.push(message)
      return Promise.resolve({ ok: true })
    },
  })
  // Default predicate: a script-generated click is not trusted.
  launcher.button.click()
  assert.deepEqual(sent, [])
  launcher.dispose()
})

test('the launcher is icon-only with a stable accessible label', () => {
  const { launcher } = createFixture()
  assert.equal(launcher.button.type, 'button')
  assert.equal(launcher.button.getAttribute('aria-label'), 'Open Side Panel')
  assert.equal(launcher.button.title, 'Open Side Panel')
  assert.equal(launcher.button.textContent.trim(), '', 'no visible text label')
  // The extension logo is preferred; pages that block it fall back to the SVG.
  const icon = launcher.button.querySelector('img.launcher-logo, svg.launcher-icon')
  assert.ok(icon, 'icon missing')
  assert.equal(icon.getAttribute('aria-hidden'), 'true')
  assert.equal(launcher.host.shadowRoot.querySelector('style') !== null, true)
  launcher.dispose()
})

test('a rejected open shows a recoverable alert and the next click clears it', async () => {
  let attempt = 0
  const { launcher } = createFixture({
    sendMessage: () => {
      attempt += 1
      return attempt === 1 ? Promise.resolve({ ok: false }) : Promise.resolve({ ok: true })
    },
  })
  launcher.button.click()
  await flush()
  assert.match(failureText(launcher), /chat panel/i)
  assert.equal(launcher.host.shadowRoot.querySelector('[role="alert"]') !== null, true)

  launcher.button.click()
  await flush()
  assert.equal(launcher.host.shadowRoot.querySelector('[role="alert"]'), null)
  launcher.dispose()
})

test('a video-summary failure uses the video failure message', async () => {
  const unregister = registerVideoSummaryLauncherIntent({
    pageIdentity: identity('failing-video'),
    isCurrent: () => true,
  })
  const { launcher } = createFixture({
    sendMessage: () => Promise.resolve({ ok: false }),
  })
  launcher.button.click()
  await flush()
  assert.match(failureText(launcher), /video summary panel/i)
  launcher.dispose()
  unregister()
})

test('dispose removes the launcher and its click handler', () => {
  const { launcher, sent } = createFixture()
  const button = launcher.button
  launcher.dispose()
  assert.equal(launcher.host.isConnected, false)
  button.click()
  assert.deepEqual(sent, [])
  assert.equal(getVideoSummaryLauncherIntent(), null)
})

test('ensure replaces an earlier launcher instead of mounting a second one', () => {
  const sent = []
  const options = {
    isTrusted: () => true,
    sendMessage: (message) => {
      sent.push(message)
      return Promise.resolve({ ok: true })
    },
  }
  const first = ensureVideoSummaryEdgeLauncher(options)
  const second = ensureVideoSummaryEdgeLauncher(options)
  assert.equal(first.host.isConnected, false)
  assert.equal(second.host.isConnected, true)
  assert.equal(document.querySelectorAll('#chatgptbox-video-summary-edge-launcher').length, 1)
  second.dispose()
})
