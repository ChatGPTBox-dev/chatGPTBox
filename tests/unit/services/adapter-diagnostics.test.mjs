import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { createAdapterDiagnostics } from '../../../src/services/apis/shared.mjs'

function captureConsole() {
  const original = {
    debug: console.debug,
    info: console.info,
    warn: console.warn,
    error: console.error,
  }
  const calls = []
  for (const level of ['debug', 'info', 'warn', 'error']) {
    console[level] = (...args) => calls.push({ level, args })
  }
  return {
    calls,
    restore() {
      Object.assign(console, original)
    },
  }
}

test('default adapter diagnostics never forward payloads and stay silent for debug/info', () => {
  const captured = captureConsole()
  try {
    const diagnostics = createAdapterDiagnostics({})
    diagnostics.debug('conversation history', { content: 'PRIVATE_PROMPT' })
    diagnostics.info('sse message', 'PRIVATE_TOKEN')
    diagnostics.warn('json error', new Error('PRIVATE_ERROR'))
    diagnostics.error('request failed', { url: 'https://host/?q=PRIVATE_QUERY' })
    const text = captured.calls.map((c) => c.args.join(' ')).join('\n')
    assert.ok(!text.includes('PRIVATE_'))
    assert.equal(captured.calls.length, 2)
    assert.ok(text.includes('[adapter] {"event":"adapter.warning"}'))
    assert.ok(text.includes('[adapter] {"event":"adapter.failure"}'))
    assert.ok(!text.includes('json error'))
    assert.ok(!text.includes('request failed'))
  } finally {
    captured.restore()
  }
})

test('injected diagnostics keep the first-string-only contract', () => {
  const seen = []
  const diagnostics = createAdapterDiagnostics({
    diagnostics: {
      debug: (...a) => seen.push(['debug', ...a]),
      warn: (...a) => seen.push(['warn', ...a]),
    },
  })
  diagnostics.debug('label', { secret: 'x' })
  diagnostics.warn({ notAString: true })
  diagnostics.error('ignored')
  assert.deepEqual(seen, [
    ['debug', 'label'],
    ['warn', 'adapter diagnostic'],
  ])
})

test('entry points contain no raw console calls', () => {
  for (const file of [
    'src/content-script/index.jsx',
    'src/background/index.mjs',
    'src/services/apis/shared.mjs',
  ]) {
    const src = readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8')
    assert.equal(/console\.(debug|info|log|warn|error)\(/.test(src), false, `${file} has console.*`)
  }
})
