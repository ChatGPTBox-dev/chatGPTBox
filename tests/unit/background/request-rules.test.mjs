import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createProviderRequestRules,
  createProviderRequestRuleRegistrar,
  PROVIDER_REQUEST_RULE_IDS,
} from '../../../src/background/request-rules.mjs'

const EXTENSION_ID = 'abcdefghijklmnopqrstuvwxyz123456'

function createFakeDnr(initialRules = []) {
  const state = { dynamicRules: [...initialRules] }
  const updateCalls = []
  return {
    state,
    updateCalls,
    api: {
      async getDynamicRules() {
        return state.dynamicRules.map((rule) => structuredClone(rule))
      },
      async updateDynamicRules({ addRules = [], removeRuleIds = [] }) {
        updateCalls.push({
          addRules: structuredClone(addRules),
          removeRuleIds: [...removeRuleIds],
        })
        state.dynamicRules = [
          ...state.dynamicRules.filter((rule) => !removeRuleIds.includes(rule.id)),
          ...structuredClone(addRules),
        ]
      },
    },
  }
}

function createFakeRuntime() {
  return {
    id: EXTENSION_ID,
    onStartup: { addListener() {} },
    onInstalled: { addListener() {} },
  }
}

test('provider request rules are scoped to the extension initiator and exact provider endpoints', () => {
  const rules = createProviderRequestRules(EXTENSION_ID)
  assert.equal(rules.length, 4)
  const bingRule = rules.find(
    (rule) =>
      rule.condition.regexFilter.includes('bing') && rule.condition.regexFilter.includes('https'),
  )
  const chatgptRule = rules.find((rule) => rule.condition.regexFilter.includes('chatgpt'))
  const claudeRule = rules.find((rule) => rule.condition.regexFilter.includes('claude'))
  assert.ok(bingRule)
  assert.ok(chatgptRule)
  assert.ok(claudeRule)
  for (const rule of rules) {
    assert.deepEqual(rule.condition.initiatorDomains, [EXTENSION_ID])
    assert.ok(!('requestDomains' in rule.condition))
  }
  assert.match(
    'https://www.bing.com/turing/conversation/create',
    new RegExp(bingRule.condition.regexFilter),
  )
  assert.match(
    'https://chatgpt.com/backend-api/conversation',
    new RegExp(chatgptRule.condition.regexFilter),
  )
  assert.match('https://claude.ai/api/organizations', new RegExp(claudeRule.condition.regexFilter))
})

test('Bing websocket upgrade requests are in scope only for the extension initiator', () => {
  const rules = createProviderRequestRules(EXTENSION_ID)
  const bingRule = rules.find((rule) => rule.condition.regexFilter.startsWith('^wss'))
  assert.ok(bingRule.condition.resourceTypes.includes('websocket'))
  assert.match(
    'wss://sydney.bing.com/sydney/ChatHub?sec_access_token=secret',
    new RegExp(bingRule.condition.regexFilter),
  )
  assert.ok(bingRule.condition.regexFilter.startsWith('^'))
})

test('normal web pages and other extensions never match provider request rules', () => {
  const rules = createProviderRequestRules(EXTENSION_ID)
  for (const rule of rules) {
    assert.deepEqual(rule.condition.initiatorDomains, [EXTENSION_ID])
    for (const initiator of [
      'https://evil.example',
      'https://unrelated.example',
      'chrome-extension://otherext123/',
    ]) {
      assert.ok(!initiatorMatches(rule.condition, initiator))
    }
  }
  const chatgptRule = rules.find((rule) => rule.condition.regexFilter.includes('chatgpt'))
  const bingHttpRule = rules.find((rule) => rule.condition.regexFilter.includes('https'))
  const claudeRule = rules.find((rule) => rule.condition.regexFilter.includes('claude'))
  for (const url of [
    'https://chatgpt.com.evil.example/backend-api/conversation',
    'https://chatgpt.com/backend-apiX/conversation',
  ]) {
    assert.doesNotMatch(url, new RegExp(chatgptRule.condition.regexFilter))
  }
  for (const url of [
    'https://www.bing.com.evil.example/turing/conversation/create',
    'https://www.bing.com/turing/conversationevil',
    'https://www.bing.com/turing/conversation/createevil',
  ]) {
    assert.doesNotMatch(url, new RegExp(bingHttpRule.condition.regexFilter))
  }
  assert.doesNotMatch(
    'wss://sydney.bing.com/sydney/ChatHubEvil',
    new RegExp(
      rules.find((rule) => rule.condition.regexFilter.startsWith('^wss')).condition.regexFilter,
    ),
  )
  assert.doesNotMatch(
    'https://claude.ai.evil.example/api/append',
    new RegExp(claudeRule.condition.regexFilter),
  )
})

function initiatorMatches(condition, initiator) {
  const host = initiator.split('://')[1]?.split('/')[0]
  return host === condition.initiatorDomains[0]
}

test('rule ids are stable and do not collide with unrelated dynamic rules', () => {
  const rules = createProviderRequestRules(EXTENSION_ID)
  assert.deepEqual(
    rules.map((rule) => rule.id),
    [1001, 1004, 1002, 1003],
  )
})

test('dynamic rule registration is idempotent and removes stale provider rules', async () => {
  const dnr = createFakeDnr([
    { id: PROVIDER_REQUEST_RULE_IDS[0], tag: 'stale' },
    { id: PROVIDER_REQUEST_RULE_IDS[1], tag: 'stale' },
  ])
  const registrar = createProviderRequestRuleRegistrar({
    declarativeNetRequest: dnr.api,
    runtime: createFakeRuntime(),
  })
  const first = registrar.ensureRegistered()
  const second = registrar.ensureRegistered()
  assert.equal(first, second, 'concurrent ensure calls share one registration')
  await Promise.all([first, second])
  const providerRules = dnr.state.dynamicRules.filter((rule) =>
    PROVIDER_REQUEST_RULE_IDS.includes(rule.id),
  )
  assert.equal(providerRules.length, 4)
  assert.equal(dnr.updateCalls.length, 1)
})

test('legacy static rule ids and superseded WS id 1011 are removed and unrelated dynamic rules are preserved', async () => {
  const dnr = createFakeDnr([
    { id: 77, tag: 'unrelated' },
    { id: 1011, tag: 'old-ws' },
    { id: 1, tag: 'legacy-static' },
    { id: 2, tag: 'legacy-static' },
    { id: 3, tag: 'legacy-static' },
  ])
  const registrar = createProviderRequestRuleRegistrar({
    declarativeNetRequest: dnr.api,
    runtime: createFakeRuntime(),
  })
  await registrar.ensureRegistered()
  assert.ok(dnr.state.dynamicRules.some((rule) => rule.id === 77 && rule.tag === 'unrelated'))
  assert.ok(!dnr.state.dynamicRules.some((rule) => rule.tag === 'legacy-static'))
  assert.ok(!dnr.state.dynamicRules.some((rule) => rule.id === 1011))
  assert.equal(
    dnr.state.dynamicRules.filter((rule) => PROVIDER_REQUEST_RULE_IDS.includes(rule.id)).length,
    4,
  )
})

test('registration failure rejects dependent requests instead of falling back to unsafe rules', async () => {
  const dnr = createFakeDnr()
  dnr.api.updateDynamicRules = async () => {
    throw new Error('boom')
  }
  const registrar = createProviderRequestRuleRegistrar({
    declarativeNetRequest: dnr.api,
    runtime: createFakeRuntime(),
  })
  await assert.rejects(registrar.ensureRegistered())
  assert.equal(dnr.state.dynamicRules.length, 0)
})

test('a second registrar instance on service worker restart is a no-op', async () => {
  const dnr = createFakeDnr()
  const first = createProviderRequestRuleRegistrar({
    declarativeNetRequest: dnr.api,
    runtime: createFakeRuntime(),
  })
  await first.ensureRegistered()
  const updatesAfterFirst = dnr.updateCalls.length
  const restarted = createProviderRequestRuleRegistrar({
    declarativeNetRequest: dnr.api,
    runtime: createFakeRuntime(),
  })
  await restarted.ensureRegistered()
  assert.equal(dnr.updateCalls.length, updatesAfterFirst)
  assert.equal(dnr.state.dynamicRules.length, 4)
})

test('failed registration can be retried', async () => {
  const dnr = createFakeDnr()
  let shouldFail = true
  dnr.api.updateDynamicRules = async ({ addRules = [], removeRuleIds = [] }) => {
    if (shouldFail) throw new Error('boom')
    dnr.state.dynamicRules = [
      ...dnr.state.dynamicRules.filter((rule) => !removeRuleIds.includes(rule.id)),
      ...structuredClone(addRules),
    ]
  }
  const registrar = createProviderRequestRuleRegistrar({
    declarativeNetRequest: dnr.api,
    runtime: createFakeRuntime(),
  })
  await assert.rejects(registrar.ensureRegistered())
  shouldFail = false
  await registrar.ensureRegistered()
  assert.equal(dnr.state.dynamicRules.length, 4)
})
