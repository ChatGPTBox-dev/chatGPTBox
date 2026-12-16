/**
 * Download a Blob or string using a native temporary anchor element.
 * Replaces the legacy `file-saver` dependency.
 *
 * @param {Blob|string} content
 * @param {string} filename
 * @param {string} [mimeType]
 */
export function downloadBlob(content, filename, mimeType = 'application/octet-stream') {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener'
  link.style.display = 'none'
  document.body.append(link)
  try {
    link.click()
  } finally {
    link.remove()
    setTimeout(() => {
      URL.revokeObjectURL(url)
    }, 1000)
  }
}
