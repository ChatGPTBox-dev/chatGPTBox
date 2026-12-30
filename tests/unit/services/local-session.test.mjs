import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import Browser from 'webextension-polyfill'
import {
  cleanupAbandonedStagedImports,
  createSession,
  deleteSession,
  getSession,
  getSessions,
  handleLocalSessionMessage,
  resetSessions,
  runLocalSessionOperation,
  reconcileStoredProviderMode,
  resolveStoredProviderMode,
  updateSession,
} from '../../../src/services/local-session.mjs'
import { initSession } from '../../../src/services/init-session.mjs'
import {
  createSession as createSessionClient,
  deleteSession as deleteSessionClient,
  importLocalData as importLocalDataClient,
  updateSession as updateSessionClient,
} from '../../../src/services/local-session-client.mjs'
import { getUserConfig } from '../../../src/config/index.mjs'
import { resolveOpenAICompatibleRequest } from '../../../src/services/apis/provider-registry.mjs'
import {
  getApiModesFromConfig,
  modelNameToApiMode,
} from '../../../src/utils/model-name-convert.mjs'
import { createProviderSecretOverrideCommitSelectionSignature } from '../../../src/popup/sections/provider-secret-utils.mjs'
import { resolveCommittedOverrideSourceProvider } from '../../../src/popup/sections/general-provider-override-utils.mjs'
import { getSessionContentRevision } from '../../../src/components/ConversationCard/session.mjs'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

beforeEach(() => {
  globalThis.__TEST_BROWSER_SHIM__.clearStorage()
})

test('createSession without argument creates a new default session', async () => {
  const { session, currentSessions } = await createSession()

  assert.match(session.sessionId, UUID_RE)
  // getSessions auto-initializes a reset session when storage is empty,
  // so the result contains the new session plus the reset default
  assert.ok(currentSessions.length >= 1)
  assert.equal(currentSessions[0].sessionId, session.sessionId)
})

test('createSession with a session object inserts it', async () => {
  const custom = initSession({ sessionName: 'Custom Chat' })
  const { session, currentSessions } = await createSession(custom)

  assert.equal(session.sessionName, 'Custom Chat')
  assert.ok(currentSessions.length >= 1)
  assert.equal(currentSessions[0].sessionId, custom.sessionId)
})

test('createSession upserts existing session by sessionId', async () => {
  // Pre-seed storage so getSession finds the original
  const original = initSession({ sessionName: 'Original' })
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ sessions: [original] })

  const updated = { ...original, sessionName: 'Updated' }
  const { session, currentSessions } = await createSession(updated)

  assert.equal(session.sessionName, 'Updated')
  assert.equal(currentSessions.length, 1)
  assert.equal(currentSessions[0].sessionName, 'Updated')
})

test('deleteSession removes a session by id', async () => {
  const s1 = initSession({ sessionName: 'First' })
  const s2 = initSession({ sessionName: 'Second' })
  // Pre-seed storage directly to avoid auto-initialization side effects
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ sessions: [s1, s2] })

  const remaining = await deleteSession(s1.sessionId)
  assert.equal(remaining.length, 1)
  assert.equal(remaining[0].sessionId, s2.sessionId)
})

test('deleteSession resets when last session is removed', async () => {
  const s = initSession({ sessionName: 'Only' })
  // Directly seed storage with exactly one session to avoid auto-init side-effect
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ sessions: [s] })

  const result = await deleteSession(s.sessionId)
  // should trigger resetSessions() fallback and return a fresh default session
  assert.equal(result.length, 1)
  assert.notEqual(result[0].sessionId, s.sessionId)
})

test('resetSessions replaces all sessions with one default', async () => {
  const s1 = initSession({ sessionName: 'A' })
  const s2 = initSession({ sessionName: 'B' })
  await createSession(s1)
  await createSession(s2)

  const result = await resetSessions()
  assert.equal(result.length, 1)
  assert.match(result[0].sessionId, UUID_RE)
})

test('getSessions initializes when storage is empty', async () => {
  const sessions = await getSessions()

  assert.equal(sessions.length, 1)
  assert.match(sessions[0].sessionId, UUID_RE)
})

test('getSessions returns existing sessions from storage', async () => {
  const s = initSession({ sessionName: 'Persisted' })
  await createSession(s)

  const sessions = await getSessions()
  assert.ok(sessions.some((sess) => sess.sessionId === s.sessionId))
})

test('getSessions migrates legacy model keys without changing conversation records', async () => {
  const legacy = initSession({
    sessionName: 'Legacy',
    modelName: 'claude2Api',
    apiMode: {
      groupName: 'claudeApiModelKeys',
      itemName: 'claude2Api',
      isCustom: false,
      customName: '',
      customUrl: '',
      apiKey: '',
      providerId: '',
      active: true,
    },
  })
  legacy.conversationRecords = [{ role: 'assistant', answer: 'old answer' }]
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ sessions: [legacy] })

  const sessions = await getSessions()
  const storage = globalThis.__TEST_BROWSER_SHIM__.getStorage()

  assert.equal(sessions[0].sessionId, legacy.sessionId)
  assert.equal(sessions[0].modelName, 'claudeSonnet46Api')
  assert.equal(sessions[0].apiMode.itemName, 'claudeSonnet46Api')
  assert.deepEqual(sessions[0].conversationRecords, [{ role: 'assistant', answer: 'old answer' }])
  assert.equal(storage.sessions[0].modelName, 'claudeSonnet46Api')
  assert.equal(storage.sessions[0].apiMode.itemName, 'claudeSonnet46Api')
})

test('getSession finds session by id', async () => {
  const s = initSession({ sessionName: 'Find Me' })
  await createSession(s)

  const { session } = await getSession(s.sessionId)
  assert.equal(session.sessionId, s.sessionId)
  assert.equal(session.sessionName, 'Find Me')
})

test('getSession returns undefined for non-existent id', async () => {
  await createSession()
  const { session } = await getSession('non-existent-id')
  assert.equal(session, undefined)
})

test('updateSession sets updatedAt and persists changes', async () => {
  const s = initSession({ sessionName: 'Before' })
  await createSession(s)

  const modified = { ...s, sessionName: 'After' }
  const result = await updateSession(modified)

  const found = result.find((sess) => sess.sessionId === s.sessionId)
  assert.equal(found.sessionName, 'After')
  assert.ok(found.updatedAt >= s.updatedAt)
})

test('storage persistence: data survives across calls', async () => {
  const s = initSession({ sessionName: 'Persistent' })
  await createSession(s)

  // Retrieve via a separate getSessions call
  const sessions = await getSessions()
  const found = sessions.find((sess) => sess.sessionId === s.sessionId)
  assert.equal(found.sessionName, 'Persistent')

  // Verify raw storage
  const raw = globalThis.__TEST_BROWSER_SHIM__.getStorage()
  assert.ok(Array.isArray(raw.sessions))
  assert.ok(raw.sessions.some((sess) => sess.sessionId === s.sessionId))
})

test('background session operations serialize concurrent creation, update, and deletion', async () => {
  const first = initSession({ sessionName: 'First' })
  const second = initSession({ sessionName: 'Second' })
  const third = initSession({ sessionName: 'Third' })
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ sessions: [first, second] })
  await Promise.all([
    runLocalSessionOperation('createSession', [third]),
    runLocalSessionOperation('updateSession', [{ ...second, sessionName: 'Updated' }]),
    runLocalSessionOperation('deleteSession', [first.sessionId]),
  ])
  const sessions = await runLocalSessionOperation('getSessions')
  assert.deepEqual(
    sessions.map((session) => session.sessionName),
    ['Third', 'Updated'],
  )
})

test('an update or delete for a removed session cannot remove or resurrect another session', async () => {
  const first = initSession({ sessionName: 'First' })
  const second = initSession({ sessionName: 'Second' })
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ sessions: [first, second] })
  await Promise.all([
    runLocalSessionOperation('deleteSession', [first.sessionId]),
    runLocalSessionOperation('updateSession', [first]),
    runLocalSessionOperation('deleteSession', [first.sessionId]),
  ])
  assert.deepEqual(await runLocalSessionOperation('getSessions'), [second])
})

async function providerOverrideFixture() {
  const sourceId = 'source-provider'
  const overrideId = 'mode-override-provider'
  const provider = (id) => ({
    id,
    name: id,
    enabled: true,
    chatCompletionsUrl: 'https://example.com/v1/chat/completions',
  })
  const mode = {
    groupName: 'customApiModelKeys',
    itemName: 'customModel',
    customName: 'Mode',
    isCustom: true,
    active: true,
    providerId: overrideId,
    sourceProviderId: sourceId,
    apiKey: '',
  }
  const original = {
    ...initSession({ sessionName: 'Original' }),
    modelName: 'customModel',
    apiMode: mode,
  }
  globalThis.__TEST_BROWSER_SHIM__.setStorage({
    configSchemaVersion: 2,
    modelName: 'customModel',
    apiMode: mode,
    customApiModes: [mode],
    customOpenAIProviders: [
      provider(sourceId),
      { ...provider(overrideId), sourceProviderId: sourceId },
    ],
    providerSecrets: { [sourceId]: 'shared-key', [overrideId]: 'old-key' },
    sessions: [original],
  })
  const config = await getUserConfig()
  const { committedSelectedProviderRequest } = resolveCommittedOverrideSourceProvider(
    config,
    overrideId,
  )
  assert.equal(committedSelectedProviderRequest?.providerId, overrideId)
  const intent = {
    providerId: overrideId,
    apiKey: '',
    selectionSignature: createProviderSecretOverrideCommitSelectionSignature(
      overrideId,
      config.apiMode,
    ),
    requestUrl: committedSelectedProviderRequest.requestUrl,
  }
  return { original, config, sourceId, overrideId, intent, provider }
}

test('a mode key edit preserves a shared provider used by another mode or saved conversation', async () => {
  for (const usage of ['mode', 'session', 'url', 'exact', 'normalized', 'alias']) {
    const { original, overrideId, intent, provider } = await providerOverrideFixture()
    const current = { ...original.apiMode, sourceProviderId: 'xindu' }
    const other = { ...current, customName: 'Other' }
    delete other.sourceProviderId
    if (usage === 'url') {
      delete other.providerId
      other.customUrl = intent.requestUrl
    }
    if (usage === 'exact' || usage === 'normalized' || usage === 'alias') {
      if (usage === 'normalized') other.providerId = overrideId.toUpperCase().replaceAll('-', '_')
      if (usage === 'alias') other.providerId = 'previous-name'
      other.apiKey = 'obsolete'
    }
    const archive = { ...original, sessionId: 'other', apiMode: other }
    const activeSession = { ...original, apiMode: current }
    const alias = {
      ...provider('previous'),
      legacyProviderIds: ['xindu'],
      chatCompletionsUrl: 'https://other.example.com/v1/chat/completions',
    }
    globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
      configSchemaVersion: 2,
      completedBuiltinProviderIdMigrations: ['xindu'],
      apiMode: current,
      customApiModes: usage === 'mode' ? [current, other] : [current],
      customOpenAIProviders: [
        alias,
        {
          ...provider(overrideId),
          sourceProviderId: 'xindu',
          legacyProviderIds: ['previous-name'],
        },
      ],
      providerSecrets: { [overrideId]: 'shared', previous: 'other' },
      sessions: usage === 'mode' ? [activeSession] : [activeSession, archive],
    })
    if (usage !== 'mode') {
      const prior = resolveOpenAICompatibleRequest(await getUserConfig(), archive)
      assert.equal(prior?.apiKey, 'shared', usage)
    }
    let selectedId
    for (const key of ['', 'replacement']) {
      const before = await getUserConfig()
      const id = before.apiMode.providerId
      await runLocalSessionOperation('commitProviderOverride', [
        {
          ...intent,
          providerId: id,
          apiKey: key,
          selectionSignature: createProviderSecretOverrideCommitSelectionSignature(
            id,
            before.apiMode,
          ),
        },
      ])
      const config = await getUserConfig()
      const sessions = await getSessions()
      selectedId ??= config.apiMode.providerId
      assert.notEqual(selectedId, overrideId, usage)
      assert.equal(config.apiMode.providerId, selectedId)
      assert.equal(sessions[0].apiMode.providerId, selectedId)
      assert.equal(config.providerSecrets[selectedId], key)
      assert.equal(config.providerSecrets[overrideId], 'shared')
      const otherMode =
        usage === 'mode'
          ? config.customApiModes.find((m) => m.customName === 'Other')
          : sessions[1].apiMode
      const request = resolveOpenAICompatibleRequest(config, { apiMode: otherMode })
      assert.equal(request?.apiKey, 'shared', usage)
      assert.equal(request.requestUrl, intent.requestUrl)
    }
  }
})

test('reverting the last configured mode does not reactivate a stale key in its history', async () => {
  const { original, overrideId, sourceId, intent } = await providerOverrideFixture()
  const archive = {
    ...original,
    sessionId: 'archived',
    apiMode: {
      ...original.apiMode,
      customName: 'Deleted',
      providerId: overrideId.toUpperCase(),
      apiKey: 'obsolete',
    },
  }
  await Browser.storage.local.set({ sessions: [original, archive] })
  const before = resolveOpenAICompatibleRequest(await getUserConfig(), archive)
  assert.equal(before.apiKey, 'old-key')
  await runLocalSessionOperation('commitProviderOverride', [intent])
  const after = await getUserConfig()
  const [active, saved] = await getSessions()
  assert.equal(active.apiMode.providerId, sourceId)
  assert.equal(saved.apiMode.apiKey, '')
  const restored = resolveOpenAICompatibleRequest(after, saved)
  assert.equal(restored.providerId, overrideId)
  assert.equal(restored.apiKey, before.apiKey)
  assert.equal(restored.requestUrl, before.requestUrl)
})

test('a saved key can distinguish two accounts using the same chat URL', async () => {
  const { original, overrideId, sourceId, intent } = await providerOverrideFixture()
  const archive = {
    ...original,
    sessionId: 'archived',
    apiMode: {
      groupName: 'customApiModelKeys',
      customName: 'Previous account',
      customUrl: intent.requestUrl,
      apiKey: 'shared-key',
    },
  }
  await Browser.storage.local.set({ sessions: [original, archive] })
  const before = await getUserConfig()
  assert.equal(resolveOpenAICompatibleRequest(before, archive).providerId, sourceId)
  await runLocalSessionOperation('commitProviderOverride', [{ ...intent, apiKey: 'new-key' }])
  const after = await getUserConfig()
  assert.equal(after.apiMode.providerId, overrideId)
  assert.equal(after.providerSecrets[overrideId], 'new-key')
  assert.equal(after.providerSecrets[sourceId], 'shared-key')
  assert.equal(after.customOpenAIProviders.length, before.customOpenAIProviders.length)
  const saved = (await getSessions()).find((session) => session.sessionId === archive.sessionId)
  const request = resolveOpenAICompatibleRequest(after, saved)
  assert.equal(request.providerId, sourceId)
  assert.equal(request.apiKey, 'shared-key')
})

test('a URL-only conversation keeps a distinct inline key when the active mode changes keys', async () => {
  const { original, overrideId, intent, provider } = await providerOverrideFixture()
  const selected = { ...original.apiMode, sourceProviderId: 'xindu' }
  const other = { ...selected, customName: 'Other' }
  const archive = {
    ...original,
    sessionId: 'independent',
    apiMode: { ...selected, providerId: '', customUrl: intent.requestUrl, apiKey: 'independent' },
  }
  const fallback = {
    ...selected,
    customName: 'Default',
    providerId: 'legacy-custom-default',
    customUrl: '',
  }
  const unrelated = {
    ...archive,
    sessionId: 'same-label',
    apiMode: {
      ...archive.apiMode,
      customUrl: 'https://elsewhere.example.com/v1/chat/completions',
      apiKey: '',
    },
  }
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    apiMode: selected,
    customApiModes: [selected, other, fallback],
    customOpenAIProviders: [{ ...provider(overrideId), sourceProviderId: 'xindu' }],
    providerSecrets: { [overrideId]: 'shared' },
    customApiKey: 'default-key',
    sessions: [
      archive,
      unrelated,
      {
        ...archive,
        sessionId: 'same-label-default',
        apiMode: { ...archive.apiMode, customName: 'Default' },
      },
    ],
  })
  await runLocalSessionOperation('commitProviderOverride', [{ ...intent, apiKey: 'replacement' }])
  const [saved, previous, sameLabel] = await getSessions()
  assert.deepEqual(saved.apiMode, archive.apiMode)
  const config = await getUserConfig()
  const request = resolveOpenAICompatibleRequest(config, saved)
  assert.equal(request?.apiKey, 'independent')
  assert.equal(request.requestUrl, intent.requestUrl)
  assert.deepEqual(previous.apiMode, unrelated.apiMode)
  const retained = resolveOpenAICompatibleRequest(config, previous)
  assert.equal(retained?.requestUrl, unrelated.apiMode.customUrl)
  assert.equal(retained.apiKey, '')
  const defaultLabel = resolveOpenAICompatibleRequest(config, sameLabel)
  assert.equal(defaultLabel?.requestUrl, intent.requestUrl)
  assert.equal(defaultLabel.apiKey, 'independent')
})

test('recovered custom sessions follow the original credential owner and endpoint', async () => {
  const providerId = 'nvidia-nim'
  const customUrl = 'https://proxy.example.com/v1/chat/completions'
  const current = {
    groupName: 'customApiModelKeys',
    itemName: 'customModel',
    isCustom: true,
    customName: 'Proxy',
    active: true,
    providerId,
    customUrl,
    apiKey: 'original',
  }
  const session = (id, changes) => ({
    sessionId: id,
    modelName: 'customModel',
    apiMode: { ...current, ...changes },
  })
  const owned = session('owned', { providerId: 'NVIDIA_NIM' })
  const independent = session('independent', { apiKey: 'independent' })
  const companion = session('companion', { customName: 'Other mode', apiKey: '' })
  const elsewhere = session('elsewhere', {
    customUrl: 'https://different.example.com/v1/chat/completions',
  })
  globalThis.__TEST_BROWSER_SHIM__.replaceStorage({
    configSchemaVersion: 2,
    apiMode: current,
    customApiModes: [current],
    customOpenAIProviders: [],
    nvidiaNimApiKey: 'builtin',
    customApiKey: 'legacy-key',
    sessions: [owned, independent, elsewhere, companion],
  })
  const config = await getUserConfig()
  const request = resolveOpenAICompatibleRequest(config, owned)
  assert.equal(request.providerId, 'legacy-custom-default')
  assert.equal(request.secretProviderId, providerId)
  await runLocalSessionOperation('commitProviderOverride', [
    {
      providerId,
      apiKey: 'replacement',
      requestUrl: customUrl,
      selectionSignature: createProviderSecretOverrideCommitSelectionSignature(
        providerId,
        config.apiMode,
      ),
    },
  ])
  const after = await getUserConfig()
  const [updated, separate, untouched, savedCompanion] = await getSessions()
  assert.notEqual(after.apiMode.providerId, providerId)
  assert.equal(updated.apiMode.providerId, after.apiMode.providerId)
  assert.equal(updated.apiMode.apiKey, '')
  assert.equal(resolveOpenAICompatibleRequest(after, updated).apiKey, 'replacement')
  assert.deepEqual(separate.apiMode, independent.apiMode)
  assert.deepEqual(untouched.apiMode, elsewhere.apiMode)
  const other = resolveOpenAICompatibleRequest(after, separate)
  assert.equal(other?.apiKey, 'independent')
  assert.equal(other.requestUrl, customUrl)
  const unrelated = resolveOpenAICompatibleRequest(after, untouched)
  assert.equal(unrelated?.requestUrl, elsewhere.apiMode.customUrl)
  assert.equal(unrelated.apiKey, 'original')
  const prior = resolveOpenAICompatibleRequest(after, savedCompanion)
  assert.equal(prior.secretProviderId, providerId)
  assert.equal(prior.apiKey, 'legacy-key')
  assert.equal(after.nvidiaNimApiKey, 'builtin')
})

test('provider override recomputes from latest configuration and commits migrated sessions together', async (t) => {
  const { original, config, sourceId, overrideId, intent, provider } =
    await providerOverrideFixture()
  const extra = initSession({ sessionName: 'Extra' })
  const records = [{ question: 'New question', answer: 'New answer' }]
  const rawSet = Browser.storage.local.set.bind(Browser.storage.local)
  const transactionWrites = []
  t.mock.method(Browser.storage.local, 'set', async (value) => {
    if (Object.hasOwn(value, 'sessions') && Object.hasOwn(value, 'providerSecrets'))
      transactionWrites.push(value)
    return rawSet(value)
  })
  const [, , persisted, context] = await Promise.all([
    runLocalSessionOperation('updateSession', [{ ...original, conversationRecords: records }]),
    runLocalSessionOperation('savePopupConfig', [
      {
        customOpenAIProviders: [...config.customOpenAIProviders, provider('teammate')],
        providerSecrets: { ...config.providerSecrets, teammate: 'newer-key' },
      },
    ]),
    runLocalSessionOperation('commitProviderOverride', [intent]),
    resolveStoredProviderMode(original, original.apiMode),
    runLocalSessionOperation('createSession', [extra]),
  ])
  assert.equal(transactionWrites.length, 1)
  assert.equal(transactionWrites[0].sessions[0].apiMode.providerId, sourceId)
  assert.deepEqual(transactionWrites[0].sessions[0].conversationRecords, records)
  assert.equal(persisted.providerSecrets.teammate, 'newer-key')
  assert.ok(persisted.customOpenAIProviders.some((item) => item.id === 'teammate'))
  assert.equal(persisted.providerSecrets[overrideId], undefined)
  assert.equal(context.apiMode.providerId, sourceId)
  assert.equal(context.config.providerSecrets[sourceId], 'shared-key')
  assert.equal((await runLocalSessionOperation('getSessions')).length, 2)
})

test('a failed provider override transaction cannot persist only the migrated sessions', async (t) => {
  const { original, overrideId, intent } = await providerOverrideFixture()
  const before = structuredClone(globalThis.__TEST_BROWSER_SHIM__.getStorage())
  const rawSet = Browser.storage.local.set.bind(Browser.storage.local)
  t.mock.method(Browser.storage.local, 'set', async (value) => {
    if (Object.hasOwn(value, 'sessions')) throw new Error('quota exceeded')
    return rawSet(value)
  })
  await assert.rejects(
    runLocalSessionOperation('commitProviderOverride', [intent]),
    /quota exceeded/,
  )
  const stored = globalThis.__TEST_BROWSER_SHIM__.getStorage()
  assert.deepEqual(stored.sessions, [original])
  assert.equal(stored.providerSecrets[overrideId], 'old-key')
  for (const key of ['apiMode', 'customApiModes', 'customOpenAIProviders', 'providerSecrets']) {
    assert.deepEqual(stored[key], before[key])
  }
})

test('a provider override refuses a stale endpoint or selection instead of changing another provider', async () => {
  const { original, intent } = await providerOverrideFixture()
  for (const changedIntent of [
    { ...intent, requestUrl: 'https://wrong.example.com/v1/chat/completions' },
    { ...intent, selectionSignature: 'stale' },
  ]) {
    await assert.rejects(
      runLocalSessionOperation('commitProviderOverride', [changedIntent]),
      /Provider selection changed/,
    )
  }
  assert.deepEqual(globalThis.__TEST_BROWSER_SHIM__.getStorage().sessions, [original])
})

test('a mounted panel save cannot revert a provider override migration', async () => {
  const mode = {
    groupName: 'customApiModelKeys',
    itemName: 'gpt-4',
    customName: 'Mode',
    isCustom: true,
    providerId: 'source',
  }
  const original = { ...initSession({ sessionName: 'Original' }), apiMode: mode }
  const migratedMode = { ...mode, providerId: 'override', apiKey: '' }
  const migrated = { ...original, apiMode: migratedMode }
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ sessions: [migrated] })
  const records = [{ question: 'New question', answer: 'New answer' }]
  const [saved] = await runLocalSessionOperation('updateSession', [
    { ...original, conversationRecords: records },
    mode,
  ])
  assert.deepEqual(saved.apiMode, migratedMode)
  assert.deepEqual(saved.conversationRecords, records)

  const explicitSelection = { ...mode, providerId: 'other' }
  const [changed] = await runLocalSessionOperation('updateSession', [
    { ...original, conversationRecords: records, apiMode: explicitSelection },
    mode,
  ])
  assert.deepEqual(changed.apiMode, explicitSelection)
})

test('stale Gemini safety notices do not restore a cleared transcript', async () => {
  const original = {
    ...initSession({ sessionName: 'Original' }),
    question: 'Q',
    conversationRecords: [{ question: 'Q', answer: 'A' }],
    geminiWeb_conversation: { c: 'c', r: 'r', rc: 'rc', turnIndex: 1 },
  }
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ sessions: [original] })
  const cleared = {
    ...original,
    question: null,
    conversationRecords: [],
    geminiWeb_conversation: null,
  }
  await runLocalSessionOperation('updateSession', [
    cleared,
    null,
    getSessionContentRevision(original),
    'clear',
  ])
  const [saved] = await runLocalSessionOperation('updateSession', [
    { ...original, geminiWeb_conversationUnsafe: true },
    null,
    getSessionContentRevision(original),
    'unsafe',
  ])
  assert.deepEqual(saved.conversationRecords, [])
  assert.equal(saved.geminiWeb_conversation, null)
  assert.notEqual(saved.geminiWeb_conversationUnsafe, true)
  const [lateCompletion] = await runLocalSessionOperation('updateSession', [
    {
      ...original,
      conversationRecords: [...original.conversationRecords, { question: 'Q2', answer: 'A2' }],
    },
    null,
    getSessionContentRevision(original),
  ])
  assert.deepEqual(lateCompletion.conversationRecords, [])
})

test('clearing from a stale panel cannot delete a newer transcript', async () => {
  const original = {
    ...initSession(),
    question: 'Q',
    conversationRecords: [{ question: 'Q', answer: 'A' }],
    geminiWeb_conversation: { c: 'c', r: 'r', rc: 'rc', turnIndex: 1 },
  }
  const latest = {
    ...original,
    conversationRecords: [
      ...original.conversationRecords,
      { question: 'Other', answer: 'New answer' },
    ],
    geminiWeb_conversation: { c: 'c', r: 'r2', rc: 'rc2', turnIndex: 2 },
    geminiWeb_conversationUnsafe: true,
  }
  const cleared = { ...initSession(), sessionId: original.sessionId }
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ sessions: [latest] })

  for (const revision of [getSessionContentRevision(original), null, undefined]) {
    const [saved] = await runLocalSessionOperation('updateSession', [
      cleared,
      null,
      revision,
      'clear',
    ])
    assert.deepEqual(saved, latest)
    assert.deepEqual(await runLocalSessionOperation('getSessions'), [latest])
  }

  const [saved] = await runLocalSessionOperation('updateSession', [
    cleared,
    null,
    getSessionContentRevision(latest),
    'clear',
  ])
  assert.deepEqual(saved.conversationRecords, [])
  assert.equal(saved.geminiWeb_conversation, null)
  assert.notEqual(saved.geminiWeb_conversationUnsafe, true)
})

test('safety-only persistence updates the matching revision without replacing the transcript', async () => {
  const original = {
    ...initSession({ sessionName: 'Original' }),
    question: 'Q',
    conversationRecords: [{ question: 'Q', answer: 'A' }],
    geminiWeb_conversation: { c: 'c', r: 'r', rc: 'rc', turnIndex: 1 },
  }
  const latest = {
    ...original,
    conversationRecords: [
      ...original.conversationRecords,
      { question: 'Other', answer: 'Other answer' },
    ],
  }
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ sessions: [latest] })
  const [saved] = await runLocalSessionOperation('updateSession', [
    { ...original, geminiWeb_conversationUnsafe: true },
    null,
    getSessionContentRevision(original),
    'unsafe',
  ])
  assert.deepEqual(saved.conversationRecords, latest.conversationRecords)
  assert.equal(saved.geminiWeb_conversationUnsafe, true)
})

test('a missing explicit provider selection is not evidence of an override rollback', async () => {
  const mode = {
    groupName: 'customApiModelKeys',
    itemName: 'gpt-4',
    customName: 'Mode',
    isCustom: true,
    providerId: 'xai',
  }
  const stale = { ...mode, providerId: 'removed-override' }
  const stored = { ...initSession(), apiMode: mode }
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ sessions: [stored] })
  // A changed selection must not silently adopt the saved provider.
  assert.deepEqual(reconcileStoredProviderMode(stale, mode, mode), stale)
  await assert.rejects(resolveStoredProviderMode({ ...stored, apiMode: stale }, mode), /Reopen it/)
  // An unchanged binding still follows a committed override migration or rollback.
  assert.deepEqual(reconcileStoredProviderMode(stale, mode, stale), mode)
})

test('full save preserves unsafe state without an incoming remote ID', async () => {
  const original = {
    ...initSession(),
    geminiWeb_conversationUnsafe: true,
    geminiWeb_conversation: { c: 'c', r: 'r', rc: 'rc', turnIndex: 1 },
  }
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ sessions: [original] })
  const next = { ...original, geminiWeb_conversation: null }
  delete next.geminiWeb_conversationUnsafe
  const [saved] = await runLocalSessionOperation('updateSession', [
    next,
    null,
    getSessionContentRevision(original),
  ])
  assert.equal(saved.geminiWeb_conversationUnsafe, true)
})

test('a guarded full write without a trusted baseline preserves the stored transcript', async () => {
  const original = {
    ...initSession(),
    question: 'Original',
    conversationRecords: [{ question: 'Original', answer: 'Saved' }],
  }
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ sessions: [original] })
  const stale = {
    ...original,
    question: 'Stale',
    conversationRecords: [{ question: 'Stale', answer: 'Unsaved' }],
  }
  const [saved] = await runLocalSessionOperation('updateSession', [stale, null, null, 'full'])
  assert.deepEqual(saved, original)
})

test('a disabled explicitly selected provider is never replaced by another binding', async () => {
  const mode = {
    groupName: 'customApiModelKeys',
    itemName: 'gpt-4',
    customName: 'Mode',
    isCustom: true,
    providerId: 'xai',
  }
  const requested = { ...mode, providerId: 'disabled-provider' }
  const config = {
    customOpenAIProviders: [
      {
        id: 'disabled-provider',
        name: 'Disabled',
        enabled: false,
        chatCompletionsUrl: 'https://example.com/v1/chat/completions',
      },
    ],
  }
  const stored = { ...initSession(), apiMode: mode }
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ ...config, sessions: [stored] })
  const context = await resolveStoredProviderMode({ ...stored, apiMode: requested }, mode)
  assert.deepEqual(context.apiMode, requested)
})

test('local session messaging denies untrusted senders and restricts content scripts to archiving', async () => {
  const original = initSession({ sessionName: 'Private conversation' })
  const archive = initSession({ sessionName: 'New archive' })
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ sessions: [original] })
  const extensionPage = {
    id: Browser.runtime.id,
    url: Browser.runtime.getURL('IndependentPanel.html'),
  }
  const contentScript = { id: Browser.runtime.id, url: 'https://example.com/' }
  const foreignExtension = { id: 'another-extension', url: extensionPage.url }
  const externalPage = { url: contentScript.url }
  const lookalike = {
    id: Browser.runtime.id,
    url: Browser.runtime.getURL('').replace(/\/$/, '-other/'),
  }

  for (const sender of [foreignExtension, externalPage, {}, undefined]) {
    assert.deepEqual(
      await handleLocalSessionMessage({ operation: 'archiveSession', args: [archive] }, sender),
      { ok: false },
    )
  }
  for (const sender of [contentScript, lookalike, { id: Browser.runtime.id }]) {
    for (const [operation, args] of [
      ['getSessions', []],
      ['getSession', [original.sessionId]],
      ['createSession', [original]],
      ['updateSession', [{ ...original, sessionName: 'Changed' }]],
      ['deleteSession', [original.sessionId]],
      ['resetSessions', []],
      ['importLocalData', [{ sessions: [] }]],
      ['importStagedLocalData', ['localSessionImport:00000000-0000-4000-8000-000000000000']],
      ['commitProviderOverride', [{}]],
      ['savePopupConfig', [{ themeMode: 'dark' }]],
      ['cleanupStagedImports', []],
      ['resolveStoredProviderContext', [original, original.apiMode]],
    ]) {
      assert.deepEqual(await handleLocalSessionMessage({ operation, args }, sender), { ok: false })
    }
  }
  assert.deepEqual(globalThis.__TEST_BROWSER_SHIM__.getStorage().sessions, [original])
  for (const sender of [extensionPage, { origin: Browser.runtime.getURL('').replace(/\/$/, '') }]) {
    const result = await handleLocalSessionMessage({ operation: 'getSessions', args: [] }, sender)
    assert.deepEqual(result, { ok: true, value: null })
  }
  assert.deepEqual(
    await handleLocalSessionMessage(
      { operation: 'archiveSession', args: [archive] },
      contentScript,
    ),
    { ok: true, value: null },
  )
  assert.deepEqual(globalThis.__TEST_BROWSER_SHIM__.getStorage().sessions, [archive, original])
})

test('retrying an archive is write-only and cannot overwrite an existing session', async (t) => {
  const original = initSession({ sessionName: 'Original archive' })
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ sessions: [original] })
  const contentScript = { id: Browser.runtime.id, url: 'https://example.com/' }
  t.mock.method(console, 'error', () => {})
  for (const session of [
    { ...original, sessionId: [original.sessionId] },
    { ...original, conversationRecords: null },
  ]) {
    assert.deepEqual(
      await handleLocalSessionMessage(
        { operation: 'archiveSession', args: [session] },
        contentScript,
      ),
      { ok: false },
    )
  }
  for (const session of [original, { ...original, sessionName: 'Stale archive retry' }]) {
    assert.deepEqual(
      await handleLocalSessionMessage(
        { operation: 'archiveSession', args: [session] },
        contentScript,
      ),
      { ok: true, value: null },
    )
  }
  assert.deepEqual(globalThis.__TEST_BROWSER_SHIM__.getStorage().sessions, [original])
})

test('backup imports serialize with session writes and preserve imported unsafe continuations', async () => {
  const session = {
    ...initSession({ sessionName: 'Before import' }),
    conversationRecords: [{ question: 'Q', answer: 'A' }],
    geminiWeb_conversation: { c: 'c-test', r: 'r-test', rc: 'rc-test' },
  }
  const revision = getSessionContentRevision(session)
  const imported = { ...session, sessionName: 'Imported' }
  const stale = {
    ...session,
    conversationRecords: [...session.conversationRecords, { question: 'Q2', answer: 'A2' }],
  }
  for (const importFirst of [false, true]) {
    globalThis.__TEST_BROWSER_SHIM__.setStorage({ sessions: [session] })
    const operations = [
      () => runLocalSessionOperation('importLocalData', [{ sessions: [imported] }]),
      () => runLocalSessionOperation('updateSession', [stale, null, revision]),
    ]
    if (!importFirst) operations.reverse()
    await Promise.all(operations.map((operation) => operation()))
    const saved = globalThis.__TEST_BROWSER_SHIM__.getStorage().sessions
    assert.equal(saved.length, 1)
    assert.equal(saved[0].geminiWeb_conversationUnsafe, true)
    assert.equal(saved[0].sessionId, session.sessionId)
    assert.deepEqual(saved[0].conversationRecords, imported.conversationRecords)
    assert.match(saved[0].localSessionImportId, UUID_RE)
    assert.notEqual(getSessionContentRevision(saved[0]), revision)
    const [next] = await runLocalSessionOperation('updateSession', [
      { ...saved[0], conversationRecords: stale.conversationRecords },
      null,
      getSessionContentRevision(saved[0]),
    ])
    assert.deepEqual(next.conversationRecords, stale.conversationRecords)
    assert.equal(next.localSessionImportId, saved[0].localSessionImportId)
    assert.equal(next.geminiWeb_conversationUnsafe, true)
  }
})

test('a queued delete cannot remove a restored conversation with the same ID', async (t) => {
  const original = initSession()
  const other = initSession()
  const sender = { id: Browser.runtime.id, url: Browser.runtime.getURL('IndependentPanel.html') }
  t.mock.method(Browser.runtime, 'sendMessage', (message) =>
    handleLocalSessionMessage(message.data, sender),
  )
  t.mock.method(console, 'error', () => {})
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ sessions: [original, other] })
  const restore = runLocalSessionOperation('importLocalData', [{ sessions: [original, other] }])
  const staleDelete = deleteSessionClient(original.sessionId)
  await restore
  await assert.rejects(staleDelete, /Could not access local conversations/)
  const [restored] = await getSessions()
  assert.equal(restored.sessionId, original.sessionId)
  const remaining = await deleteSessionClient(restored.sessionId, restored.localSessionImportId)
  assert.deepEqual(
    remaining.map((row) => row.sessionId),
    [other.sessionId],
  )
})

test('staged backup import sends only a storage key and consumes it', async (t) => {
  const original = initSession({ sessionName: 'Restored' })
  const backup = { sessions: [original] }
  const sender = { id: Browser.runtime.id, url: Browser.runtime.getURL('popup.html') }
  let key
  const sendMessage = t.mock.method(Browser.runtime, 'sendMessage', async (message) => {
    key = message.data.args[0]
    assert.match(key, /^localSessionImport:\d+:[0-9a-f-]{36}$/i)
    assert.deepEqual(message, {
      type: 'LOCAL_SESSION',
      data: { operation: 'importStagedLocalData', args: [key] },
    })
    assert.deepEqual(globalThis.__TEST_BROWSER_SHIM__.getStorage()[key], backup)
    return handleLocalSessionMessage(message.data, sender)
  })
  assert.equal(await importLocalDataClient(backup), null)
  assert.equal(sendMessage.mock.callCount(), 1)
  const stored = globalThis.__TEST_BROWSER_SHIM__.getStorage()
  assert.equal(stored.sessions[0].sessionId, original.sessionId)
  assert.match(stored.sessions[0].localSessionImportId, UUID_RE)
  assert.equal(Object.hasOwn(stored, key), false)
})

test('background cleanup removes abandoned staging keys without removing a fresh import or guard', async () => {
  const uuid = '00000000-0000-4000-8000-000000000000'
  const expired = 'localSessionImport:' + (Date.now() - 2 * 60 * 60 * 1000) + ':' + uuid
  const fresh = 'localSessionImport:' + Date.now() + ':' + uuid
  const legacy = 'localSessionImport:' + uuid
  const guard = 'geminiWebContinuation:current'
  globalThis.__TEST_BROWSER_SHIM__.setStorage({
    [expired]: { apiKey: 'expired' },
    [legacy]: { apiKey: 'legacy' },
    [fresh]: { apiKey: 'fresh' },
    [guard]: { pending: true },
    themeMode: 'dark',
  })
  await cleanupAbandonedStagedImports()
  const stored = globalThis.__TEST_BROWSER_SHIM__.getStorage()
  assert.equal(Object.hasOwn(stored, expired), false)
  assert.equal(Object.hasOwn(stored, legacy), false)
  assert.deepEqual(stored[fresh], { apiKey: 'fresh' })
  assert.deepEqual(stored[guard], { pending: true })
  assert.equal(stored.themeMode, 'dark')
})

test('partial import reports that data was written when legacy cleanup fails', async (t) => {
  t.mock.method(Browser.storage.local, 'remove', async () => {
    throw new Error('cleanup failed')
  })
  t.mock.method(console, 'warn', () => {})
  const result = await runLocalSessionOperation('importLocalData', [{ anthropicApiKey: 'new-key' }])
  assert.deepEqual(result, { cleanupFailed: true })
  assert.equal(globalThis.__TEST_BROWSER_SHIM__.getStorage().anthropicApiKey, 'new-key')
})

test('create session client rejects an acknowledged ID no longer present in storage', async (t) => {
  const other = initSession()
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ sessions: [other] })
  t.mock.method(Browser.runtime, 'sendMessage', async () => ({ ok: true, value: 'removed' }))
  await assert.rejects(createSessionClient(), /Could not access local conversations/)
  assert.deepEqual(globalThis.__TEST_BROWSER_SHIM__.getStorage().sessions, [other])
})

test('staged import and cleanup share a single expiry cutoff', async (t) => {
  const original = initSession({ sessionName: 'Before cutoff' })
  const now = 1700000000000
  const age = 60 * 60 * 1000
  const key = 'localSessionImport:' + (now - age + 1) + ':00000000-0000-4000-8000-000000000000'
  const expired = 'localSessionImport:' + (now - age) + ':10000000-0000-4000-8000-000000000000'
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ [key]: { sessions: [original] }, [expired]: {} })
  let calls = 0
  t.mock.method(Date, 'now', () => now + calls++)
  assert.equal(await runLocalSessionOperation('importStagedLocalData', [key]), null)
  const stored = globalThis.__TEST_BROWSER_SHIM__.getStorage()
  assert.equal(stored.sessions[0].sessionId, original.sessionId)
  assert.equal(Object.hasOwn(stored, key), false)
  assert.equal(Object.hasOwn(stored, expired), false)
})

test('queued mode-list edits use the committed provider migration rather than the rendered list', async () => {
  const { config, sourceId, overrideId, intent } = await providerOverrideFixture()
  const other = modelNameToApiMode('chatgptApi4oMini')
  await runLocalSessionOperation('savePopupConfig', [
    {
      customApiModes: [...config.customApiModes, other],
    },
  ])
  const before = await getUserConfig()
  const rows = getApiModesFromConfig(before)
  const index = rows.findIndex((row) => row.itemName === 'chatgptApi4oMini')
  assert.notEqual(index, -1)
  assert.ok(rows.some((row) => row.providerId === overrideId))
  const [, patch] = await Promise.all([
    runLocalSessionOperation('commitProviderOverride', [intent]),
    runLocalSessionOperation('savePopupConfig', [
      {},
      {},
      { kind: 'toggle', rows, index, active: false },
    ]),
  ])
  const stored = globalThis.__TEST_BROWSER_SHIM__.getStorage()
  assert.equal(patch.customApiModes.find((row) => row.customName === 'Mode').providerId, sourceId)
  assert.equal(stored.customApiModes.find((row) => row.customName === 'Mode').providerId, sourceId)
  assert.equal(
    stored.customApiModes.find((row) => row.itemName === 'chatgptApi4oMini').active,
    false,
  )
  assert.equal(stored.sessions[0].apiMode.providerId, sourceId)
  await assert.rejects(
    runLocalSessionOperation('savePopupConfig', [
      { providerSecrets: { ...before.providerSecrets, other: 'new-key' } },
      { providerSecrets: before.providerSecrets },
    ]),
    /Settings changed before commit/,
  )
  assert.equal(globalThis.__TEST_BROWSER_SHIM__.getStorage().providerSecrets[overrideId], undefined)
})

test('popup writes ignore provider key order but reject a changed secret', async () => {
  const expected = { providerSecrets: { openai: 'first', deepseek: 'second' } }
  globalThis.__TEST_BROWSER_SHIM__.setStorage({
    providerSecrets: { deepseek: 'second', openai: 'first' },
  })
  const update = { providerSecrets: { ...expected.providerSecrets, deepseek: 'changed' } }
  await runLocalSessionOperation('savePopupConfig', [update, expected])
  await assert.rejects(
    runLocalSessionOperation('savePopupConfig', [expected, expected]),
    /Settings changed before commit/,
  )
  assert.deepEqual(
    globalThis.__TEST_BROWSER_SHIM__.getStorage().providerSecrets,
    update.providerSecrets,
  )
})

test('session update sends a compact revision and acknowledges the queued write before a later save', async (t) => {
  const original = initSession({
    conversationRecords: [{ question: 'Q0', answer: 'A'.repeat(4096) }],
  })
  const next = {
    ...original,
    conversationRecords: [...original.conversationRecords, { question: 'Q1', answer: 'A1' }],
  }
  const later = {
    ...next,
    conversationRecords: [...next.conversationRecords, { question: 'Q2', answer: 'A2' }],
  }
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ sessions: [original] })
  const sender = { id: Browser.runtime.id, url: Browser.runtime.getURL('IndependentPanel.html') }
  const revision = getSessionContentRevision(original)
  const send = t.mock.method(Browser.runtime, 'sendMessage', async (message) => {
    assert.equal(message.data.operation, 'updateSession')
    assert.match(message.data.args[2], /^[a-f0-9]{64}$/)
    assert.ok(message.data.args[2].length < revision.length)
    const response = await handleLocalSessionMessage(message.data, sender)
    assert.equal(response.value.matches, true)
    assert.equal(Object.hasOwn(response.value, 'conversationRecords'), false)
    await runLocalSessionOperation('updateSession', [later, null, getSessionContentRevision(next)])
    return response
  })
  const result = await updateSessionClient(next, null, revision)
  assert.equal(send.mock.callCount(), 1)
  assert.equal(result.receipt.matches, true)
  assert.deepEqual(result.currentSessions[0].conversationRecords, later.conversationRecords)
  assert.deepEqual(
    globalThis.__TEST_BROWSER_SHIM__.getStorage().sessions[0].conversationRecords,
    later.conversationRecords,
  )
})

test('a failed list refresh does not erase an acknowledged session write', async (t) => {
  const original = initSession()
  const next = { ...original, conversationRecords: [{ question: 'Q1', answer: 'A1' }] }
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ sessions: [original] })
  const sender = { id: Browser.runtime.id, url: Browser.runtime.getURL('IndependentPanel.html') }
  const get = Browser.storage.local.get.bind(Browser.storage.local)
  let acknowledged = false
  t.mock.method(Browser.storage.local, 'get', async (...args) => {
    if (acknowledged) throw new Error('read failed')
    return get(...args)
  })
  t.mock.method(console, 'warn', () => {})
  t.mock.method(Browser.runtime, 'sendMessage', async (message) => {
    const response = await handleLocalSessionMessage(message.data, sender)
    acknowledged = true
    return response
  })
  const result = await updateSessionClient(next, null, getSessionContentRevision(original))
  assert.equal(result.receipt.matches, true)
  assert.equal(result.currentSessions, null)
  assert.deepEqual(
    globalThis.__TEST_BROWSER_SHIM__.getStorage().sessions[0].conversationRecords,
    next.conversationRecords,
  )
})

test('hashed stale revisions still reject changes rather than replacing newer history', async (t) => {
  const original = initSession()
  const newer = { ...original, conversationRecords: [{ question: 'Newer', answer: 'A' }] }
  const stale = { ...original, conversationRecords: [{ question: 'Stale', answer: 'B' }] }
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ sessions: [newer] })
  const sender = { id: Browser.runtime.id, url: Browser.runtime.getURL('IndependentPanel.html') }
  t.mock.method(Browser.runtime, 'sendMessage', (message) =>
    handleLocalSessionMessage(message.data, sender),
  )
  const result = await updateSessionClient(stale, null, getSessionContentRevision(original))
  assert.equal(result.receipt.matches, false)
  assert.deepEqual(result.currentSessions, [newer])
  assert.deepEqual(globalThis.__TEST_BROWSER_SHIM__.getStorage().sessions, [newer])
})

test('a stale save acknowledges identical content only with the reconciled selection', async (t) => {
  const sender = { id: Browser.runtime.id, url: Browser.runtime.getURL('IndependentPanel.html') }
  t.mock.method(Browser.runtime, 'sendMessage', (message) =>
    handleLocalSessionMessage(message.data, sender),
  )
  const mode = { groupName: 'customApiModelKeys', itemName: 'customModel', providerId: 'source' }
  const original = { ...initSession(), apiMode: mode, modelName: 'customModel' }
  const revision = getSessionContentRevision(original)
  const next = { ...original, conversationRecords: [{ question: 'Q', answer: 'A' }] }
  const migrated = { ...next, apiMode: { ...mode, providerId: 'override' } }
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ sessions: [migrated] })
  const retry = await updateSessionClient(next, mode, revision)
  assert.equal(retry.receipt.matches, true)
  assert.deepEqual(retry.receipt.apiMode, migrated.apiMode)
  for (const change of [{ apiMode: { ...mode, providerId: 'other' } }, { modelName: 'other' }]) {
    const rejected = await updateSessionClient({ ...next, ...change }, mode, revision)
    assert.equal(rejected.receipt.matches, false)
  }
  assert.deepEqual(await getSessions(), [migrated])
})

test('a queued provider override cannot revert a newer committed model selection', async () => {
  const { intent, overrideId } = await providerOverrideFixture()
  const selection = { modelName: 'customModel', apiMode: null }
  const [selected, rejected] = await Promise.allSettled([
    runLocalSessionOperation('savePopupConfig', [selection]),
    runLocalSessionOperation('commitProviderOverride', [intent]),
  ])
  assert.equal(selected.status, 'fulfilled')
  assert.equal(rejected.status, 'rejected')
  assert.match(rejected.reason.message, /Provider selection changed/)
  const stored = globalThis.__TEST_BROWSER_SHIM__.getStorage()
  assert.equal(stored.apiMode, null)
  assert.equal(stored.sessions[0].apiMode.providerId, overrideId)
})

test('a stale mode edit cannot recreate a binding removed by a queued provider override', async () => {
  const { config, sourceId, overrideId, intent } = await providerOverrideFixture()
  const rows = getApiModesFromConfig(config)
  const replacement = {
    ...rows.find((row) => row.providerId === overrideId),
    customName: 'Stale new mode',
  }
  const [committed, rejected] = await Promise.allSettled([
    runLocalSessionOperation('commitProviderOverride', [intent]),
    runLocalSessionOperation('savePopupConfig', [
      {},
      {},
      { kind: 'add', rows, index: -1, replacement },
    ]),
  ])
  assert.equal(committed.status, 'fulfilled')
  assert.equal(rejected.status, 'rejected')
  assert.match(rejected.reason.message, /Provider selection changed/)
  const stored = globalThis.__TEST_BROWSER_SHIM__.getStorage()
  assert.ok(!stored.customOpenAIProviders.some((provider) => provider.id === overrideId))
  assert.ok(!stored.customApiModes.some((mode) => mode.customName === replacement.customName))
  const result = await runLocalSessionOperation('savePopupConfig', [
    {},
    {},
    { kind: 'add', rows, index: -1, replacement: { ...replacement, providerId: sourceId } },
  ])
  assert.ok(result.customApiModes.some((mode) => mode.customName === replacement.customName))
})

test('stored request context does not migrate unrelated conversations or initialize missing ones', async () => {
  const original = initSession({ sessionName: 'Selected' })
  const legacy = { ...initSession({ sessionName: 'Legacy' }), modelName: 'chatgptApi35' }
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ sessions: [original, legacy] })
  const context = await resolveStoredProviderMode(original, null)
  assert.deepEqual(context.apiMode, original.apiMode)
  assert.deepEqual(globalThis.__TEST_BROWSER_SHIM__.getStorage().sessions, [original, legacy])
  globalThis.__TEST_BROWSER_SHIM__.setStorage({ sessions: [] })
  await assert.rejects(resolveStoredProviderMode(original, null), /Reopen it/)
  assert.deepEqual(globalThis.__TEST_BROWSER_SHIM__.getStorage().sessions, [])
})
