import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { createElement, render } from 'preact'
import ReactMarkdown from 'react-markdown'
import rehypeKatex from 'rehype-katex'
import rehypeRaw from 'rehype-raw'
import remarkMath from 'remark-math'

test('Markdown math uses the layout rules shipped with the extension', async (t) => {
  const css = await readFile(
    new URL('../../../src/components/MarkdownRender/mykatex.min.css', import.meta.url),
    'utf8',
  )
  const { window } = new JSDOM(`<style>${css}</style><main></main>`)
  const root = window.document.querySelector('main')
  const previous = globalThis.document
  globalThis.document = window.document
  t.after(() => {
    render(null, root)
    window.close()
    if (previous === undefined) delete globalThis.document
    else globalThis.document = previous
  })

  render(
    createElement(
      ReactMarkdown,
      { remarkPlugins: [remarkMath], rehypePlugins: [rehypeKatex, rehypeRaw] },
      '$x^2$\n\n$$\n\\smash{y} + \\frac{1}{2}\n$$',
    ),
    root,
  )

  const style = (selector) => window.getComputedStyle(root.querySelector(selector))
  assert.equal(style('.math-inline .katex-base').display, 'inline-block')
  assert.equal(style('.katex-display .katex-smash').lineHeight, '0')
  assert.equal(style('.katex-display .frac-line').borderBottomStyle, 'solid')
})
