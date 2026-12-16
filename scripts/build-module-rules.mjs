import fs from 'node:fs'
import path from 'node:path'

export const manifestPath = path.resolve(import.meta.dirname, '../src/manifest.json')

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))

export const chromiumTarget = `chrome${manifest.minimum_chrome_version}`

export const babelEnvOptions = {
  targets: { chrome: manifest.minimum_chrome_version },
}

const nativeExecuteScriptModules = new Set([path.resolve('src/background/youtube-page-data.mjs')])

export function excludeFromBabel(resourcePath) {
  return (
    resourcePath.includes(`${path.sep}node_modules${path.sep}`) ||
    nativeExecuteScriptModules.has(resourcePath)
  )
}
