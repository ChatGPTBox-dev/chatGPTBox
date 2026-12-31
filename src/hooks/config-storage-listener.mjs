import { isInternalStorageKey } from '../services/storage-keys.mjs'

export function createConfigStorageListener(setConfig, ignoreSession = true) {
  return (changes) => {
    const changedKeys = Object.keys(changes).filter(
      (key) =>
        key !== 'unresolvedBingProviderSecrets' &&
        !isInternalStorageKey(key) &&
        (!ignoreSession || key !== 'sessions'),
    )
    if (changedKeys.length === 0) return

    const configUpdate = Object.create(null)
    for (const key of changedKeys) {
      configUpdate[key] = changes[key].newValue
    }
    setConfig((currentConfig) => ({ ...currentConfig, ...configUpdate }))
  }
}
