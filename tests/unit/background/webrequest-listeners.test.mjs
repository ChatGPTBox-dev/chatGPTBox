import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  claudeHeaderRewrites,
  registerBlockingHeaderListeners,
} from '../../../src/background/webrequest-listeners.mjs'

const readSrcJson = (relativePath) =>
  JSON.parse(readFileSync(new URL(relativePath, import.meta.url), 'utf8'))

const createRecordingWebRequest = () => {
  const registrations = []
  return {
    registrations,
    webRequest: {
      onBeforeSendHeaders: {
        addListener: (listener, filter, extraInfoSpec) => {
          registrations.push({ listener, filter, extraInfoSpec })
        },
      },
    },
  }
}

const registerManifestV2Listeners = () => {
  const { registrations, webRequest } = createRecordingWebRequest()
  const count = registerBlockingHeaderListeners(webRequest, 2)
  return { registrations, count }
}

const headerValue = (headers, name) =>
  headers.find((header) => header?.name?.toLowerCase() === name)?.value

const hostFromUrlPattern = (pattern) => pattern.match(/^[a-z]+:\/\/([^/]+)/i)[1]

test('registerBlockingHeaderListeners registers nothing on manifest v3 and above', () => {
  for (const manifestVersion of [3, 4]) {
    const { registrations, webRequest } = createRecordingWebRequest()
    const count = registerBlockingHeaderListeners(webRequest, manifestVersion)
    assert.equal(count, 0)
    assert.equal(registrations.length, 0)
  }
})

test('registerBlockingHeaderListeners registers nothing without the webRequest API', () => {
  for (const webRequest of [undefined, null, {}, { onBeforeSendHeaders: {} }]) {
    assert.equal(registerBlockingHeaderListeners(webRequest, 2), 0)
  }
})

test('registerBlockingHeaderListeners only registers the Claude listener on manifest v2', () => {
  const { registrations, count } = registerManifestV2Listeners()
  assert.equal(count, registrations.length)
  assert.equal(count, 1)

  for (const registration of registrations) {
    assert.deepEqual(registration.extraInfoSpec, ['requestHeaders', 'blocking'])
    // Chromium hides Origin/Referer unless `extraHeaders` is requested, but
    // Firefox throws on that value and manifest v2 is served to Firefox (and
    // to Safari via the Firefox build), so it must stay out.
    assert.equal(registration.extraInfoSpec.includes('extraHeaders'), false)
  }
  assert.deepEqual(registrations[0].filter, {
    urls: ['https://claude.ai/*'],
    types: ['xmlhttprequest'],
  })
})

test('Claude listener rewrites existing origin and referer headers', (t) => {
  const consoleError = t.mock.method(console, 'error', () => {})
  const { registrations } = registerManifestV2Listeners()

  const consoleDebug = t.mock.method(console, 'debug', () => {})
  const headers = [
    { name: 'Origin', value: 'https://example.com' },
    { name: 'referer', value: 'https://example.com/page' },
    { name: 'Accept', value: '*/*' },
  ]
  const result = registrations[0].listener({
    url: 'https://claude.ai/',
    requestHeaders: headers,
  })

  assert.equal(headerValue(result.requestHeaders, 'origin'), claudeHeaderRewrites.origin)
  assert.equal(headerValue(result.requestHeaders, 'referer'), claudeHeaderRewrites.referer)
  assert.equal(headerValue(result.requestHeaders, 'accept'), '*/*')
  assert.equal(consoleDebug.mock.callCount(), 0)
  assert.equal(consoleError.mock.callCount(), 0)
})

test('listeners neither touch nor add headers the request does not have', (t) => {
  const consoleError = t.mock.method(console, 'error', () => {})
  const { registrations } = registerManifestV2Listeners()

  // Documented difference: the manifest v3 DNR rules use `set`, which also adds
  // Origin/Referer when the request has none, while these manifest v2 listeners
  // only replace existing headers. Only the manifest v2 side is asserted here,
  // because the v3 side is enforced declaratively by rules.json.
  for (const registration of registrations) {
    const headers = [{ name: 'Accept', value: '*/*' }]
    const result = registration.listener({ url: 'https://example.com/', requestHeaders: headers })
    // Nothing was rewritten, so no header set is handed back at all.
    assert.equal(result, undefined)
    assert.deepEqual(headers, [{ name: 'Accept', value: '*/*' }])
  }
  assert.equal(consoleError.mock.callCount(), 0)
})

test('a listener called without details reports no modification', (t) => {
  const consoleError = t.mock.method(console, 'error', () => {})
  const { registrations } = registerManifestV2Listeners()

  for (const registration of registrations) {
    assert.equal(registration.listener(), undefined)
  }
  assert.equal(consoleError.mock.callCount(), 0)
})

test('a partial rewrite is discarded when a later header cannot be written', (t) => {
  t.mock.method(console, 'error', () => {})
  const { registrations } = registerManifestV2Listeners()

  const headers = [
    { name: 'Origin', value: 'https://example.com' },
    Object.freeze({ name: 'Referer', value: 'https://example.com/page' }),
  ]
  const result = registrations[0].listener({
    url: 'https://claude.ai/',
    requestHeaders: headers,
  })
  // The rewrite happens in place, so the first header is already changed when
  // the second one throws. Returning nothing is what makes the browser keep
  // its own copy of the original header set instead of the partial one.
  assert.equal(result, undefined)
  assert.equal(headers[0].value, claudeHeaderRewrites.origin)
  assert.equal(headers[1].value, 'https://example.com/page')
})

test('listeners report no modification when requestHeaders is missing', (t) => {
  const consoleError = t.mock.method(console, 'error', () => {})
  const { registrations } = registerManifestV2Listeners()

  for (const registration of registrations) {
    // Returning nothing means "leave the request unmodified", which is the
    // valid shape a blocking listener returns when it has no headers to
    // rewrite.
    assert.equal(registration.listener({ url: 'https://example.com/' }), undefined)
  }
  assert.equal(consoleError.mock.callCount(), 0)
})

test('listeners skip header entries without a name', (t) => {
  t.mock.method(console, 'error', () => {})
  const { registrations } = registerManifestV2Listeners()

  const result = registrations[0].listener({
    url: 'https://claude.ai/',
    requestHeaders: [null, { value: 'orphan' }, { name: 'Origin', value: 'https://example.com' }],
  })
  assert.deepEqual(result.requestHeaders, [
    null,
    { value: 'orphan' },
    { name: 'Origin', value: claudeHeaderRewrites.origin },
  ])
})

test('listeners report no modification when rewriting throws', (t) => {
  const consoleError = t.mock.method(console, 'error', () => {})
  const { registrations } = registerManifestV2Listeners()

  for (const registration of registrations) {
    // A frozen header makes the in-place value assignment throw.
    const result = registration.listener({
      url: 'https://example.com/failing-rewrite',
      requestHeaders: [Object.freeze({ name: 'Origin', value: 'https://header-value.example' })],
    })
    assert.equal(result, undefined, 'a failed rewrite must leave the request untouched')
  }

  assert.equal(consoleError.mock.callCount(), registrations.length)
  for (const call of consoleError.mock.calls) {
    // String(argument) as well as JSON.stringify, because a value that only
    // reaches the log through an Error message would serialize as {}.
    const logged = call.arguments
      .map((argument) => `${JSON.stringify(argument)}${String(argument)}`)
      .join(' ')
    assert.ok(
      logged.includes('https://example.com/failing-rewrite'),
      'the request URL should be logged',
    )
    assert.equal(
      logged.includes('https://header-value.example'),
      false,
      'header values must not be logged',
    )
  }
})

test('manifest v2 relies on blocking listeners and manifest v3 on the DNR ruleset', () => {
  const manifestV2 = readSrcJson('../../../src/manifest.v2.json')
  const manifestV3 = readSrcJson('../../../src/manifest.json')

  assert.equal(manifestV2.manifest_version, 2)
  assert.ok(manifestV2.permissions.includes('webRequest'))
  assert.ok(manifestV2.permissions.includes('webRequestBlocking'))
  assert.equal(manifestV2.declarative_net_request, undefined)
  assert.equal(manifestV2.permissions.includes('wss://*.bing.com/*'), false)
  assert.ok(manifestV2.permissions.includes('https://*.bing.com/'))

  assert.equal(manifestV3.manifest_version, 3)
  // Without `webRequestBlocking` a manifest v3 listener could never rewrite a
  // header, which is the premise for skipping the JS listeners there, and
  // without a declarativeNetRequest permission the ruleset below would be inert.
  assert.equal(manifestV3.permissions.includes('webRequestBlocking'), false)
  assert.ok(
    manifestV3.permissions.some((permission) =>
      ['declarativeNetRequest', 'declarativeNetRequestWithHostAccess'].includes(permission),
    ),
  )
  const rulesets = manifestV3.declarative_net_request?.rule_resources ?? []
  assert.deepEqual(
    rulesets.map((ruleResource) => ruleResource.path),
    ['rules.json'],
  )
  assert.ok(rulesets.every((ruleResource) => ruleResource.enabled))
})

test('declarative rules no longer rewrite Bing requests', () => {
  const rules = readSrcJson('../../../src/rules.json')
  assert.equal(
    rules.some((rule) => rule.id === 1),
    false,
  )
  for (const rule of rules) {
    for (const domain of rule.condition.requestDomains ?? []) {
      assert.doesNotMatch(domain, /(^|\.)bing\.com$/i)
    }
  }
})

test('declarative rule 3 matches the manifest v2 Claude rewrite', () => {
  const rules = readSrcJson('../../../src/rules.json')
  const { registrations } = registerManifestV2Listeners()
  const claudeRule = rules.find((rule) => rule.id === 3)
  assert.ok(claudeRule)
  const { filter } = registrations[0]
  // Exact equality guards against additional conditions narrowing DNR coverage.
  assert.deepEqual(claudeRule.condition, {
    requestDomains: filter.urls.map(hostFromUrlPattern),
    resourceTypes: filter.types,
  })
  assert.equal(claudeRule.action.type, 'modifyHeaders')
  assert.deepEqual(
    claudeRule.action.requestHeaders,
    Object.entries(claudeHeaderRewrites).map(([header, value]) => ({
      header,
      operation: 'set',
      value,
    })),
  )
})

test('the background entry point routes header rewrites through the gated helper', () => {
  const backgroundSource = readFileSync(
    new URL('../../../src/background/index.mjs', import.meta.url),
    'utf8',
  )

  // Keep registration in the version-gated helper and pass the active version.
  assert.equal(backgroundSource.includes('Browser.webRequest.onBeforeSendHeaders'), false)
  const registrationPattern = new RegExp(
    String.raw`registerBlockingHeaderListeners\(\s*Browser\.webRequest,\s*` +
      String.raw`Browser\.runtime\.getManifest\(\)\.manifest_version,?\s*\)`,
  )
  assert.match(backgroundSource, registrationPattern)
})
