import assert from 'node:assert/strict'
import test from 'node:test'

import { handleIndependentPanelMessage } from '../../../src/pages/IndependentPanel/runtime-message.mjs'

test('leaves YouTube page-data requests unanswered so the background can respond', () => {
  const result = handleIndependentPanelMessage({
    type: 'YOUTUBE_PAGE_CAPTURE_CAPTION',
    data: { expectedVideoId: 'SYNTHVID001', mode: 'panelOnly' },
  })

  assert.equal(result, undefined)
})
