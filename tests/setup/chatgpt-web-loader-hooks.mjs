// js-sha3 is CommonJS without named ESM exports; webpack resolves `sha3_512` but Node does not.
const jsSha3StubUrl = 'test:chatgpt-web-js-sha3'

export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'js-sha3' && context.parentURL?.endsWith('/src/services/apis/chatgpt-web.mjs'))
    return { url: jsSha3StubUrl, shortCircuit: true }

  return nextResolve(specifier, context)
}

export async function load(url, context, nextLoad) {
  if (url === jsSha3StubUrl) {
    return {
      shortCircuit: true,
      format: 'module',
      source: `
        import { createRequire } from 'node:module'
        const require = createRequire(${JSON.stringify(import.meta.url)})
        export const { sha3_512 } = require('js-sha3')
      `,
    }
  }

  return nextLoad(url, context)
}
