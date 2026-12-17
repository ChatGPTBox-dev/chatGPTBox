import assert from 'node:assert/strict'
import test from 'node:test'
import {
  assertStoreSubmissionAllowed,
  buildPublishExtensionArgs,
  findMissingArtifacts,
  findMissingEnv,
  parseArgs,
  submitStores,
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

test('store submission allows dry runs without an opt-in', () => {
  assert.doesNotThrow(() => assertStoreSubmissionAllowed({ dryRun: true, env: {} }))
})

test('real store submission requires explicit LumoPage opt-in', () => {
  assert.throws(
    () => assertStoreSubmissionAllowed({ dryRun: false, env: {} }),
    /Real store submission is disabled for LumoPage/,
  )
  assert.doesNotThrow(() =>
    assertStoreSubmissionAllowed({
      dryRun: false,
      env: { LUMOPAGE_STORE_SUBMISSION_ENABLED: 'true' },
    }),
  )
})

test('submitStores blocks real submission before preflight', async () => {
  await assert.rejects(
    submitStores({ argv: [], env: {} }),
    /Real store submission is disabled for LumoPage/,
  )
})
