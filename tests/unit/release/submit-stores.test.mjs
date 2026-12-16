import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildPublishExtensionArgs,
  findMissingArtifacts,
  findMissingEnv,
  parseArgs,
} from '../../../scripts/submit-stores.mjs'

test('parseArgs detects dry run', () => {
  assert.deepEqual(parseArgs(['--dry-run']), { dryRun: true })
  assert.deepEqual(parseArgs([]), { dryRun: false })
})

test('findMissingEnv reports all required secrets', () => {
  const missing = findMissingEnv({})
  assert.deepEqual(missing, [
    'CHROME_EXTENSION_ID',
    'CHROME_CLIENT_ID',
    'CHROME_CLIENT_SECRET',
    'CHROME_REFRESH_TOKEN',
    'EDGE_PRODUCT_ID',
    'EDGE_CLIENT_ID',
    'EDGE_API_KEY',
  ])
})

test('findMissingEnv accepts required secrets', () => {
  const env = {
    CHROME_EXTENSION_ID: 'chrome-id',
    CHROME_CLIENT_ID: 'chrome-client',
    CHROME_CLIENT_SECRET: 'chrome-secret',
    CHROME_REFRESH_TOKEN: 'chrome-refresh',
    EDGE_PRODUCT_ID: 'edge-product',
    EDGE_CLIENT_ID: 'edge-client',
    EDGE_API_KEY: 'edge-key',
  }

  assert.deepEqual(findMissingEnv(env), [])
})

test('findMissingEnv treats whitespace-only secrets as missing', () => {
  const env = {
    CHROME_EXTENSION_ID: 'chrome-id',
    CHROME_CLIENT_ID: 'chrome-client',
    CHROME_CLIENT_SECRET: '   ',
    CHROME_REFRESH_TOKEN: 'chrome-refresh',
    EDGE_PRODUCT_ID: 'edge-product',
    EDGE_CLIENT_ID: 'edge-client',
    EDGE_API_KEY: '   ',
  }

  assert.deepEqual(findMissingEnv(env), ['CHROME_CLIENT_SECRET', 'EDGE_API_KEY'])
})

test('findMissingArtifacts reports missing artifacts', async () => {
  const missing = await findMissingArtifacts({ exists: async () => false })
  assert.deepEqual(missing, ['build/chromium.zip'])

  const present = await findMissingArtifacts({
    exists: async (file) => file === 'build/chromium.zip',
  })
  assert.deepEqual(present, [])
})

test('buildPublishExtensionArgs includes Chrome and Edge stores and dry run', () => {
  const args = buildPublishExtensionArgs({ dryRun: true })

  assert.deepEqual(args, [
    '--dry-run',
    '--chrome-zip',
    'build/chromium.zip',
    '--edge-zip',
    'build/chromium.zip',
  ])
})
