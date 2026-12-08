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
  alwaysPinWindow: false,
  themeMode: 'light',
  activeSelectionTools: ['testTool'],
  customSelectionTools: [],
})

const resetState = () => {
  const state = globalThis.__FLOATING_TOOLBAR_TEST__
  state.onClose = null
  state.onUpdate = null
  state.cleanupCount = 0
  state.cleanupSawConnectedContainer = false
  state.container = null
  state.conversationRenderCount = 0
  state.lastQuestion = null
  state.config = defaultConfig()
  state.genPrompt = async () => 'prompt'
  state.deferConfigLoad = false
  state.pendingConfigLoad = null
  state.observeStateUpdates = false
  state.observedStateUpdates = []
  state.dragHandlers = null
  state.dragPosition = null
  state.draggableCoreStopCount = 0
  state.nextClampedPosition = null
  state.positionUpdates = []
  state.resizeObservers = []
  state.windowSize = [1000, 1000]
}

const createContainer = () => {
  const container = document.createElement('div')
  document.body.append(container)
  globalThis.__FLOATING_TOOLBAR_TEST__.container = container
  return container
}

const mountToolbar = (container, overrides = {}) => {
  act(() => {
    render(
      h(FloatingToolbar, {
        session: {},
        selection: 'selected text',
        container,
        triggered: false,
        closeable: true,
        dockable: false,
        prompt: '',
        ...overrides,
      }),
      container,
    )
  })
}

const clickCustomTool = async (container) => {
  const button = container.querySelector('.chatgptbox-selection-toolbar-button')
  assert.ok(button)
  act(() => {
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
  await nextTask()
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
  Object.defineProperty(dom.window, 'ResizeObserver', {
    configurable: true,
    value: class {
      constructor(callback) {
        this.callback = callback
        this.disconnected = false
        globalThis.__FLOATING_TOOLBAR_TEST__.resizeObservers.push(this)
      }

      observe(target) {
        this.target = target
      }

      disconnect() {
        this.disconnected = true
      }
    },
  })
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

test('custom selection tool inserts $& and $$ literally', async () => {
  const state = globalThis.__FLOATING_TOOLBAR_TEST__
  state.config = {
    ...defaultConfig(),
    activeSelectionTools: [],
    customSelectionTools: [
      {
        active: true,
        iconKey: 'testTool',
        name: 'Custom',
        prompt: 'Explain: {{selection}}',
      },
    ],
  }

  const container = createContainer()
  mountToolbar(container, { selection: 'a $& b $$ c' })

  await clickCustomTool(container)

  assert.equal(state.lastQuestion, 'Explain: a $& b $$ c')

  act(() => render(null, container))
})

test('custom selection tool replaces only the first {{selection}} and keeps $ patterns literal', async () => {
  const state = globalThis.__FLOATING_TOOLBAR_TEST__
  state.config = {
    ...defaultConfig(),
    activeSelectionTools: [],
    customSelectionTools: [
      {
        active: true,
        iconKey: 'testTool',
        name: 'Custom',
        prompt: 'Q: {{selection}} / {{selection}}',
      },
    ],
  }

  const container = createContainer()
  mountToolbar(container, { selection: "x $' y $` z" })

  await clickCustomTool(container)

  assert.equal(state.lastQuestion, "Q: x $' y $` z / {{selection}}")

  act(() => render(null, container))
})
