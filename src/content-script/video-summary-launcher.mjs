// Synchronous, document-scoped registry that connects the global edge launcher
// to the active video host. The host registers its intent once the page identity
// is current and owns the teardown; the launcher only reads it inside a native
// click, so no promise or DOM mount point sits between the gesture and the
// runtime message.
let currentIntent = null

/**
 * Registers the active video host's launch intent.
 * `intent.isCurrent()` must answer synchronously and must re-check the page
 * identity (SPA navigation) and the main player element.
 * Returns a teardown function that removes exactly this registration.
 */
export function registerVideoSummaryLauncherIntent(intent) {
  if (
    !intent ||
    typeof intent.isCurrent !== 'function' ||
    !intent.pageIdentity ||
    typeof intent.pageIdentity !== 'object'
  ) {
    throw new Error('VIDEO_SUMMARY_LAUNCHER_INTENT_INVALID')
  }
  currentIntent = intent
  let released = false
  return () => {
    if (released) return
    released = true
    if (currentIntent === intent) currentIntent = null
  }
}

/** The currently usable video intent, or null when the click must fall back to chat. */
export function getVideoSummaryLauncherIntent() {
  const intent = currentIntent
  if (!intent) return null
  try {
    return intent.isCurrent() ? intent : null
  } catch {
    return null
  }
}
