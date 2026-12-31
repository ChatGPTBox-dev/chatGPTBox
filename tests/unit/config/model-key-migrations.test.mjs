import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  canonicalizeApiMode,
  canonicalizeApiModeArray,
  canonicalizeModelKey,
  canonicalizeModelKeyArray,
  canonicalizeSessionModelFields,
  getCanonicalModelKeyGroupName,
} from '../../../src/config/model-key-migrations.mjs'

test('canonicalizeModelKey maps every retired Bing web key', () => {
  const retiredKeys = [
    'bingFree4',
    'bingFree4-balanced',
    'bingFree4-creative',
    'bingFree4-precise',
    'bingFree4-fast',
    'bingFreeSydney',
    'bingFreeSydney-balanced',
    'bingFreeSydney-creative',
    'bingFreeSydney-precise',
    'bingFreeSydney-fast',
    'bingFreeSydney-my-proxy',
    'bingFree4-any-custom-name',
    'bingWebModelKeys',
    'bingWebModelKeys-local-model',
  ]

  for (const modelKey of retiredKeys) {
    assert.equal(canonicalizeModelKey(modelKey), 'chatgptFree35', modelKey)
    assert.equal(getCanonicalModelKeyGroupName(modelKey, 'bingWebModelKeys'), 'chatgptWebModelKeys')
  }
})

test('canonicalizeModelKeyArray collapses retired Bing keys and dedupes', () => {
  assert.deepEqual(
    canonicalizeModelKeyArray(['bingFree4', 'bingFreeSydney-fast', 'chatgptFree35']),
    ['chatgptFree35'],
  )
})

test('canonicalizeApiMode drops a retired tone carried in customName', () => {
  const migrated = canonicalizeApiMode({
    groupName: 'bingWebModelKeys',
    itemName: 'bingFree4',
    isCustom: true,
    customName: 'fast',
  })

  assert.deepEqual(migrated, {
    groupName: 'chatgptWebModelKeys',
    itemName: 'chatgptFree35',
    isCustom: false,
    customName: '',
    customUrl: '',
    apiKey: '',
    providerId: '',
    active: true,
  })
})

test('canonicalizeApiMode drops a retired tone carried in a suffixed itemName', () => {
  const migrated = canonicalizeApiMode({
    groupName: 'bingWebModelKeys',
    itemName: 'bingFreeSydney-creative',
    isCustom: true,
    customName: 'fast',
  })

  assert.equal(migrated.itemName, 'chatgptFree35')
  assert.equal(migrated.groupName, 'chatgptWebModelKeys')
  assert.equal(migrated.customName, '')
  assert.equal(migrated.isCustom, false)
})

test('canonicalizeApiMode keeps custom names for keys that merely look retired', () => {
  const lookalike = canonicalizeApiMode({
    groupName: 'chatgptApiModelKeys',
    itemName: 'bingFree4o',
    isCustom: true,
    customName: 'mine',
  })
  assert.equal(lookalike.customName, 'mine')
  assert.equal(lookalike.isCustom, true)

  const unrelated = canonicalizeApiMode({
    groupName: 'chatgptApiModelKeys',
    itemName: 'chatgptApi4oMini',
    isCustom: true,
    customName: 'mine',
  })
  assert.equal(unrelated.customName, 'mine')
  assert.equal(unrelated.isCustom, true)
})

test('canonicalizeApiMode rewrites a custom row parked under a retired group', () => {
  const apiKey = crypto.randomUUID()
  const migrated = canonicalizeApiMode({
    groupName: 'bingWebModelKeys',
    itemName: 'custom',
    isCustom: true,
    customName: 'my-variant',
    customUrl: 'https://proxy.example/v1/chat/completions',
    apiKey,
    providerId: 'proxy',
    legacyProviderIds: ['unused'],
    active: false,
  })

  assert.deepEqual(migrated, {
    groupName: 'chatgptWebModelKeys',
    itemName: 'chatgptFree35',
    isCustom: false,
    customName: '',
    customUrl: '',
    apiKey: '',
    providerId: '',
    active: false,
  })
})

test('canonicalizeApiMode leaves non-object and unchanged input alone', () => {
  assert.equal(canonicalizeApiMode(null), null)
  assert.equal(canonicalizeApiMode(undefined), undefined)

  const untouched = { groupName: 'chatgptApiModelKeys', itemName: 'chatgptApi4oMini' }
  assert.equal(canonicalizeApiMode(untouched), untouched)
})

test('canonicalizeSessionModelFields renames legacy third party continuation fields', () => {
  const migrated = canonicalizeSessionModelFields({
    modelName: 'waylaidwandererApi',
    bingWeb_encryptedConversationSignature: 'sig-1',
    bingWeb_conversationId: 'conv-1',
    bingWeb_clientId: 'client-1',
    bingWeb_invocationId: 'inv-1',
    conversationId: 'conv-1',
    parentMessageId: null,
  })

  assert.equal(migrated.thirdPartySignature, 'sig-1')
  assert.equal(migrated.thirdPartyConversationId, 'conv-1')
  assert.equal(migrated.thirdPartyClientId, 'client-1')
  assert.equal(migrated.thirdPartyInvocationId, 'inv-1')
  assert.equal('bingWeb_encryptedConversationSignature' in migrated, false)
  assert.equal('bingWeb_conversationId' in migrated, false)
  assert.equal('bingWeb_clientId' in migrated, false)
  assert.equal('bingWeb_invocationId' in migrated, false)
})

test('canonicalizeSessionModelFields keeps the current field when both are present', () => {
  const migrated = canonicalizeSessionModelFields({
    modelName: 'waylaidwandererApi',
    bingWeb_encryptedConversationSignature: 'legacy-sig',
    thirdPartySignature: 'current-sig',
  })

  assert.equal(migrated.thirdPartySignature, 'current-sig')
  assert.equal('bingWeb_encryptedConversationSignature' in migrated, false)
})

test('canonicalizeSessionModelFields leaves an untouched session identical', () => {
  const session = { modelName: 'chatgptFree35', conversationId: null }
  assert.equal(canonicalizeSessionModelFields(session), session)
})

test('canonicalizeApiModeArray merges rows that canonicalize to the same mode', () => {
  const migrated = canonicalizeApiModeArray([
    {
      groupName: 'bingWebModelKeys',
      itemName: 'bingFree4',
      isCustom: true,
      customName: 'fast',
      active: true,
    },
    {
      groupName: 'bingWebModelKeys',
      itemName: 'bingFreeSydney',
      isCustom: true,
      customName: 'creative',
      active: false,
    },
  ])

  assert.equal(migrated.length, 1)
  assert.equal(migrated[0].groupName, 'chatgptWebModelKeys')
  assert.equal(migrated[0].itemName, 'chatgptFree35')
  assert.equal(migrated[0].active, true)
})

test('canonicalizeApiModeArray keeps the active state of a dropped row', () => {
  const migrated = canonicalizeApiModeArray([
    { groupName: 'chatgptWebModelKeys', itemName: 'chatgptFree35', active: false },
    { groupName: 'bingWebModelKeys', itemName: 'bingFree4', active: true },
  ])

  assert.deepEqual(migrated, [
    { groupName: 'chatgptWebModelKeys', itemName: 'chatgptFree35', active: true },
  ])
})

test('canonicalizeApiModeArray keeps rows that differ in a compared field', () => {
  const rows = [
    { groupName: 'customApiModelKeys', itemName: 'custom', customName: 'a', providerId: 'p1' },
    { groupName: 'customApiModelKeys', itemName: 'custom', customName: 'b', providerId: 'p1' },
    { groupName: 'customApiModelKeys', itemName: 'custom', customName: 'a', providerId: 'p2' },
  ]

  assert.equal(canonicalizeApiModeArray(rows), rows)
})

test('canonicalizeSessionModelFields clears a cached label for a remapped model', () => {
  const migrated = canonicalizeSessionModelFields({
    modelName: 'bingFree4',
    aiName: 'Bing (Web, GPT-4)',
  })

  assert.equal(migrated.modelName, 'chatgptFree35')
  assert.equal(migrated.apiMode.itemName, 'chatgptFree35')
  assert.equal(migrated.aiName, '')
})

test('canonicalizeSessionModelFields keeps the label when the model is unchanged', () => {
  const session = { modelName: 'chatgptFree35', aiName: 'ChatGPT (Web)' }
  assert.equal(canonicalizeSessionModelFields(session), session)
})

test('canonicalizeSessionModelFields drops a Bing continuation instead of adopting it', () => {
  const migrated = canonicalizeSessionModelFields({
    modelName: 'bingFree4',
    bingWeb_encryptedConversationSignature: 'bing-sig',
    bingWeb_conversationId: 'bing-conv',
    bingWeb_clientId: 'bing-client',
    bingWeb_invocationId: 'bing-invocation',
  })

  assert.equal('bingWeb_encryptedConversationSignature' in migrated, false)
  assert.equal('thirdPartySignature' in migrated, false)
  assert.equal('thirdPartyConversationId' in migrated, false)
  assert.equal('thirdPartyClientId' in migrated, false)
  assert.equal('thirdPartyInvocationId' in migrated, false)
})

test('canonicalizeSessionModelFields keeps a third party continuation by api mode', () => {
  const migrated = canonicalizeSessionModelFields({
    modelName: 'customModel',
    apiMode: { groupName: 'githubThirdPartyApiModelKeys', itemName: 'waylaidwandererApi' },
    bingWeb_encryptedConversationSignature: 'sig-2',
    bingWeb_clientId: 'client-2',
  })

  assert.equal(migrated.thirdPartySignature, 'sig-2')
  assert.equal(migrated.thirdPartyClientId, 'client-2')
})

test('canonicalizeSessionModelFields deletes the retired jailbreak cache', () => {
  const migrated = canonicalizeSessionModelFields({
    modelName: 'bingFreeSydney',
    bingWeb_conversationSignature: 'retired',
    bingWeb_jailbreakConversationId: 'jailbreak-conv',
    bingWeb_parentMessageId: 'bing-parent',
    bingWeb_jailbreakConversationCache: [{ question: 'q', answer: 'a' }],
  })

  assert.equal('bingWeb_conversationSignature' in migrated, false)
  assert.equal('bingWeb_jailbreakConversationId' in migrated, false)
  assert.equal('bingWeb_parentMessageId' in migrated, false)
  assert.equal('bingWeb_jailbreakConversationCache' in migrated, false)
})

test('canonicalizeApiModeArray treats an omitted active as enabled when merging', () => {
  const migrated = canonicalizeApiModeArray([
    { groupName: 'chatgptWebModelKeys', itemName: 'chatgptFree35', active: false },
    { groupName: 'bingWebModelKeys', itemName: 'bingFreeSydney' },
  ])

  assert.deepEqual(migrated, [
    { groupName: 'chatgptWebModelKeys', itemName: 'chatgptFree35', active: true },
  ])
})

test('canonicalizeSessionModelFields keeps a third party continuation behind a custom suffix', () => {
  const migrated = canonicalizeSessionModelFields({
    modelName: 'waylaidwandererApi-my-endpoint',
    bingWeb_encryptedConversationSignature: 'sig-3',
  })

  assert.equal(migrated.thirdPartySignature, 'sig-3')
})

test('canonicalizeSessionModelFields keeps a third party continuation named after the group', () => {
  const migrated = canonicalizeSessionModelFields({
    modelName: 'githubThirdPartyApiModelKeys-my-endpoint',
    bingWeb_encryptedConversationSignature: 'sig-4',
  })

  assert.equal(migrated.thirdPartySignature, 'sig-4')
})

test('canonicalizeApiModeArray keeps a distinct custom name on a migrated row', () => {
  const migrated = canonicalizeApiModeArray([
    { groupName: 'chatgptWebModelKeys', itemName: 'chatgptFree35', customName: 'a' },
    { groupName: 'chatgptWebModelKeys', itemName: 'chatgptFree35', customName: 'b' },
  ])

  assert.equal(migrated.length, 2)
})

test('only retired rows merge with an existing default regardless of order', () => {
  const existing = { groupName: 'chatgptWebModelKeys', itemName: 'chatgptFree35', active: false }
  const retired = { groupName: 'bingWebModelKeys', itemName: 'bingFreeSydney', customName: 'fast' }
  const gemini = { groupName: 'bardWebModelKeys', itemName: 'bardWebFree' }
  for (const pair of [
    [retired, existing],
    [existing, retired],
  ]) {
    const rows = [null, 'invalid', ...pair, gemini, { ...gemini }, { ...existing }]
    const migrated = canonicalizeApiModeArray(rows)
    assert.deepEqual(migrated, [
      null,
      'invalid',
      { ...existing, active: true },
      gemini,
      gemini,
      existing,
    ])
    assert.equal(existing.active, false)
    assert.equal(canonicalizeApiModeArray(migrated), migrated)
  }
})

test('retired rows merge even when their unused URL and provider fields differ', () => {
  const retired = { groupName: 'bingWebModelKeys', itemName: 'bingFree4' }
  const rows = [
    retired,
    { ...retired, customUrl: 'https://example.com' },
    { ...retired, providerId: 'custom' },
    { ...retired, apiKey: crypto.randomUUID() },
  ]
  assert.deepEqual(canonicalizeApiModeArray(rows), [canonicalizeApiMode(retired)])
  const legacyPreset = { itemName: 'chatgptFree35' }
  assert.deepEqual(canonicalizeApiModeArray([retired, legacyPreset]), [
    canonicalizeApiMode(legacyPreset),
  ])
})

test('the selected API mode takes precedence over a stale model name and label', () => {
  const bing = canonicalizeSessionModelFields({
    apiMode: { groupName: 'bingWebModelKeys', itemName: 'custom', isCustom: true },
    modelName: 'waylaidwandererApi',
    conversationId: null,
    bingWeb_conversationId: 'bing-id',
    aiName: 'Bing',
    bingWeb_encryptedConversationSignature: 'old',
  })
  assert.equal(bing.apiMode.itemName, 'chatgptFree35')
  assert.equal(bing.modelName, 'chatgptFree35')
  assert.equal(bing.aiName, '')
  assert.equal('thirdPartySignature' in bing, false)
  assert.equal('bingWeb_encryptedConversationSignature' in bing, false)

  const thirdParty = canonicalizeSessionModelFields({
    apiMode: { groupName: 'githubThirdPartyApiModelKeys', itemName: 'custom', isCustom: true },
    modelName: 'bingFree4',
    aiName: 'Third party',
    bingWeb_encryptedConversationSignature: 'continue',
  })
  assert.equal(thirdParty.thirdPartySignature, 'continue')
  assert.equal(thirdParty.aiName, 'Third party')
})

test('matching legacy IDs preserve third-party state after switching to a different model', () => {
  const switched = {
    modelName: 'claude2WebFree',
    apiMode: { groupName: 'claudeWebModelKeys', itemName: 'claude2WebFree' },
    conversationId: 'shared',
    bingWeb_conversationId: 'shared',
    bingWeb_encryptedConversationSignature: 'continue',
  }
  const migrated = canonicalizeSessionModelFields(switched)
  assert.equal(migrated.thirdPartySignature, 'continue')
  assert.equal(migrated.thirdPartyConversationId, 'shared')
  assert.equal(migrated.apiMode, switched.apiMode)
  assert.equal(canonicalizeSessionModelFields(migrated), migrated)

  for (const [conversationId, bingId] of [
    ['a', 'b'],
    [null, null],
    ['', ''],
    [' ', ' '],
  ]) {
    const unrelated = canonicalizeSessionModelFields({
      ...switched,
      conversationId,
      bingWeb_conversationId: bingId,
    })
    assert.equal('thirdPartySignature' in unrelated, false)
    assert.equal('bingWeb_encryptedConversationSignature' in unrelated, false)
  }
})

test('switching to a third-party mode cannot transfer a Bing conversation to it', () => {
  const migrated = canonicalizeSessionModelFields({
    modelName: 'waylaidwandererApi',
    apiMode: { groupName: 'githubThirdPartyApiModelKeys', itemName: 'waylaidwandererApi' },
    conversationId: null,
    bingWeb_conversationId: 'bing-only',
    bingWeb_encryptedConversationSignature: 'old',
  })
  assert.equal('bingWeb_encryptedConversationSignature' in migrated, false)
  assert.equal('thirdPartySignature' in migrated, false)
  assert.equal('thirdPartyConversationId' in migrated, false)
})

test('legacy custom group suffixes accepted by the old router migrate only for Bing', () => {
  const custom = {
    groupName: 'bingWebModelKeys-creative',
    itemName: 'custom',
    isCustom: true,
    customName: 'mine',
  }
  assert.equal(canonicalizeApiMode(custom).itemName, 'chatgptFree35')
  const other = { ...custom, groupName: 'bingWebModelKeysExtra' }
  assert.equal(canonicalizeApiMode(other), other)
})

test('retiring Bing does not re-enable an inactive duplicate of an enabled Web preset', () => {
  const retired = { groupName: 'bingWebModelKeys', itemName: 'bingFree4' }
  const enabled = { groupName: 'chatgptWebModelKeys', itemName: 'chatgptFree35' }
  const disabled = { ...enabled, active: false }
  for (const originals of [
    [disabled, enabled],
    [enabled, disabled],
  ]) {
    assert.deepEqual(canonicalizeApiModeArray([...originals, retired]), originals)
  }
})
