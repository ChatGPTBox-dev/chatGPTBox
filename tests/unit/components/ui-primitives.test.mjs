import assert from 'node:assert/strict'
import { register } from 'node:module'
import { cwd } from 'node:process'
import { after, afterEach, before, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import { h, render } from 'preact'
import { act } from 'preact/test-utils'

register('./tests/setup/jsx-loader-hooks.mjs', pathToFileURL(cwd() + '/').href)

let dom
let container
let Tabs
let ConfirmDialog
let Switch
const originalDescriptors = new Map()
const globalNames = [
  'window',
  'document',
  'Node',
  'Event',
  'MouseEvent',
  'KeyboardEvent',
  'HTMLElement',
  'HTMLDialogElement',
  'getComputedStyle',
]

before(async () => {
  dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://example.com/' })
  for (const name of globalNames) {
    originalDescriptors.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
    Object.defineProperty(globalThis, name, { configurable: true, value: dom.window[name] })
  }
  container = document.createElement('div')
  document.body.append(container)
  ;({ Tabs } = await import('../../../src/components/ui/Tabs.jsx'))
  ;({ ConfirmDialog } = await import('../../../src/components/ui/ConfirmDialog.jsx'))
  ;({ Switch } = await import('../../../src/components/ui/Switch.jsx'))
})

afterEach(() => {
  act(() => render(null, container))
  container.replaceChildren()
})

after(() => {
  dom.window.close()
  for (const [name, descriptor] of originalDescriptors) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor)
    else delete globalThis[name]
  }
})

test('Tabs supports ARIA selection, roving arrow navigation, and beforematch reveal', () => {
  const items = [
    { id: 'one', label: 'First', content: h('p', null, 'Panel One') },
    { id: 'two', label: 'Second', content: h('p', null, 'Panel Two') },
    { id: 'three', label: 'Third', content: h('p', null, 'Panel Three') },
  ]

  act(() => {
    render(h(Tabs, { ariaLabel: 'Test tabs', items }), container)
  })

  const tabs = [...container.querySelectorAll('[role="tab"]')]
  const panels = [...container.querySelectorAll('[role="tabpanel"]')]
  assert.equal(tabs.length, 3)
  assert.equal(tabs[0].getAttribute('aria-selected'), 'true')
  assert.equal(tabs[1].getAttribute('aria-selected'), 'false')
  assert.equal(panels[0].hasAttribute('hidden'), false)
  assert.equal(panels[1].getAttribute('hidden'), 'until-found')

  // ArrowRight selects next tab
  act(() => {
    tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
  })
  assert.equal(tabs[1].getAttribute('aria-selected'), 'true')
  assert.equal(panels[1].hasAttribute('hidden'), false)

  // Find-in-Page beforematch on hidden third panel activates third tab
  act(() => {
    panels[2].dispatchEvent(new Event('beforematch', { bubbles: true }))
  })
  assert.equal(tabs[2].getAttribute('aria-selected'), 'true')
  assert.equal(panels[2].hasAttribute('hidden'), false)
})

test('Tabs handles arrow keys even when native focusgroup is available (no double select)', () => {
  // Simulate Chromium with focusgroup support: the manual path must still run
  // because native focusgroup does not move focus between `tabindex="-1"` tabs.
  const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'focusGroup')
  Object.defineProperty(HTMLElement.prototype, 'focusGroup', {
    configurable: true,
    value: () => {},
  })
  try {
    const items = [
      { id: 'one', label: 'First', content: h('p', null, 'Panel One') },
      { id: 'two', label: 'Second', content: h('p', null, 'Panel Two') },
    ]
    const selected = []
    act(() => {
      render(
        h(Tabs, {
          ariaLabel: 'Test tabs',
          items,
          selectedIndex: 0,
          onSelect: (index) => selected.push(index),
        }),
        container,
      )
    })
    const tabs = [...container.querySelectorAll('[role="tab"]')]
    assert.equal(tabs[1].getAttribute('tabindex'), '-1')

    act(() => {
      tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    })
    // The keydown was handled (default prevented) and the controlled select fired once.
    assert.deepEqual(selected, [1])
    assert.equal(tabs[0].getAttribute('aria-selected'), 'true', 'controlled index unchanged')

    // A focus event caused by the keyboard move must not select again.
    act(() => {
      tabs[1].dispatchEvent(new Event('focus'))
    })
    assert.deepEqual(selected, [1])
  } finally {
    if (original) Object.defineProperty(HTMLElement.prototype, 'focusGroup', original)
    else delete HTMLElement.prototype.focusGroup
  }
})

test('ConfirmDialog invokes showModal, reads returnValue on close, and resets stale values', () => {
  const events = []
  let showModalCalled = 0

  act(() => {
    render(
      h(ConfirmDialog, {
        open: false,
        title: 'Delete item',
        description: 'This cannot be undone.',
        confirmLabel: 'Confirm',
        cancelLabel: 'Cancel',
        onConfirm: () => events.push('confirm'),
        onCancel: () => events.push('cancel'),
      }),
      container,
    )
  })

  const dialog = container.querySelector('dialog')
  assert.ok(dialog)
  dialog.showModal = () => {
    showModalCalled += 1
    dialog.setAttribute('open', '')
  }
  dialog.close = (val = '') => {
    dialog.returnValue = val
    dialog.removeAttribute('open')
    dialog.dispatchEvent(new Event('close'))
  }

  act(() => {
    render(
      h(ConfirmDialog, {
        open: true,
        title: 'Delete item',
        description: 'This cannot be undone.',
        confirmLabel: 'Confirm',
        cancelLabel: 'Cancel',
        onConfirm: () => events.push('confirm'),
        onCancel: () => events.push('cancel'),
      }),
      container,
    )
  })

  assert.equal(showModalCalled, 1)

  act(() => {
    dialog.close('confirm')
  })
  assert.deepEqual(events, ['confirm'])
  assert.equal(dialog.returnValue, '')

  act(() => {
    dialog.close('')
  })
  assert.deepEqual(events, ['confirm', 'cancel'])
})

test('Switch renders accessible switch input with explicit label and hint description', () => {
  const changes = []
  act(() => {
    render(
      h(Switch, {
        label: 'Dark mode',
        hint: 'Follows browser theme',
        checked: false,
        onChange: (e) => changes.push(e.target.checked),
      }),
      container,
    )
  })

  const input = container.querySelector('input[type="checkbox"][role="switch"]')
  const label = container.querySelector('label')
  assert.ok(input)
  assert.equal(label.getAttribute('for'), input.id)
  const hintId = input.getAttribute('aria-describedby')
  assert.ok(hintId)
  assert.equal(document.getElementById(hintId).textContent, 'Follows browser theme')

  act(() => {
    input.checked = true
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  assert.deepEqual(changes, [true])
})
