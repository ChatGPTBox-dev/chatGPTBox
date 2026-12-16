import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { JSDOM } from 'jsdom'
import {
  findMainPlayerElement,
  findSeekVideoElement,
} from '../../../../src/content-script/site-adapters/video-player-element.mjs'

let dom
const originals = new Map()
const names = ['window', 'document', 'Node', 'Event', 'HTMLElement']

before(() => {
  dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://www.bilibili.com/' })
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

test('Bilibili uses only the player-scoped native video for readiness and seeking', () => {
  document.body.innerHTML = `
    <video class="ad-preview"></video>
    <div class="bpx-player-video-wrap"><video></video></div>
  `
  const playerVideo = document.querySelector('.bpx-player-video-wrap video')
  assert.equal(findMainPlayerElement('bilibili'), playerVideo)
  assert.equal(findSeekVideoElement('bilibili'), playerVideo)
})

test('Bilibili bwp-video is a readiness signal while seeking still needs a native video', () => {
  document.body.innerHTML = `
    <div class="bpx-player-video-wrap"><bwp-video></bwp-video></div>
  `
  const customPlayer = document.querySelector('bwp-video')
  assert.equal(findMainPlayerElement('bilibili'), customPlayer)
  assert.equal(findSeekVideoElement('bilibili'), null)
})

test('a generic page video never makes Bilibili or YouTube ready', () => {
  document.body.innerHTML = '<video src="https://example.com/ad.mp4"></video>'
  assert.equal(findMainPlayerElement('bilibili'), null)
  assert.equal(findMainPlayerElement('youtube'), null)
})

test('YouTube matches only the main video inside the player', () => {
  document.body.innerHTML = `
    <video class="html5-main-video"></video>
    <div id="movie_player">
      <video class="html5-main-video"></video>
    </div>
    <ytd-player><video></video></ytd-player>
  `
  const mainVideo = document.querySelector('#movie_player video')
  assert.equal(findMainPlayerElement('youtube'), mainVideo)
  assert.equal(findSeekVideoElement('youtube'), mainVideo)
})
