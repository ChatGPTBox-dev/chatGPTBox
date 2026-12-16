import assert from 'node:assert/strict'
import { register } from 'node:module'
import { cwd } from 'node:process'
import { after, afterEach, before, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import { h, render } from 'preact'
import { act } from 'preact/test-utils'

register(
  './tests/setup/content-script-selection-toolbar-loader-hooks.mjs',
  pathToFileURL(cwd() + '/').href,
)

const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0))

let dom
let FloatingToolbar
const originalDescriptors = new Map()
const globalNames = ['window', 'document', 'Node', 'Event', 'MouseEvent', 'HTMLElement']

const defaultConfig = () => ({
  themeMode: 'light',
  activeSelectionTools: ['testTool'],
  customSelectionTools: [],
})

const resetState = () => {
  const state = globalThis.__FLOATING_TOOLBAR_TEST__
  state.container = null
  state.sentMessages = []
  state.config = defaultConfig()
  state.deferConfigLoad = false
  state.pendingConfigLoad = null
  state.observeStateUpdates = false
  state.observedStateUpdates = []
}

const createContainer = () => {
  const container = document.createElement('div')
  document.body.append(container)
  globalThis.__FLOATING_TOOLBAR_TEST__.container = container
  return container
}

const mountToolbar = (container) => {
  act(() => {
    render(
      h(FloatingToolbar, {
        selection: 'selected text',
        container,
      }),
      container,
    )
  })
}

before(async () => {
  dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://example.com/' })

  for (const name of globalNames) {
    originalDescriptors.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: dom.window[name],
    })
  }

  await import('react')
  globalThis.__FLOATING_TOOLBAR_TEST__ = {
    toolIcon: h('button', { type: 'button' }),
  }
  resetState()
  ;({ default: FloatingToolbar } = await import(
    '../../../src/components/FloatingToolbar/index.jsx'
  ))
})

afterEach(() => {
  document.body.replaceChildren()
  resetState()
})

after(() => {
  dom.window.close()
  delete globalThis.__FLOATING_TOOLBAR_TEST__

  for (const [name, descriptor] of originalDescriptors) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor)
    else delete globalThis[name]
  }
})

test('clicking a built-in selection tool sends OPEN_SIDE_PANEL_CHAT synchronously and removes toolbar', () => {
  const state = globalThis.__FLOATING_TOOLBAR_TEST__
  const container = createContainer()
  mountToolbar(container)

  const button = container.querySelector('.chatgptbox-selection-toolbar-button')
  assert.ok(button)
  act(() => {
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })

  assert.deepEqual(state.sentMessages, [
    {
      type: 'OPEN_SIDE_PANEL_CHAT',
      data: {
        itemId: 'testTool',
        selectionText: 'selected text',
      },
    },
  ])
  assert.equal(container.isConnected, false)
})

test('clicking a custom selection tool sends interpolated prompt to OPEN_SIDE_PANEL_CHAT', () => {
  const state = globalThis.__FLOATING_TOOLBAR_TEST__
  state.config = {
    themeMode: 'light',
    activeSelectionTools: [],
    customSelectionTools: [
      {
        name: 'Custom Ask',
        iconKey: 'testTool',
        prompt: 'Explain {{selection}} simply',
        active: true,
      },
    ],
  }
  const container = createContainer()
  mountToolbar(container)

  const button = container.querySelector('.chatgptbox-selection-toolbar-button')
  assert.ok(button)
  act(() => {
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })

  assert.deepEqual(state.sentMessages, [
    {
      type: 'OPEN_SIDE_PANEL_CHAT',
      data: {
        prompt: 'Explain selected text simply',
      },
    },
  ])
  assert.equal(container.isConnected, false)
})

test('unmount cancels the deferred positioning task before it can touch the container', async () => {
  const state = globalThis.__FLOATING_TOOLBAR_TEST__
  state.config = {
    ...defaultConfig(),
    activeSelectionTools: [],
  }

  const container = createContainer()
  container.style.left = '17px'
  mountToolbar(container)

  act(() => {
    render(null, container)
  })

  await nextTask()

  assert.equal(container.style.left, '17px')
})

test('late configuration initialization does nothing after unmount', () => {
  const state = globalThis.__FLOATING_TOOLBAR_TEST__
  state.deferConfigLoad = true
  state.config = {
    ...defaultConfig(),
    activeSelectionTools: [],
  }

  const container = createContainer()
  container.style.position = 'relative'
  mountToolbar(container)

  assert.equal(typeof state.pendingConfigLoad, 'function')
  act(() => {
    render(null, container)
  })
  act(() => {
    state.pendingConfigLoad()
  })

  assert.equal(container.style.position, 'relative')
})
