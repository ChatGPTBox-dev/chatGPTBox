export const claudeHeaderRewrites = {
  origin: 'https://claude.ai',
  referer: 'https://claude.ai',
}

const rewriteHeaders = (headers, rewrites) => {
  let modified = false
  for (let i = 0; i < headers.length; i++) {
    const header = headers[i]
    if (!header || !header.name) {
      continue
    }
    const headerNameLower = header.name.toLowerCase()
    if (headerNameLower === 'origin') {
      header.value = rewrites.origin
      modified = true
    } else if (headerNameLower === 'referer') {
      header.value = rewrites.referer
      modified = true
    }
  }
  return modified
}

const rewriteClaudeHeaders = (details) => {
  // The browser hands out an array, so anything else means there is nothing
  // safe to rewrite; returning nothing leaves the request untouched instead of
  // handing the browser a requestHeaders value it would reject.
  if (!details || !Array.isArray(details.requestHeaders)) {
    return undefined
  }
  try {
    const modified = rewriteHeaders(details.requestHeaders, claudeHeaderRewrites)
    if (!modified) return undefined
    return { requestHeaders: details.requestHeaders }
  } catch (error) {
    // Only the URL is logged: `details` carries the full request headers, whose
    // values must never reach the logs.
    console.error(
      '[background] Error in Claude onBeforeSendHeaders listener callback:',
      error,
      details?.url,
    )
    // Discard the partial rewrite by returning no modification. The request
    // continues without applying this listener's rewritten headers.
    return undefined
  }
}

/**
 * Register the blocking Claude header rewrite listener on manifest v2.
 *
 * Manifest v3 omits webRequestBlocking and uses rule 3 in rules.json.
 * DNR also covers subdomains such as https://api.claude.ai/ and can add
 * missing headers. This listener only rewrites existing headers.
 *
 * Firefox rejects extraHeaders, so omit it on manifest v2 (including the
 * Safari build derived from Firefox). Chromium uses the DNR rules instead.
 *
 * @param {object} webRequest the `Browser.webRequest` API object
 * @param {number} manifestVersion the active manifest version
 * @returns {number} how many listeners were registered
 */
export function registerBlockingHeaderListeners(webRequest, manifestVersion) {
  if (manifestVersion >= 3) return 0
  // A manifest that grants neither webRequest nor webRequestBlocking would have
  // no API here; the caller reports that through its own try/catch.
  const onBeforeSendHeaders = webRequest?.onBeforeSendHeaders
  if (typeof onBeforeSendHeaders?.addListener !== 'function') return 0

  onBeforeSendHeaders.addListener(
    rewriteClaudeHeaders,
    {
      urls: ['https://claude.ai/*'],
      types: ['xmlhttprequest'],
    },
    ['requestHeaders', 'blocking'],
  )

  return 1
}
