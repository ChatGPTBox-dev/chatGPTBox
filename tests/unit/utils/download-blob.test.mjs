import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { JSDOM } from 'jsdom'
import { downloadBlob } from '../../../src/utils/download-blob.mjs'

let dom
const originalDescriptors = new Map()
const globalNames = ['document', 'Blob', 'URL']

before(() => {
  dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://example.com/' })
  for (const name of globalNames) {
    originalDescriptors.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
  }
  Object.defineProperty(globalThis, 'document', { configurable: true, value: dom.window.document })
  Object.defineProperty(globalThis, 'Blob', { configurable: true, value: dom.window.Blob })
})

after(() => {
  dom.window.close()
  for (const [name, descriptor] of originalDescriptors) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor)
    else delete globalThis[name]
  }
})

test('downloadBlob creates an object URL, clicks a temporary download anchor, and cleans up', () => {
  const createdBlobs = []
  const clickedLinks = []
  const originalCreateObjectURL = URL.createObjectURL
  const originalRevokeObjectURL = URL.revokeObjectURL
  const originalClick = dom.window.HTMLAnchorElement.prototype.click

  URL.createObjectURL = (blob) => {
    createdBlobs.push(blob)
    return 'blob:test-download'
  }
  URL.revokeObjectURL = () => {}
  dom.window.HTMLAnchorElement.prototype.click = function click() {
    clickedLinks.push({ href: this.href, download: this.download, connected: this.isConnected })
  }

  try {
    downloadBlob('hello world', 'greeting.txt', 'text/plain;charset=utf-8')
    assert.equal(createdBlobs.length, 1)
    assert.equal(clickedLinks.length, 1)
    assert.equal(clickedLinks[0].href, 'blob:test-download')
    assert.equal(clickedLinks[0].download, 'greeting.txt')
    assert.equal(clickedLinks[0].connected, true)
    assert.equal(document.querySelectorAll('a[download]').length, 0)
  } finally {
    URL.createObjectURL = originalCreateObjectURL
    URL.revokeObjectURL = originalRevokeObjectURL
    dom.window.HTMLAnchorElement.prototype.click = originalClick
  }
})
