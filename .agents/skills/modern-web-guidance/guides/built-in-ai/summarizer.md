# Summarizer

The **Summarizer API** allows web developers to offer local, AI-powered text distillation directly within the browser using **Gemini Nano in Chrome or Phi in Edge**. This API supports various formats, including key points, headlines, and TL;DRs, while operating entirely on-device to ensure user privacy.

---

## Getting Started

The Summarizer API is available starting in **Chrome and Edge 138**. It requires a one-time model download of Gemini Nano or Phi (respectively).

### Hardware & Software Requirements

- **OS**: Windows 10/11, macOS 13+, Linux, or ChromeOS (Chromebook Plus).
- **Storage**: 22GB free space for the profile volume.
- **RAM/CPU**: 16GB+ RAM and 4+ CPU cores.
- **VRAM**: 4GB+ (if using GPU).

### Model Download and Availability

Check if the model is ready, needs downloading, or is unavailable. 

**Mandatory Options Passing:** You must pass the identical configuration options object to both `Summarizer.availability(options)` and `Summarizer.create(options)`. Do NOT use the deprecated `window.ai.summarizer` API surface.

**Mandatory Progress Monitoring:** You MUST implement a monitor for model download progress by providing a `monitor(m)` callback to `Summarizer.create()` and adding a listener for the `downloadprogress` event.

**User Gesture Requirement:** When `availability` is `'downloadable'` or `'downloading'`, triggering the actual download via `Summarizer.create()` requires a user gesture (such as a user click). You must place the creation call inside an event listener rather than calling it unconditionally on page load to prevent `NotAllowedError`.

```javascript
const options = {
  type: 'key-points',
  format: 'plain-text',
  length: 'medium'
};

const availability = await Summarizer.availability(options);

if (availability === 'available') {
  const summarizer = await Summarizer.create(options);
  // Ready to use immediately
} else if (availability === 'downloadable') {
  // A user gesture is strictly required to start the download
  document.getElementById('start-download-btn').addEventListener('click', async () => {
    const summarizer = await Summarizer.create({
      ...options,
      monitor(m) {
        m.addEventListener('downloadprogress', (e) => {
          console.log(`Downloaded ${Math.round((e.loaded / e.total) * 100)}%`);
        });
      },
    });
  });
}
```

## API Functions & Configuration

When creating a summarizer via `Summarizer.create(options)`, you can customize
the output:

| Parameter    | Options                                    | Description                             |
| :----------- | :----------------------------------------- | :-------------------------------------- |
| `type`       | `key-points`, `tldr`, `teaser`, `headline` | Defines the summary strategy.           |
| `format`     | `markdown`, `plain-text`                   | Output syntax style.                    |
| `length`     | `short`, `medium`, `long`                  | Target length (e.g., 1 vs 5 sentences). |
| `preference` | `auto`, `speed`, `capability`              | Balances latency vs. quality.           |

### Example Configuration

```javascript
const options = {
  sharedContext: 'This is a scientific article',
  type: 'key-points',
  format: 'markdown',
  length: 'medium',
};

if (navigator.userActivation.isActive) {
  const summarizer = await Summarizer.create(options);
}
```

### Language Support

You can specify expected languages to ensure the browser can handle the specific
summary request.

```javascript
const summarizer = await Summarizer.create({
  type: 'key-points',
  expectedInputLanguages: ['en', 'ja'],
  outputLanguage: 'es',
});
```

**MANDATORY:** if the output language is different from the overall page language, you **MUST** apply the `lang` attribute to the container element for the summary, and set its value to match the BCP 47 language code set using the `outputLanguage` property.

## Summarization Methods

### 1. Batch Summarization

Processes the entire text at once and returns the result.

```javascript
const longText = document.querySelector('article').innerText;
const summary = await summarizer.summarize(longText, {
  context: 'This article is intended for a tech-savvy audience.',
});
console.log(summary);
```

### 2. Stream Summarization

Returns results in real-time as the model generates them, providing a more
responsive UI.

```javascript
const stream = summarizer.summarizeStreaming(longText);
for await (const chunk of stream) {
  console.log(chunk);
}
```

## Security and Permissions

- **Data Privacy**: No data is sent to Google; processing happens on the local
  device.
- **Cross-Origin**: Access can be granted to iframes using the Permission
  Policy.

  ```html
  <iframe src="https://example.com/" allow="summarizer"></iframe>
  ```

- **Web Workers**: Currently not supported.

## Fallback Strategy

Browser support for Summarizer: Limited availability.
Supported by: Chrome 138 (Jun 2025) and Edge 138 (Jun 2025).
Unsupported in: Firefox and Safari.

Before initializing or querying availability, check if the browser supports the `Summarizer` API:

```javascript
if ('Summarizer' in self) {
  // The Summarizer API is supported.
} else {
  // Execute fallback strategy
}
```

If the `Summarizer` API is unsupported or availability checks return `'unavailable'`, you must gracefully fall back.

Recommended options:

1. **Remote API Fallback**: Direct the distillation request to a server endpoint or remote API (such as the Vertex AI Gemini API) so that users still get summaries.
2. **Graceful Degradation**: Visually disable the summarization controls in the UI, or hide the button while displaying a friendly message (e.g., `"Local summarization is currently unsupported in this browser"`). Do not allow interaction to trigger generic unhandled runtime exceptions.
3. **Polyfill Fallback**: You can use community-maintained polyfills like `built-in-ai-task-apis-polyfills` or `prompt-api-polyfill` to emulate the API surface using remote services with models in the cloud or on-device inference with local models.

> **Privacy and Cost Implications:** These polyfills possibly proxy requests to remote servers (such as Gemini API over the cloud). This completely nullifies the on-device privacy guarantees of the native Built-in AI APIs and will incur server-side API usage costs.

## Verifying the implementation

If you have browser automation or inspection tools, check the integration in a live browser. Tell the developer what you checked and which browser setup you used.

Pick a test browser from the Baseline status in the Fallback section above, which lists the browsers that ship this API. Default automation setups can block on-device AI, so `availability()` can report `unavailable` no matter what the page code does. Set up the browser before testing:

- **Chrome (including Chrome for Testing):** Launch with `--enable-features=OptimizationHints,OnDeviceAiDefaultEnabled` and `--optimization-guide-performance-class=5`. With `chrome-devtools-mcp`, pass each flag with `--chrome-arg`. Puppeteer-based tools pass `--disable-features=OptimizationHints` by default, and Chrome for Testing and non-Stable channels turn off on-device AI in new profiles.
- **Microsoft Edge (version 158 or later):** Use a dedicated automation profile. In that profile, open `edge://flags`, enable the flag for each API you test (for example **Prompt API** or **Summarizer API**), and restart. In Canary, Dev, and Beta, enabling one of these flags also turns on the **On-device AI** setting. `Translator` and `LanguageDetector` need no flag. Launch Edge with that profile; with `chrome-devtools-mcp`, set `--executablePath` to the Edge binary and `--userDataDir` to the profile directory. `edge://on-device-internals` must report a device performance class of **Medium** or higher.
- **Both browsers:** Keep a persistent user data directory (for example, don't use `chrome-devtools-mcp --isolated`). A fresh directory has no downloaded model, so every run downloads it again, and the language model is several GB. If `availability()` is unexpected, check `chrome://on-device-internals` or `edge://on-device-internals`.

Then verify:

1. **Availability and user-activation states (`downloadable`, `downloading`, `unavailable`):** Exercise each state returned by `availability()`, passing the same options you pass to `create()`. For `downloadable` and `downloading`, confirm `create()` runs only from a user gesture (otherwise it rejects with `NotAllowedError`) and the page shows clear status UI. For `unavailable`, confirm the page disables the feature or falls back without unhandled exceptions.
2. **Download progress (`downloadprogress`):** Confirm `create()` registers a `monitor(m)` listener for `downloadprogress`, updates visible progress UI (such as a `<progress>` element) from `e.loaded`, and announces readiness in a polite live region.
3. **Missing-API fallback:** Simulate an unsupported browser with a pre-navigation initialization script that deletes the global (for example `delete self.Summarizer`), reload, and confirm the `'Summarizer' in self` style guard activates the fallback with no console errors.

### Summarizer checks

- **Input budget and output language:** Check `summarizer.inputQuota` and `summarizer.measureInputUsage()` on long articles. Confirm inputs over `inputQuota` are chunked, truncated, or rejected with a clear message when `QuotaExceededError` is thrown, and that the summary container sets `lang` when `outputLanguage` differs from the page language.
