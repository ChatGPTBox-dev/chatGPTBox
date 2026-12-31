// ChatGPT Web session recovery stores its token here instead of in `accessToken`, so it never
// overwrites a token the chatgpt.com content script saves:
// { entryId, rejected, rejectedSavedOn, token, savedOn }.
export const RECOVERED_TOKEN_KEY = 'chatgptRecoveredAccessToken'

// Imports can preserve both a token and its timestamp, as can two saves in one millisecond.
export const TOKEN_ENTRY_ID_KEY = 'chatgptTokenEntryId'

// The save time of the entry that clearOldAccessToken emptied, which a recovery record may still
// refer to. Only meaningful while `accessToken` is empty.
export const CLEARED_TOKEN_SAVED_ON_KEY = 'chatgptClearedTokenSavedOn'
