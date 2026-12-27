import { readFile } from 'node:fs/promises'
import { transform } from 'esbuild'

export async function resolve(specifier, context, nextResolve) {
  const parent = context.parentURL
  if (parent?.endsWith('/MarkdownRender/markdown.jsx')) {
    if (specifier === './mykatex.min.css')
      return { url: 'data:text/javascript,', shortCircuit: true }
    if (specifier === './Hyperlink' || specifier === './Pre')
      return nextResolve(specifier + '.jsx', context)
  }
  if (parent?.endsWith('/MarkdownRender/Pre.jsx')) {
    if (specifier === '../CopyButton') return nextResolve('../CopyButton/index.jsx', context)
    if (specifier === '../../utils')
      return nextResolve('../../utils/change-children-font-size.mjs', context)
  }
  return nextResolve(specifier, context)
}

export async function load(url, context, nextLoad) {
  if (!url.startsWith('file:') || !url.endsWith('.jsx')) return nextLoad(url, context)
  const source = await readFile(new URL(url), 'utf8')
  const { code } = await transform(source, {
    loader: 'jsx',
    jsx: 'automatic',
    jsxImportSource: 'preact',
  })
  return { format: 'module', source: code, shortCircuit: true }
}
