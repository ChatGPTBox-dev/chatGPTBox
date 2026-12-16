/**
 * Dynamic declarativeNetRequest rules that rewrite provider request headers.
 *
 * Every rule is anchored to the extension's own initiator and to specific
 * provider endpoints, so ordinary web pages and other extensions keep their
 * original request headers. `src/rules.json` only holds a safe static
 * placeholder because the extension ID cannot be hard-coded there.
 */
const BING_ORIGIN = 'https://www.bing.com'
const BING_REFERER = 'https://www.bing.com/search?q=Bing+AI&showconv=1&FORM=hpcodx'

export const PROVIDER_REQUEST_RULE_IDS = [1001, 1002, 1003, 1004]
const LEGACY_STATIC_RULE_IDS = [1, 2, 3, 1011]

function modifyHeadersRule(
  id,
  { headerOrigin, headerReferer = headerOrigin, regexFilter, resourceTypes },
  extensionId,
) {
  return {
    id,
    priority: 1,
    action: {
      type: 'modifyHeaders',
      requestHeaders: [
        { operation: 'set', header: 'origin', value: headerOrigin },
        { operation: 'set', header: 'referer', value: headerReferer },
      ],
    },
    condition: {
      regexFilter,
      resourceTypes,
      initiatorDomains: [extensionId],
    },
  }
}

/**
 * @param {string} extensionId
 */
export function createProviderRequestRules(extensionId) {
  return [
    modifyHeadersRule(
      PROVIDER_REQUEST_RULE_IDS[0],
      {
        headerOrigin: BING_ORIGIN,
        headerReferer: BING_REFERER,
        regexFilter:
          '^https://www\\.bing\\.com/(turing/conversation(/create)?|images/create(/async)?)(?:\\?.*)?$',
        resourceTypes: ['xmlhttprequest'],
      },
      extensionId,
    ),
    modifyHeadersRule(
      PROVIDER_REQUEST_RULE_IDS[3],
      {
        headerOrigin: BING_ORIGIN,
        headerReferer: BING_REFERER,
        regexFilter: '^wss://sydney\\.bing\\.com/sydney/ChatHub(?:\\?.*)?$',
        resourceTypes: ['websocket'],
      },
      extensionId,
    ),
    modifyHeadersRule(
      PROVIDER_REQUEST_RULE_IDS[1],
      {
        headerOrigin: 'https://chatgpt.com',
        regexFilter: '^https://chatgpt\\.com/(backend-api/.*|api/auth/session(?:\\?.*)?)$',
        resourceTypes: ['xmlhttprequest'],
      },
      extensionId,
    ),
    modifyHeadersRule(
      PROVIDER_REQUEST_RULE_IDS[2],
      {
        headerOrigin: 'https://claude.ai',
        regexFilter: '^https://claude\\.ai/api/.*',
        resourceTypes: ['xmlhttprequest'],
      },
      extensionId,
    ),
  ]
}

function normalizeRule(rule) {
  return JSON.stringify({
    id: rule.id,
    priority: rule.priority ?? 1,
    action: {
      type: rule.action?.type,
      requestHeaders: (rule.action?.requestHeaders ?? [])
        .map((header) => ({
          operation: header.operation,
          header: header.header,
          value: header.value,
        }))
        .sort((a, b) => a.header.localeCompare(b.header)),
    },
    condition: {
      regexFilter: rule.condition?.regexFilter,
      resourceTypes: [...(rule.condition?.resourceTypes ?? [])].sort(),
      initiatorDomains: [...(rule.condition?.initiatorDomains ?? [])].sort(),
    },
  })
}

/**
 * Registers the provider header rules. The promise is shared so concurrent
 * callers and a retry after failure behave predictably.
 *
 * @param {{ declarativeNetRequest: object, runtime: object }} options
 */
export function createProviderRequestRuleRegistrar({ declarativeNetRequest, runtime }) {
  let registrationPromise = null

  async function register() {
    const currentRules = await declarativeNetRequest.getDynamicRules()
    const ownedIds = new Set(PROVIDER_REQUEST_RULE_IDS)
    const desiredRules = createProviderRequestRules(runtime.id)
    const desiredJson = desiredRules.map(normalizeRule).sort()
    const currentOwned = currentRules.filter((rule) => ownedIds.has(rule.id))
    const legacyRuleIds = currentRules
      .filter((rule) => LEGACY_STATIC_RULE_IDS.includes(rule.id))
      .map((rule) => rule.id)
    const unchanged =
      legacyRuleIds.length === 0 &&
      currentOwned.length === desiredRules.length &&
      JSON.stringify(currentOwned.map(normalizeRule).sort()) === JSON.stringify(desiredJson)
    if (unchanged) return
    await declarativeNetRequest.updateDynamicRules({
      addRules: desiredRules,
      removeRuleIds: [...currentOwned.map((rule) => rule.id), ...legacyRuleIds],
    })
  }

  return {
    ensureRegistered() {
      if (!registrationPromise) {
        registrationPromise = register().catch((error) => {
          registrationPromise = null
          throw error
        })
      }
      return registrationPromise
    },
  }
}
