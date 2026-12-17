# LumoPage

LumoPage is a Chromium browser extension for AI chat, page and selection tools, and
site-specific integrations.

[English](README.md) · [简体中文](README_ZH.md) · [日本語](README_JA.md) ·
[Indonesia](README_IN.md) · [Türkçe](README_TR.md)

LumoPage is an independent product. It does not provide a dedicated migration path or
compatibility guarantee for legacy ChatGPTBox settings, conversations, credentials, or backups.

## Features

- Open AI chat on a page with <kbd>Ctrl</kbd>+<kbd>B</kbd> or <kbd>Cmd</kbd>+<kbd>B</kbd>.
- Use selection and context-menu tools for translation, summarization, rewriting, code explanation,
  and custom prompts.
- Continue conversations in the independent panel and the Chromium side panel.
- Configure supported AI providers, web-account modes, and OpenAI-compatible custom endpoints.
- Use integrations for search engines and sites including GitHub, GitLab, Reddit, StackOverflow,
  Zhihu, Bilibili, and YouTube.
- Summarize supported Bilibili and YouTube videos. Audio transcription requires confirmation for
  each task.
- Save or copy conversation content, render code and mathematical notation, and choose a preferred
  language.

## Requirements

- Chrome or Edge 125 or newer.
- Node.js 22 or newer for development and builds.

## Build and install

```bash
npm ci
npm run build
```

Load `build/chromium/` as an unpacked extension from `chrome://extensions` or
`edge://extensions`. The production build also creates a minimal variant in
`build/chromium-without-katex-and-tiktoken/`.

Provider credentials are entered through the extension settings. When an AI-powered feature is
invoked, the relevant prompt or page/selection content is sent to the configured provider. Review
the provider's terms before using these features.

## Development

```bash
npm run dev       # Development build in watch mode
npm run pretty    # Format source files
npm run lint      # Run ESLint
npm test          # Run the Node test suite
```

See [AGENTS.md](AGENTS.md) for architecture, build variants, testing, security requirements, and
manual extension smoke tests.

## Contributing

See [the contributing guide](.github/CONTRIBUTING.md) for change scope, validation, and issue
reporting guidelines.

## License and attribution

LumoPage is available under the [MIT License](LICENSE). Third-party attribution is recorded in
[THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES).
