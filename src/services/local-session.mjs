import Browser from 'webextension-polyfill'
import { initSession } from './init-session.mjs'
import { getUserConfig } from '../config/index.mjs'
import { SESSION_STORE_REQUEST_TYPE } from './session-store-contract.mjs'

async function requestStore(operation, payload = {}) {
  const response = await Browser.runtime.sendMessage({
    type: SESSION_STORE_REQUEST_TYPE,
    data: { operation, ...payload },
  })
  if (!response?.ok) {
    throw new Error(response?.message || `Session store ${operation} failed: ${response?.error}`)
  }
  return response.sessions
}

export const initDefaultSession = async () => {
  const config = await getUserConfig()
  return initSession({
    sessionName: new Date().toLocaleString(),
    modelName: config.modelName,
    apiMode: config.apiMode,
    autoClean: false,
    extraCustomModelName: config.customModelName,
  })
}

export const createSession = async (newSession) => {
  if (newSession) {
    const currentSessions = await requestStore('create', { session: newSession })
    return { session: newSession, currentSessions }
  }
  newSession = await initDefaultSession()
  const currentSessions = await requestStore('create', { session: newSession })
  return { session: newSession, currentSessions }
}

export const deleteSession = (sessionId) => requestStore('delete', { sessionId })

export const getSession = async (sessionId) => {
  const currentSessions = await requestStore('get')
  return {
    session: currentSessions.find((session) => session.sessionId === sessionId),
    currentSessions,
  }
}

export const updateSession = (newSession) => requestStore('update', { session: newSession })

export const resetSessions = () => requestStore('reset')

export const getSessions = () => requestStore('get')

/**
 * Explicit replacement for import and provider override flows, which replace
 * history rather than merge it. Runs through the same serialized store.
 */
export const replaceSessions = (sessions) => requestStore('replace', { sessions })

export const migrateSessions = (migration) => requestStore('migrate', { migration })

export const rollbackSessionMigration = (migration, originalSessions) =>
  requestStore('rollback', { migration, originalSessions })
