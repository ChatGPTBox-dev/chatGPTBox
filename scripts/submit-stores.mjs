/* global process */

import fs from 'fs-extra'
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const REQUIRED_ARTIFACTS = ['build/chromium.zip']

const REQUIRED_ENV = [
  'CHROME_EXTENSION_ID',
  'CHROME_CLIENT_ID',
  'CHROME_CLIENT_SECRET',
  'CHROME_REFRESH_TOKEN',
  'EDGE_PRODUCT_ID',
  'EDGE_CLIENT_ID',
  'EDGE_API_KEY',
]

export function parseArgs(args) {
  return {
    dryRun: args.includes('--dry-run'),
  }
}

export function findMissingEnv(env = process.env) {
  return REQUIRED_ENV.filter((name) => {
    const value = env[name]
    return typeof value !== 'string' || value.trim().length === 0
  })
}

export async function findMissingArtifacts({ exists = fs.pathExists } = {}) {
  const missing = []

  for (const artifact of REQUIRED_ARTIFACTS) {
    if (!(await exists(artifact))) {
      missing.push(artifact)
    }
  }

  return missing
}

export function buildPublishExtensionArgs({ dryRun }) {
  return [
    ...(dryRun ? ['--dry-run'] : []),
    '--chrome-zip',
    'build/chromium.zip',
    '--edge-zip',
    'build/chromium.zip',
  ]
}

export function assertStoreSubmissionAllowed({ dryRun, env = process.env }) {
  if (dryRun || env.LUMOPAGE_STORE_SUBMISSION_ENABLED === 'true') {
    return
  }

  throw new Error(
    'Real store submission is disabled for LumoPage. Reconfigure the store credentials and set LUMOPAGE_STORE_SUBMISSION_ENABLED=true to opt in, or use --dry-run.',
  )
}

function resolvePublishExtensionBin() {
  const command = process.platform === 'win32' ? 'publish-extension.cmd' : 'publish-extension'
  return path.join(process.cwd(), 'node_modules', '.bin', command)
}

async function runPublishExtension(args) {
  const command = resolvePublishExtensionBin()

  await new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: 'inherit',
      shell: false,
      env: process.env,
    })

    child.once('error', reject)
    child.once('exit', (code) => {
      if (code === 0) {
        resolve()
        return
      }
      reject(new Error(`publish-extension exited with code ${code}`))
    })
  })
}

export async function submitStores({ argv = process.argv.slice(2), env = process.env } = {}) {
  const { dryRun } = parseArgs(argv)
  assertStoreSubmissionAllowed({ dryRun, env })
  const missingArtifacts = await findMissingArtifacts()
  const missingEnv = findMissingEnv(env)

  if (missingArtifacts.length > 0 || missingEnv.length > 0) {
    if (missingArtifacts.length > 0) {
      console.error(`Missing release artifacts: ${missingArtifacts.join(', ')}`)
    }
    if (missingEnv.length > 0) {
      console.error(`Missing store submission environment variables: ${missingEnv.join(', ')}`)
    }
    throw new Error('Store submission preflight failed')
  }

  const manifest = await fs.readJson('build/chromium/manifest.json')
  const args = buildPublishExtensionArgs({ dryRun })

  console.log(`Submitting LumoPage ${manifest.version} to Chrome and Edge`)
  console.log(`Mode: ${dryRun ? 'dry-run' : 'submit'}`)
  console.log(`Artifacts: ${REQUIRED_ARTIFACTS.join(', ')}`)

  await runPublishExtension(args)
}

const currentFile = fileURLToPath(import.meta.url)
if (process.argv[1] && path.resolve(process.argv[1]) === currentFile) {
  submitStores().catch((error) => {
    console.error(error)
    process.exit(1)
  })
}
