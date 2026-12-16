import assert from 'node:assert/strict'
import test from 'node:test'

import {
  createDiagnosticLogger,
  sanitizeDiagnosticEntry,
} from '../../../src/utils/diagnostic-logger.mjs'

function captureConsole() {
  const original = {
    debug: console.debug,
    info: console.info,
    log: console.log,
    warn: console.warn,
    error: console.error,
  }
  const calls = []
  for (const level of ['debug', 'info', 'log', 'warn', 'error']) {
    console[level] = (...args) => calls.push({ level, args })
  }
  return {
    calls,
    restore() {
      Object.assign(console, original)
    },
  }
}

test('diagnostic logger drops debug, info and log by default', () => {
  const captured = captureConsole()
  try {
    const logger = createDiagnosticLogger('background')
    logger.debug('secret prompt', { prompt: 'private' })
    logger.info('secret prompt', { prompt: 'private' })
    logger.log('secret prompt', { prompt: 'private' })
    assert.equal(captured.calls.length, 0)
  } finally {
    captured.restore()
  }
})

test('diagnostic logger emits only fixed event labels and allowlisted numeric fields', () => {
  const captured = captureConsole()
  try {
    const logger = createDiagnosticLogger('background')
    logger.warn('fetch.rejected', { status: 403, url: 'https://user:pw@host/path?q=secret' })
    logger.error('port.disconnected', { error: new Error('token=abc') })
    assert.equal(captured.calls.length, 2)
    const [warn, error] = captured.calls
    assert.equal(warn.level, 'warn')
    assert.equal(error.level, 'error')
    const warnText = JSON.stringify(warn.args)
    const errorText = JSON.stringify(error.args)
    assert.ok(!warnText.includes('secret'))
    assert.ok(!warnText.includes('user:pw'))
    assert.ok(!errorText.includes('token=abc'))
    assert.ok(warnText.includes('fetch.rejected'))
    assert.ok(warnText.includes('403'))
    assert.ok(errorText.includes('port.disconnected'))
  } finally {
    captured.restore()
  }
})

test('diagnostic logger never throws on hostile inputs', () => {
  const captured = captureConsole()
  try {
    const logger = createDiagnosticLogger('background')
    const circular = { name: 'x' }
    circular.self = circular
    const throwingGetter = {}
    Object.defineProperty(throwingGetter, 'url', {
      enumerable: true,
      get() {
        throw new Error('getter secret')
      },
    })
    const element = {
      nodeType: 1,
      tagName: 'DIV',
      outerHTML: '<div>private</div>',
      ownerDocument: {},
    }
    logger.warn('dom.inspected', element)
    logger.error('circular.inspected', circular)
    logger.warn('getter.inspected', throwingGetter)
    logger.error('symbol.key', { [Symbol('secret')]: 'value', status: 500 })
    logger.warn('nested.dom', { target: element, status: 502 })
    logger.error('array.input', ['private', 1])
    logger.warn('null.input', null)
    logger.error('undefined.input', undefined)
    logger.warn('string.input', 'https://host/?token=abc')
    logger.error('error.input', new Error('password=hunter2'))
    const text = captured.calls.map((c) => c.args.join(' ')).join('\n')
    assert.ok(!text.includes('private'))
    assert.ok(!text.includes('hunter2'))
    assert.ok(!text.includes('token=abc'))
    assert.ok(!text.includes('getter secret'))
    assert.ok(!text.includes('outerHTML'))
  } finally {
    captured.restore()
  }
})

test('diagnostic logger keeps numeric fields and drops every string field', () => {
  const captured = captureConsole()
  try {
    const logger = createDiagnosticLogger('background')
    logger.warn('proxy.connected', {
      tabId: 7,
      code: 'SECRET_TOKEN',
      requestId: 'JWT_VALUE',
      operation: 'PROMPT_VALUE',
      message: 'raw message',
      selection: 'raw selection',
      url: 'https://host/',
      error: new Error('x'),
    })
    assert.equal(captured.calls.length, 1)
    const text = captured.calls[0].args.join(' ')
    assert.ok(text.includes('"tabId":7'))
    assert.ok(!text.includes('SECRET_TOKEN'))
    assert.ok(!text.includes('JWT_VALUE'))
    assert.ok(!text.includes('PROMPT_VALUE'))
    assert.ok(!text.includes('raw message'))
    assert.ok(!text.includes('raw selection'))
    assert.ok(!text.includes('https://host/'))
  } finally {
    captured.restore()
  }
})

test('sanitizeDiagnosticEntry allowlists fields and never serializes untrusted values', () => {
  const entry = sanitizeDiagnosticEntry({
    event: 'fetch.failed',
    status: 400,
    tabId: 3,
    code: 'SECRET_TOKEN',
    message: 'secret',
    url: 'https://host/?q=1',
    error: new Error('secret'),
    session: { modelName: 'x' },
  })
  assert.deepEqual(entry, { event: 'fetch.failed', status: 400, tabId: 3 })
  assert.deepEqual(sanitizeDiagnosticEntry('raw string'), {})
  assert.deepEqual(sanitizeDiagnosticEntry(null), {})
  assert.deepEqual(sanitizeDiagnosticEntry({ event: 'x'.repeat(200) }), {})
  assert.deepEqual(sanitizeDiagnosticEntry({ event: 'has spaces' }), {})
})

test('diagnostic logger only emits codes from an explicit allowlist', () => {
  const captured = captureConsole()
  try {
    const logger = createDiagnosticLogger('background', {
      allowedCodes: new Set(['KNOWN_SAFE_CODE']),
    })
    logger.warn('gateway.failed', { code: 'KNOWN_SAFE_CODE', httpStatus: 502 })
    logger.error('gateway.failed', { code: 'SECRET_TOKEN', httpStatus: 401 })
    const text = captured.calls.map((c) => c.args.join(' ')).join('\n')
    assert.ok(text.includes('"code":"KNOWN_SAFE_CODE"'))
    assert.ok(!text.includes('SECRET_TOKEN'))
    assert.ok(text.includes('"httpStatus":401'))
  } finally {
    captured.restore()
  }
})

test('diagnostic logger does not modify global console', () => {
  const before = {
    debug: console.debug,
    info: console.info,
    log: console.log,
    warn: console.warn,
    error: console.error,
  }
  createDiagnosticLogger('background').warn('x.y', { status: 1 })
  assert.equal(console.debug, before.debug)
  assert.equal(console.info, before.info)
  assert.equal(console.log, before.log)
  assert.equal(console.warn, before.warn)
  assert.equal(console.error, before.error)
})
