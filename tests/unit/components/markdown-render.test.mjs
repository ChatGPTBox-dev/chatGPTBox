import assert from 'node:assert/strict'
import { register } from 'node:module'
import { before, test } from 'node:test'
import i18n from 'i18next'
import { JSDOM } from 'jsdom'
import { h, render } from 'preact'
import { act } from 'preact/test-utils'
import { initReactI18next } from 'react-i18next'

register('../../setup/markdown-render-loader-hooks.mjs', import.meta.url)

const fontStylesheet = 'link[rel="stylesheet"][href$="/katex-fonts.css"]'
let MarkdownRender
before(async () => {
  await i18n.use(initReactI18next).init({ lng: 'en', resources: { en: { translation: {} } } })
  MarkdownRender = (await import('../../../src/components/MarkdownRender/markdown.jsx'))
    .MarkdownRender
})

function renderMarkdown(t, source) {
  const { window } = new JSDOM('<main></main>', { url: 'chrome-extension://test/' })
  const root = window.document.querySelector('main')
  const previous = globalThis.document
  globalThis.document = window.document
  t.after(() => {
    act(() => render(null, root))
    window.close()
    if (previous === undefined) delete globalThis.document
    else globalThis.document = previous
  })
  act(() => render(h(MarkdownRender, null, source), root))
  return root
}

test('MarkdownRender distinguishes inline math from display equations', (t) => {
  const root = renderMarkdown(t, 'Inline $x$\n\n$$\ny\n$$')
  assert.equal(root.querySelector('p > .katex .katex-html').textContent, 'x')
  assert.ok(root.ownerDocument.head.querySelector(fontStylesheet))
  assert.equal(root.querySelector('.math-display'), null)
  assert.equal(root.querySelector('.katex-display .katex-html').textContent, 'y')
})

async function checkCodeFence(t, markdown, source) {
  const root = renderMarkdown(t, markdown)
  assert.equal(root.querySelector('.katex'), null)
  assert.equal(root.ownerDocument.head.querySelector(fontStylesheet), null)
  const code = root.querySelector('pre code')
  assert.equal(code.textContent, source)
  const select = root.querySelector('pre select')
  const writeText = t.mock.fn(async () => {})
  const previous = navigator.clipboard
  navigator.clipboard = { writeText }
  t.after(() => {
    if (previous === undefined) delete navigator.clipboard
    else navigator.clipboard = previous
  })

  act(() => {
    select.value = '18'
    select.dispatchEvent(new root.ownerDocument.defaultView.Event('change', { bubbles: true }))
  })
  assert.equal(code.style.fontSize, '18px')
  await act(async () => root.querySelector('pre [title="Copy"]').click())
  assert.equal(writeText.mock.callCount(), 1)
  assert.equal(writeText.mock.calls[0].arguments[0], source)
}

test('MarkdownRender keeps math fences as copyable source code', (t) =>
  checkCodeFence(t, '```math\n\\frac{1}{2}\n```', '\\frac{1}{2}\n'))

test('MarkdownRender preserves nested math fences with metadata', (t) =>
  checkCodeFence(t, '> ~~~math title\n> x^2 + y^2\n> ~~~', 'x^2 + y^2\n'))

test('MarkdownRender keeps math fences with an encoded language separator as code', (t) =>
  checkCodeFence(t, '```math&#32;title\nx^2\n```', 'x^2\n'))

test('MarkdownRender keeps font size and copy controls for ordinary code fences', (t) =>
  checkCodeFence(t, '```js\nlet x = 3\n```', 'let x = 3\n'))
