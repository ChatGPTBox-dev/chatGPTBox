import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildRequest,
  decodeEnvelopes,
  isDefinitiveProviderRejection,
  parseAnswer,
} from '../../../../src/services/clients/gemini-web/protocol.mjs'

const metadata = ['c_test', 'r_test', '', null, null, null, null, null, null, 'ctx']

function part(answer, { completion = 2, rc = 'rc_test', meta = metadata } = {}) {
  const candidate = [rc, [answer]]
  if (completion !== null) candidate[8] = [completion]
  return ['wrb.fr', null, JSON.stringify([null, meta, null, null, [candidate]])]
}

function providerStatus(code) {
  return ['wrb.fr', null, null, null, null, [13, null, [[null, [code]]]]]
}

function wire(...groups) {
  return (
    ")]}'\n\n" +
    groups
      .map((group) => {
        const payload = JSON.stringify(group)
        return `${payload.length + 2}\n${payload}\n`
      })
      .join('')
  )
}

test('decodes Google frames whose length includes both surrounding line feeds', () => {
  const frame = [part('complete')]
  assert.deepEqual(decodeEnvelopes(wire(frame)), frame)
})

test('rejects frames whose declared length excludes the trailing line feed', () => {
  const payload = JSON.stringify([part('complete')])
  for (const suffix of ['', '\n']) {
    assert.throws(
      () => decodeEnvelopes(`${payload.length + 1}\n${payload}${suffix}`),
      /Invalid response frame length/,
    )
  }
})

test('frame lengths use JavaScript UTF-16 units', () => {
  const text = '台灣 😀 𠮷'
  assert.equal(parseAnswer(wire([part(text)])).answer, text)
})

test('decodes an independently specified Unicode frame length', () => {
  // The frame is 20 UTF-16 units including both line feeds, not 26 UTF-8 bytes.
  const response = `)]}'\n\n20\n[["note","台灣 😀"]]\n`
  assert.deepEqual(decodeEnvelopes(response), [['note', '台灣 😀']])
})

test('keeps the latest full answer snapshot across frames', () => {
  const response = wire(
    [part('A', { completion: 1 })],
    [part('AB', { completion: 1 })],
    [part('ABC')],
  )
  assert.equal(parseAnswer(response).answer, 'ABC')
})

test('rejects newer answer text that is not independently confirmed complete', () => {
  const response = wire([part('A')], [part('AB', { completion: null })])
  assert.throws(() => parseAnswer(response), /confirm.*finished generating/)
})

test('processes every RPC record in one frame', () => {
  assert.equal(
    parseAnswer(wire([part('partial', { completion: 1 }), part('final')])).answer,
    'final',
  )
})

test('does not treat ID-looking answer text as protocol metadata', () => {
  assert.equal(parseAnswer(wire([part('c_ is plain text')])).answer, 'c_ is plain text')
})

test('retains continuation metadata with the selected candidate', () => {
  const result = parseAnswer(wire([part('ok')]))
  assert.equal(result.conversationObj.c, 'c_test')
  assert.equal(result.conversationObj.r, 'r_test')
  assert.equal(result.conversationObj.rc, 'rc_test')
  assert.deepEqual(result.conversationObj.metadata.slice(0, 3), ['c_test', 'r_test', 'rc_test'])
})

test('accepts a completed unframed envelope', () => {
  assert.equal(parseAnswer(JSON.stringify([part('legacy')])).answer, 'legacy')
})

test('rejects an unframed answer without a completion marker', () => {
  assert.throws(
    () => parseAnswer(JSON.stringify([part('partial', { completion: null })])),
    /confirm.*finished generating/,
  )
})

test('rejects a framed answer without a completion marker', () => {
  assert.throws(
    () => parseAnswer(wire([part('partial', { completion: null })])),
    /confirm.*finished generating/,
  )
})

test('accepts a status-only final record for the same candidate', () => {
  const final = part('unused')
  const payload = JSON.parse(final[2])
  payload[4][0][1] = null
  final[2] = JSON.stringify(payload)

  assert.equal(
    parseAnswer(wire([part('final text', { completion: 1 }), final])).answer,
    'final text',
  )
})

test('retains pinned conversation identifiers when later frames omit them', () => {
  const result = parseAnswer(
    wire([part('partial', { completion: 1 })], [part('final', { meta: [null, null] })]),
  )
  assert.equal(result.answer, 'final')
  assert.equal(result.conversationObj.c, 'c_test')
  assert.equal(result.conversationObj.r, 'r_test')
})

test('rejects candidate replacement before mixing continuation state', () => {
  const first = part('first', { completion: 1 })
  const second = part('second', { rc: 'rc_other' })
  assert.throws(() => parseAnswer(wire([first, second])), /Candidate changed/)
})

for (const [name, changedMetadata] of [
  ['conversation id', ['c_other', 'r_test']],
  ['response id', ['c_test', 'r_other']],
]) {
  test(`rejects a changed ${name} for the same candidate`, () => {
    const first = part('partial', { completion: 1 })
    const second = part('final', { meta: changedMetadata })
    assert.throws(() => parseAnswer(wire([first, second])), /Conversation identifiers changed/)
  })
}

for (const malformedContent of ['BAD', { 0: 'BAD' }]) {
  test('rejects malformed text candidate containers', () => {
    const record = part('unused')
    const payload = JSON.parse(record[2])
    payload[4][0][1] = malformedContent
    record[2] = JSON.stringify(payload)

    assert.throws(() => parseAnswer(wire([record])), /Invalid text candidate/)
  })
}

test('rejects malformed conversation metadata containers', () => {
  const record = part('unused')
  const payload = JSON.parse(record[2])
  payload[1] = 'BAD'
  record[2] = JSON.stringify(payload)

  assert.throws(() => parseAnswer(wire([record])), /Invalid response payload/)
})

test('rejects malformed candidate containers and entries', () => {
  for (const malformedCandidates of ['BAD', ['BAD']]) {
    const record = part('unused')
    const payload = JSON.parse(record[2])
    payload[4] = malformedCandidates
    record[2] = JSON.stringify(payload)

    assert.throws(() => parseAnswer(wire([record])), /Invalid/)
  }
})

test('rejects malformed completion containers', () => {
  const record = part('unused')
  const payload = JSON.parse(record[2])
  payload[4][0][8] = 'BAD'
  record[2] = JSON.stringify(payload)

  assert.throws(() => parseAnswer(wire([record])), /Invalid response payload/)
})

for (const [name, response] of [
  ['empty response', ''],
  ['HTML response', '<html>Sign in</html>'],
  ['truncated frame', '20\n[]'],
  ['empty answer', wire([part('')])],
  ['incomplete answer', wire([part('partial', { completion: 1 })])],
  ['missing identifiers', wire([part('ok', { meta: [] })])],
]) {
  test(`rejects ${name}`, () => {
    assert.throws(() => parseAnswer(response), { code: 'GEMINI_WEB_PROTOCOL_ERROR' })
  })
}

test('rejects invalid JSON inside a correctly framed response', () => {
  assert.throws(() => parseAnswer('4\n??\n'), /Invalid response format/)
})

test('ignores provider-shaped status fields on unrelated envelopes', () => {
  const unrelated = ['other.rpc', null, null, null, null, [13, null, [[null, [1037]]]]]
  const result = parseAnswer(wire([part('complete'), unrelated]))

  assert.equal(result.answer, 'complete')
  assert.deepEqual(result.diagnostics.providerStatusCodes, [])
})

test('ignores unrelated named RPC status and error envelopes', () => {
  const status = ['wrb.fr', 'otAQ7b', null, null, null, [13, null, [[null, [1037]]]]]
  const error = ['er', 'otAQ7b', null, null, null, [13, null, [[null, [1037]]]]]
  const result = parseAnswer(wire([part('complete'), status, error]))

  assert.equal(result.answer, 'complete')
  assert.deepEqual(result.diagnostics.providerStatusCodes, [])
})

test('rejects a later populated candidate without an identifier', () => {
  const later = part('new text')
  const payload = JSON.parse(later[2])
  payload[4][0][0] = null
  later[2] = JSON.stringify(payload)

  assert.throws(() => parseAnswer(wire([part('complete'), later])), /Invalid candidate identifier/)
})

test('accepts a completed answer with a trailing non-content provider status', () => {
  const result = parseAnswer(wire([part('complete'), providerStatus(1096)]))
  assert.equal(result.answer, 'complete')
  assert.deepEqual(result.diagnostics.providerStatusCodes, [1096])
})

test('keeps fatal content-bearing provider errors fail-closed with remote-state evidence', () => {
  let rejected
  try {
    parseAnswer(wire([part('complete'), providerStatus(1037)]))
  } catch (error) {
    rejected = error
  }

  assert.match(rejected?.message || '', /usage limit reached for the selected model/)
  assert.equal(rejected?.geminiWebProviderRejection, true)
  assert.equal(rejected?.geminiWebAnswerObserved, true)
  assert.equal(rejected?.geminiWebContinuationObserved, true)
  assert.equal(rejected?.geminiWebRemoteStateObserved, true)
})

for (const order of ['before', 'after']) {
  test(`provider error ${order} completed content preserves remote-state evidence`, () => {
    const failure = ['er', null, null, null, null, [13, null, [[null, [1037]]]]]
    const records = order === 'before' ? [failure, part('complete')] : [part('complete'), failure]
    assert.throws(
      () => parseAnswer(wire(records)),
      (error) =>
        error.geminiWebProviderCode === 1037 &&
        error.geminiWebProviderRejection === true &&
        error.geminiWebRemoteStateObserved === true,
    )
  })
}

test('reports the last fatal status without discarding terminal continuation evidence', () => {
  for (const codes of [
    [1037, 1096],
    [1096, 1037],
  ]) {
    assert.throws(
      () => parseAnswer(wire(codes.map(providerStatus))),
      (error) =>
        error.geminiWebProviderCode === 1037 && error.geminiWebConversationUncertain === true,
    )
  }
})

test('keeps structural errors when only a non-fatal provider status is present', () => {
  assert.throws(
    () => parseAnswer(wire([part('partial', { completion: 1 }), providerStatus(1096)])),
    /interrupted before completion/,
  )
})

for (const emptyContent of [[], [null]]) {
  test('later empty-content candidate still updates the completion state', () => {
    const partial = part('unused', { completion: 1 })
    const payload = JSON.parse(partial[2])
    payload[4][0][1] = emptyContent
    partial[2] = JSON.stringify(payload)
    assert.throws(
      () => parseAnswer(wire([part('complete'), partial])),
      /interrupted before completion/,
    )
  })
}

test('maps provider status when no usable answer was returned', () => {
  assert.throws(
    () => parseAnswer(wire([providerStatus(1037)])),
    /usage limit reached for the selected model/,
  )
  assert.throws(
    () => parseAnswer(wire([providerStatus(1096)])),
    /conversation can no longer be continued/,
  )
})

test('extracts safe served-model diagnostics without changing the answer', () => {
  const record = part('complete')
  const payload = JSON.parse(record[2])
  payload[39] = 'served-model-id'
  payload[42] = '3.6 Flash'
  payload[58] = 1
  payload[59] = 2
  record[2] = JSON.stringify(payload)

  const result = parseAnswer(wire([record]))
  assert.equal(result.answer, 'complete')
  assert.deepEqual(result.diagnostics, {
    providerStatusCodes: [],
    servedModelId: 'served-model-id',
    servedModelLabel: '3.6 Flash',
    servedModelNumber: 1,
    servedModelVariant: 2,
  })
})

test('builds temporary and extended-thinking request fields without mutating state', () => {
  const conversation = {
    c: 'c_old',
    r: 'r_old',
    rc: 'rc_old',
    metadata: ['c_old', 'r_old', 'rc_old', ['opaque']],
  }
  const before = structuredClone(conversation)
  const outer = JSON.parse(
    buildRequest('Q', conversation, 'zh-TW', 'request-id', {
      temporary: true,
      modelNumber: 3,
      extendedThinking: true,
    }),
  )
  const inner = JSON.parse(outer[1])
  assert.equal(inner.length, 81)
  assert.equal(inner[0][0], 'Q')
  assert.deepEqual(inner[1], ['zh-TW'])
  assert.deepEqual(inner[2], conversation.metadata)
  assert.deepEqual(inner[17], [[0]])
  assert.equal(inner[45], 1)
  assert.equal(inner[59], 'request-id')
  assert.equal(inner[79], 3)
  assert.equal(inner[80], 2)
  assert.deepEqual(conversation, before)
})

test('builds follow-up turn index from validated conversation state', () => {
  const outer = JSON.parse(
    buildRequest('Q2', {}, 'zh-TW', 'request-id', {
      modelNumber: 1,
      turnIndex: 3,
    }),
  )
  const inner = JSON.parse(outer[1])
  assert.deepEqual(inner[17], [[3]])
})

test('leaves model routing fields unset when account-default routing is requested', () => {
  const outer = JSON.parse(buildRequest('Q', {}, 'zh-TW', 'request-id'))
  const inner = JSON.parse(outer[1])
  assert.equal(inner[79], null)
  assert.equal(inner[80], null)
})

test('builds standalone Thinking request fields with no extended-thinking flag', () => {
  const outer = JSON.parse(
    buildRequest('Q', {}, 'zh-TW', 'request-id', {
      modelNumber: 5,
      thinkingMode: null,
    }),
  )
  const inner = JSON.parse(outer[1])
  assert.equal(inner[79], 5)
  assert.equal(inner[80], null)
})

test('a duplicate completed snapshot without a status retains confirmation of identical text', () => {
  const response = wire([part('complete')], [part('complete', { completion: null })])
  assert.equal(parseAnswer(response).answer, 'complete')
})

test('a later explicit incomplete status overrides prior completion of identical text', () => {
  const response = wire([part('complete')], [part('complete', { completion: 1 })])
  assert.throws(() => parseAnswer(response), /interrupted before completion/)
})

test('blank snapshots cannot erase prior evidence of remote generation', () => {
  const response = wire(
    [part('partial', { completion: 1, rc: '', meta: null })],
    [part(' ', { completion: 1, rc: '', meta: null })],
    [providerStatus(1037)],
  )
  assert.throws(
    () => parseAnswer(response),
    (error) =>
      error.geminiWebProviderRejection === true && error.geminiWebRemoteStateObserved === true,
  )
})

test('metadata response ID is evidence even without text', () => {
  const payload = ['wrb.fr', null, JSON.stringify([null, [null, null, 'rc_new']])]
  assert.throws(
    () => parseAnswer(wire([payload], [providerStatus(1037)])),
    (error) =>
      error.geminiWebProviderRejection === true && error.geminiWebRemoteStateObserved === true,
  )
})

test('metadata evidence survives a later blank response ID', () => {
  const observed = ['wrb.fr', null, JSON.stringify([null, [null, null, 'rc_new']])]
  const blank = ['wrb.fr', null, JSON.stringify([null, [null, null, '']])]
  assert.throws(
    () => parseAnswer(wire([observed, blank, providerStatus(1037)])),
    (error) => error.geminiWebRemoteStateObserved === true,
  )
})

test('uncertain provider errors cannot safely release a submitted turn', () => {
  for (const record of [
    ['er', null],
    providerStatus(1013),
    providerStatus(1096),
    providerStatus(987654),
  ]) {
    assert.throws(
      () => parseAnswer(wire([record])),
      (error) => error.geminiWebConversationUncertain === true,
    )
  }
})

test('earlier uncertain provider errors remain uncertain after a known rejection', () => {
  const rejection = ['er', ...providerStatus(1037).slice(1)]
  for (const records of [
    [['er', null], rejection],
    [providerStatus(987654), rejection],
    [providerStatus(987654), providerStatus(1037)],
    [providerStatus(1013), rejection],
    [['er', ...providerStatus(1013).slice(1)], rejection],
  ]) {
    assert.throws(
      () => parseAnswer(wire(records)),
      (error) =>
        error.geminiWebProviderCode === 1037 &&
        error.geminiWebConversationUncertain === true &&
        !isDefinitiveProviderRejection(error),
    )
  }
  assert.throws(() => parseAnswer(wire([rejection])), isDefinitiveProviderRejection)
})

test('an empty candidate ID does not pin identity or establish completion', () => {
  const response = wire([part('partial', { rc: '', completion: 2 }), part('complete')])
  assert.equal(parseAnswer(response).answer, 'complete')
  assert.throws(
    () =>
      parseAnswer(
        wire([part('same', { rc: '', completion: 2 }), part('same', { completion: null })]),
      ),
    /Could not confirm/,
  )
})

test('completion-only records cannot confirm unidentified text', () => {
  const final = part('unused')
  const payload = JSON.parse(final[2])
  payload[4][0][1] = null
  final[2] = JSON.stringify(payload)
  const unidentified = part('unidentified text', { rc: '', completion: 1 })
  for (const prefix of [[], [part('identified text', { completion: 1 })]]) {
    assert.throws(() => parseAnswer(wire([...prefix, unidentified, final])), /No text answer/)
    assert.throws(
      () => parseAnswer(wire([...prefix, unidentified, final, providerStatus(1037)])),
      (error) => error.geminiWebProviderCode === 1037 && error.geminiWebAnswerObserved === true,
    )
  }
})

test('malformed generation status cannot authorize safe reuse or a completed continuation', () => {
  for (const code of ['1096', {}, 1037.5, Number.MAX_SAFE_INTEGER + 1]) {
    for (const records of [
      [providerStatus(code), providerStatus(1037)],
      [part('complete'), providerStatus(code)],
    ]) {
      assert.throws(
        () => parseAnswer(wire(records)),
        (error) =>
          error.geminiWebConversationUncertain === true && !isDefinitiveProviderRejection(error),
      )
    }
  }
  assert.equal(parseAnswer(wire([part('complete'), providerStatus(null)])).answer, 'complete')
})

test('request turn index and its increment must be safe integers', () => {
  for (const turnIndex of [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(
      () => buildRequest('Q', {}, 'en', 'uuid', { turnIndex }),
      /Invalid conversation state/,
    )
  }
  const request = JSON.parse(JSON.parse(buildRequest('Q', {}, 'en', 'uuid', { turnIndex: 1 }))[1])
  assert.deepEqual(request[17], [[1]])
})

test('populated malformed status containers cannot be treated as absent', () => {
  for (const container of [
    1096,
    [],
    [13, null],
    [13, null, null],
    [13, null, []],
    [13, null, [null]],
    [13, null, [[null]]],
    [13, null, [[null, []]]],
    [13, null, 1096],
    [13, null, [1096]],
    [13, null, [[null, 1096]]],
    [13, null, [[null, { 0: 1096 }]]],
  ]) {
    const malformed = ['wrb.fr', null, null, null, null, container]
    for (const records of [
      [malformed, providerStatus(1037)],
      [part('complete'), malformed],
    ]) {
      assert.throws(
        () => parseAnswer(wire(records)),
        (error) =>
          error.geminiWebConversationUncertain === true && !isDefinitiveProviderRejection(error),
      )
    }
  }
  const absent = ['wrb.fr', null, null, null, null, [13, null, [[null, null]]]]
  assert.throws(
    () => parseAnswer(wire([absent, providerStatus(1037)])),
    isDefinitiveProviderRejection,
  )
  const unrelated = ['wrb.fr', 'other-rpc', null, null, null, [13, null, [[null, 1096]]]]
  assert.equal(parseAnswer(wire([part('complete'), unrelated])).answer, 'complete')
})

test('later generation frames cannot overwrite conflicting served-model diagnostics', () => {
  for (const [index, first, second] of [
    [39, 'flash-route', 'pro-route'],
    [42, 'Flash', 'Pro'],
    [58, 1, 3],
    [59, 1, 2],
  ]) {
    const answer = part('complete')
    const answerPayload = JSON.parse(answer[2])
    answerPayload[index] = first
    answer[2] = JSON.stringify(answerPayload)
    const diagnostic = []
    diagnostic[index] = second
    const later = ['wrb.fr', null, JSON.stringify(diagnostic)]
    assert.throws(
      () => parseAnswer(wire([answer, later])),
      (error) =>
        error.geminiWebConversationUncertain === true && !isDefinitiveProviderRejection(error),
    )
    diagnostic[index] = first
    later[2] = JSON.stringify(diagnostic)
    assert.equal(parseAnswer(wire([answer, later])).answer, 'complete')
    assert.equal(
      parseAnswer(wire([answer, ['wrb.fr', null, JSON.stringify([])]])).answer,
      'complete',
    )
    diagnostic[index] = second
    assert.equal(
      parseAnswer(wire([answer, ['wrb.fr', 'other-rpc', JSON.stringify(diagnostic)]])).answer,
      'complete',
    )
  }
})

test('populated candidate metadata is evidence even when its type is unexpected', () => {
  for (const value of [42, false, {}, []]) {
    const payload = ['wrb.fr', null, JSON.stringify([null, [null, null, value]])]
    assert.throws(
      () => parseAnswer(wire([payload, providerStatus(1037)])),
      (error) =>
        error.geminiWebRemoteStateObserved === true && !isDefinitiveProviderRejection(error),
    )
  }
  for (const value of [null, '']) {
    const payload = ['wrb.fr', null, JSON.stringify([null, [null, null, value]])]
    assert.throws(
      () => parseAnswer(wire([payload, providerStatus(1037)])),
      isDefinitiveProviderRejection,
    )
  }
})

test('terminal error envelopes preserve completed answers but prevent unsafe reuse', () => {
  const terminal = ['er', ...providerStatus(1096).slice(1)]
  const result = parseAnswer(wire([part('complete'), terminal]))
  assert.equal(result.answer, 'complete')
  assert.deepEqual(result.diagnostics.providerStatusCodes, [1096])
  assert.throws(
    () => parseAnswer(wire([terminal])),
    (error) =>
      error.geminiWebConversationUncertain === true && !isDefinitiveProviderRejection(error),
  )
  assert.throws(
    () => parseAnswer(wire([part('complete'), terminal, providerStatus(1037)])),
    (error) =>
      error.geminiWebConversationUncertain === true && error.geminiWebProviderCode === 1037,
  )
})

test('a populated explicit rejection cannot establish that the submitted turn was not committed', () => {
  const rejection = ['er', ...providerStatus(1037).slice(1)]
  for (const payload of [JSON.stringify([null, ['c_test', 'r_test']]), 'unexpected payload', 42]) {
    const populated = [...rejection]
    populated[2] = payload
    assert.throws(
      () => parseAnswer(wire([populated])),
      (error) =>
        error.geminiWebProviderCode === 1037 &&
        error.geminiWebConversationUncertain === true &&
        !isDefinitiveProviderRejection(error),
    )
    assert.throws(
      () => parseAnswer(wire([populated, rejection])),
      (error) => !isDefinitiveProviderRejection(error),
    )
  }
  assert.throws(() => parseAnswer(wire([rejection])), isDefinitiveProviderRejection)
})
