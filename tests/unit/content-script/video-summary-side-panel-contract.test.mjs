import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  CONSUME_SIDE_PANEL_VIDEO_SUMMARY_REQUEST_TYPE,
  OPEN_SIDE_PANEL_VIDEO_SUMMARY_TYPE,
  SIDE_PANEL_VIDEO_SUMMARY_REQUEST_TYPE,
  VIDEO_SUMMARY_PANEL_PORT_NAME,
  VIDEO_SUMMARY_SIDE_PANEL_PATH,
  createVideoSummaryPanelView,
  isTrustedVideoSummaryPanelSender,
  parseVideoSummaryPanelMessage,
} from '../../../src/video-summary/side-panel-contract.mjs'

const runtime = { id: 'ext-id', getURL: (path) => `chrome-extension://ext-id/${path}` }

test('contract exports the exact shared constants', () => {
  assert.equal(VIDEO_SUMMARY_SIDE_PANEL_PATH, 'SidePanel.html')
  assert.equal(OPEN_SIDE_PANEL_VIDEO_SUMMARY_TYPE, 'OPEN_SIDE_PANEL_VIDEO_SUMMARY')
  assert.equal(SIDE_PANEL_VIDEO_SUMMARY_REQUEST_TYPE, 'SIDE_PANEL_VIDEO_SUMMARY_REQUEST')
  assert.equal(
    CONSUME_SIDE_PANEL_VIDEO_SUMMARY_REQUEST_TYPE,
    'CONSUME_SIDE_PANEL_VIDEO_SUMMARY_REQUEST',
  )
  assert.equal(VIDEO_SUMMARY_PANEL_PORT_NAME, 'video-summary-panel')
})

test('parses SUBSCRIBE and well-formed ACTION messages', () => {
  assert.deepEqual(parseVideoSummaryPanelMessage({ type: 'SUBSCRIBE' }), { type: 'SUBSCRIBE' })
  assert.deepEqual(
    parseVideoSummaryPanelMessage({
      type: 'ACTION',
      generation: 3,
      action: 'choose-source',
      value: 'asr',
    }),
    { type: 'ACTION', generation: 3, action: 'choose-source', value: 'asr' },
  )
  assert.deepEqual(
    parseVideoSummaryPanelMessage({ type: 'ACTION', generation: 0, action: 'seek', value: 1500 }),
    { type: 'ACTION', generation: 0, action: 'seek', value: 1500 },
  )
  assert.deepEqual(
    parseVideoSummaryPanelMessage({ type: 'ACTION', generation: 1, action: 'archive' }),
    { type: 'ACTION', generation: 1, action: 'archive', value: null },
  )
})

test('rejects malformed, unknown, or wrongly-typed panel messages', () => {
  const invalid = [
    null,
    'SUBSCRIBE',
    { type: 'OTHER' },
    { type: 'ACTION' },
    { type: 'ACTION', generation: '1', action: 'archive' },
    { type: 'ACTION', generation: -1, action: 'archive' },
    { type: 'ACTION', generation: 1.5, action: 'archive' },
    { type: 'ACTION', generation: 1, action: 'delete-everything' },
    { type: 'ACTION', generation: 1, action: 'select-subtitle-track' },
    { type: 'ACTION', generation: 1, action: 'select-subtitle-track', value: 7 },
    { type: 'ACTION', generation: 1, action: 'choose-source', value: 'media' },
    { type: 'ACTION', generation: 1, action: 'seek', value: '1000' },
    { type: 'ACTION', generation: 1, action: 'seek', value: -1 },
    { type: 'ACTION', generation: 1, action: 'seek', value: Infinity },
    { type: 'ACTION', generation: 1, action: 'seek', value: NaN },
    { type: 'ACTION', generation: 1, action: 'archive', value: 'x' },
    { type: 'ACTION', generation: 1, action: 'confirm-asr', value: true },
  ]
  for (const message of invalid) {
    assert.equal(parseVideoSummaryPanelMessage(message), null, JSON.stringify(message))
  }
})

test('view state carries display props plus selected-track cues only, never source or media data', () => {
  const view = createVideoSummaryPanelView({
    platform: 'youtube',
    videoTitle: 'Title',
    sourceChoice: 'native-subtitle',
    subtitleTracks: [
      {
        id: 't1',
        language: 'en',
        label: 'English',
        sourceKind: 'author',
        baseUrl: 'https://secret.example/subtitle?signature=abc',
        cues: [
          { startMs: 0, endMs: 1, text: 'selected cue', url: 'https://secret.example/cue' },
          { startMs: 'bad', endMs: 2, text: 'dropped' },
        ],
      },
      {
        id: 't2',
        language: 'es',
        label: 'Spanish',
        sourceKind: 'automatic',
        cues: [{ startMs: 0, endMs: 1, text: 'unselected cue' }],
      },
    ],
    selectedSubtitleTrackId: 't1',
    subtitleDiscoveryStatus: 'available',
    asrConfirmationVisible: false,
    sourceActionsDisabled: false,
    canCancel: false,
    canRetrySummary: false,
    taskState: { phase: 'idle', result: null },
    loading: false,
  })
  assert.deepEqual(view.subtitleTracks[0], {
    id: 't1',
    language: 'en',
    label: 'English',
    sourceKind: 'author',
    cues: [{ startMs: 0, endMs: 1, text: 'selected cue' }],
  })
  assert.equal('cues' in view.subtitleTracks[1], false, 'unselected tracks carry no cues')
  assert.equal(JSON.stringify(view).includes('unselected cue'), false)
  assert.equal(JSON.stringify(view).includes('secret.example'), false)
  assert.equal('sourceSnapshot' in view, false)
  assert.equal('mediaCandidates' in view, false)
  assert.equal(view.loading, false)
  assert.doesNotThrow(() => structuredClone(view))
})

test('panel sender must be the exact same-extension SidePanel URL without a tab', () => {
  const trusted = { id: 'ext-id', url: 'chrome-extension://ext-id/SidePanel.html' }
  assert.equal(isTrustedVideoSummaryPanelSender(trusted, runtime), true)
  assert.equal(isTrustedVideoSummaryPanelSender({ ...trusted, id: 'other' }, runtime), false)
  assert.equal(
    isTrustedVideoSummaryPanelSender(
      { ...trusted, url: 'chrome-extension://ext-id/Other.html' },
      runtime,
    ),
    false,
  )
  assert.equal(
    isTrustedVideoSummaryPanelSender(
      { ...trusted, url: 'chrome-extension://ext-id/SidePanel.html?x=1' },
      runtime,
    ),
    false,
  )
  assert.equal(isTrustedVideoSummaryPanelSender({ ...trusted, tab: { id: 1 } }, runtime), false)
  assert.equal(isTrustedVideoSummaryPanelSender({ url: trusted.url }, runtime), false)
  assert.equal(isTrustedVideoSummaryPanelSender(null, runtime), false)
  assert.equal(isTrustedVideoSummaryPanelSender(trusted, null), false)
})
