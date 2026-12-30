<p align="center">
    <img src="./src/logo.png">
</p>

<h1 align="center">ChatGPTBox</h1>

<div align="center">

Deep ChatGPT integrations in your browser, completely for free.

[![license][license-image]][license-url]
[![release][release-image]][release-url]
[![size](https://img.shields.io/badge/minified%20size-390%20kB-blue)][release-url]
[![verify][verify-image]][verify-url]
[![coverage][coverage-image]][coverage-url]

English &nbsp;&nbsp;|&nbsp;&nbsp; [Indonesia](README_IN.md) &nbsp;&nbsp;|&nbsp;&nbsp; [简体中文](README_ZH.md) &nbsp;&nbsp;|&nbsp;&nbsp; [日本語](README_JA.md) &nbsp;&nbsp;|&nbsp;&nbsp; [Türkçe](README_TR.md)

### Install

[![Chrome][Chrome-image]][Chrome-url]
[![Edge][Edge-image]][Edge-url]
[![Firefox][Firefox-image]][Firefox-url]
[![Safari][Safari-image]][Safari-url]
[![Android][Android-image]][Android-url]
[![GitHub][Github-image]][Github-url]

[Guide](https://github.com/ChatGPTBox-dev/chatGPTBox/wiki/Guide) &nbsp;&nbsp;|&nbsp;&nbsp; [Preview](#preview) &nbsp;&nbsp;|&nbsp;&nbsp; [Development & Contributing][dev-url] &nbsp;&nbsp;|&nbsp;&nbsp; [Video Demonstration](https://www.youtube.com/watch?v=E1smDxJvTRs) &nbsp;&nbsp;|&nbsp;&nbsp; [Credits](#credits)

[dev-url]: https://github.com/ChatGPTBox-dev/chatGPTBox/wiki/Development&Contributing

[license-image]: http://img.shields.io/badge/license-MIT-blue.svg

[license-url]: https://github.com/ChatGPTBox-dev/chatGPTBox/blob/master/LICENSE

[release-image]: https://img.shields.io/github/release/ChatGPTBox-dev/chatGPTBox.svg

[release-url]: https://github.com/ChatGPTBox-dev/chatGPTBox/releases/latest

[verify-image]: https://github.com/ChatGPTBox-dev/chatGPTBox/workflows/verify-configs/badge.svg

[verify-url]: https://github.com/ChatGPTBox-dev/chatGPTBox/actions/workflows/verify-configs.yml

[coverage-image]: https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/ChatGPTBox-dev/chatGPTBox/master/badges/coverage.json

[coverage-url]: https://github.com/ChatGPTBox-dev/chatGPTBox/actions/workflows/pr-tests.yml

[Chrome-image]: https://img.shields.io/badge/-Chrome-brightgreen?logo=google-chrome&logoColor=white

[Chrome-url]: https://chrome.google.com/webstore/detail/chatgptbox/eobbhoofkanlmddnplfhnmkfbnlhpbbo

[Edge-image]: https://img.shields.io/badge/-Edge-blue?logo=microsoft-edge&logoColor=white

[Edge-url]: https://microsoftedge.microsoft.com/addons/detail/fission-chatbox-best/enjmfilpkbbabhgeoadmdpjjpnahkogf

[Firefox-image]: https://img.shields.io/badge/-Firefox-orange?logo=firefox-browser&logoColor=white

[Firefox-url]: https://addons.mozilla.org/firefox/addon/chatgptbox/

[Safari-image]: https://img.shields.io/badge/-Safari-blue?logo=safari&logoColor=white

[Safari-url]: https://github.com/ChatGPTBox-dev/chatGPTBox/wiki/Install#install-to-safarimacos

[Android-image]: https://img.shields.io/badge/-Android-brightgreen?logo=android&logoColor=white

[Android-url]: https://github.com/ChatGPTBox-dev/chatGPTBox/wiki/Install#install-to-android

[Github-image]: https://img.shields.io/badge/-Github-black?logo=github&logoColor=white

[Github-url]: https://github.com/ChatGPTBox-dev/chatGPTBox/wiki/Install

</div>

## News

- This extension does **not** collect your data. You can verify it by conducting a global search for `fetch(` and `XMLHttpRequest(` in the code to find all network request calls. The amount of code is not much, so it's easy to do that.

- This tool will not transmit prompts or page content to the configured AI service unless an AI-powered feature is triggered. By default, the extension must be activated manually. (issue #407)

- You can use projects like https://github.com/BerriAI/litellm / https://github.com/songquanpeng/one-api to convert LLM APIs into OpenAI format and use them in conjunction with ChatGPTBox's `Custom Model` mode

- You can also use [Ollama](https://github.com/ChatGPTBox-dev/chatGPTBox/issues/616#issuecomment-1975186467) / https://openrouter.ai/docs#models with ChatGPTBox's `Custom Model` mode

## ✨ Features

- 🌈 Call up the chat dialog box on any page at any time. (<kbd>Ctrl</kbd>+<kbd>B</kbd>)
- 📱 Support for mobile devices.
- 📓 Summarize any page with right-click menu. (<kbd>Alt</kbd>+<kbd>B</kbd>)
- 📖 Independent conversation page. (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>H</kbd>)
- 🔗 Support for multiple APIs (Web API for Free and Plus users, GPT-3.5, GPT-4, Claude, New Bing, Moonshot, Self-Hosted, Azure etc.).
- 📦 Integrations with various commonly used websites (Reddit, Quora, YouTube, GitHub, GitLab, StackOverflow, Zhihu, Bilibili). (Inspired by [wimdenherder](https://github.com/wimdenherder))
- 🔍 Integration to all mainstream search engines, and custom queries to support additional sites.
- 🧰 Selection tool and right-click menu to perform various tasks, such as translation, summarization, polishing,
  sentiment analysis, paragraph division, code explanation and queries.
- 🗂️ Static cards support floating chat boxes for multi-branch conversations.
- 🖨️ Easily save your complete chat records or copy them partially.
- 🎨 Powerful rendering support, whether for code highlighting or complex mathematical formulas.
- 🌍 Language preference support.
- 📝 Custom API address support.
- ⚙️ All site adaptations and selection tools (bubble) can be freely switched on or off, allowing you to disable modules you don't need.
- 💡 Selection tools and site adaptations are easy to develop and extend. See the [Development & Contributing][dev-url]
  section.
- 😉 Chat to improve the answer quality.

## Custom selection tools and page context

In the extension popup, go to **Modules → Selection Tools → New** to create a custom tool.
Include `{{selection}}` in the prompt template, for example `Explain this passage in plain language. {{selection}}`.
Select text on a page and choose your tool from the floating toolbar. ChatGPTBox replaces the first
`{{selection}}` with the selected text. This is the only supported placeholder, so `{{page}}` stays as literal text.

To ask about the current page, right-click the page and choose **Summarize Page** from the ChatGPTBox
menu. ChatGPTBox includes text extracted from the page in the initial prompt. Ask follow-up questions
in the same chat.

## Preview

<div align="center">

**Search Engine Integration, Floating Windows, Conversation Branches**

![preview_google_floatingwindow_conversationbranch](screenshots/preview_google_floatingwindow_conversationbranch.jpg)

**Integration with Commonly Used Websites, Selection Tools**

![preview_reddit_selectiontools](screenshots/preview_reddit_selectiontools.jpg)

**Independent Conversation Page**

![preview_independentpanel](screenshots/preview_independentpanel.jpg)

**Git Analysis, Right Click Menu**

![preview_github_rightclickmenu](screenshots/preview_github_rightclickmenu.jpg)

**Video Summary**

![preview_youtube](screenshots/preview_youtube.jpg)

**Mobile Support**

![image](https://user-images.githubusercontent.com/13366013/225529110-9221c8ce-ad41-423e-b6ec-097981e74b66.png)

**Settings**

![preview_settings](screenshots/preview_settings.jpg)

</div>

## Credits

This project is based on one of my other repositories, [josStorer/chatGPT-search-engine-extension](https://github.com/josStorer/chatGPT-search-engine-extension)

[josStorer/chatGPT-search-engine-extension](https://github.com/josStorer/chatGPT-search-engine-extension) is forked
from [wong2/chat-gpt-google-extension](https://github.com/wong2/chat-gpt-google-extension) (I learned a lot from that)
and detached since 14 December of 2022

[wong2/chat-gpt-google-extension](https://github.com/wong2/chat-gpt-google-extension) is inspired
by [ZohaibAhmed/ChatGPT-Google](https://github.com/ZohaibAhmed/ChatGPT-Google) ([upstream-c54528b](https://github.com/wong2/chatgpt-google-extension/commit/c54528b0e13058ab78bfb433c92603db017d1b6b))

## Rapid-MLX (local inference)

[Rapid-MLX](https://rapidmlx.com) runs OpenAI-compatible inference on Apple Silicon Macs.
Install it with `pip install rapid-mlx`, then start a model with the extension origin allowed:

```sh
rapid-mlx serve qwen3.5-4b-4bit --cors-origins chrome-extension://eobbhoofkanlmddnplfhnmkfbnlhpbbo
```

That origin uses ChatGPTBox's Chrome Web Store ID. For an unpacked Chromium install,
replace the ID with the one shown in `chrome://extensions`. For Firefox, use
`--cors-origins moz-extension://<uuid>` with the extension's UUID from `about:debugging`.
Rapid-MLX rejects foreign `Origin` headers unless explicitly allowed.

In the popup, open **Modules > API Modes**, add a mode of type **Rapid-MLX (API)**,
enter the served model ID, and save. Select that mode in **General**. The default
Rapid-MLX endpoint is `http://127.0.0.1:8000/v1`; change it in General if needed.
Leave the API key blank unless you started the server with `--api-key`.
ChatGPTBox streams responses using `/chat/completions` relative to that base URL.

Local model IDs are entered manually. Obtain the exact ID from the server:

```sh
curl http://127.0.0.1:8000/v1/models
```

Use an `id` from the response's `data` array. No model is assumed by the extension.
