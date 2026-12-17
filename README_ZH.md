# LumoPage

LumoPage 是一款 Chromium 浏览器扩展，提供 AI 对话、页面与划词工具以及站点集成功能。

[English](README.md) · [简体中文](README_ZH.md) · [日本語](README_JA.md) ·
[Indonesia](README_IN.md) · [Türkçe](README_TR.md)

LumoPage 是独立产品，不为旧版 ChatGPTBox 设置、对话、凭据或备份提供专门的迁移路径或兼容性保证。

## 功能

- 使用 <kbd>Ctrl</kbd>+<kbd>B</kbd> 或 <kbd>Cmd</kbd>+<kbd>B</kbd> 在页面中打开 AI 对话。
- 通过划词工具和右键菜单执行翻译、总结、润色、代码解释及自定义提示词等任务。
- 在独立面板和 Chromium 侧边栏中继续对话。
- 配置受支持的 AI 提供商、网页账号模式以及 OpenAI 兼容的自定义接口。
- 使用搜索引擎及 GitHub、GitLab、Reddit、StackOverflow、知乎、哔哩哔哩和 YouTube 等站点集成。
- 总结受支持的哔哩哔哩和 YouTube 视频；每项音频转录任务均需单独确认。
- 保存或复制对话内容，渲染代码和数学公式，并设置首选语言。

## 环境要求

- Chrome 或 Edge 125 及以上版本。
- 开发和构建需要 Node.js 22 及以上版本。

## 构建与安装

```bash
npm ci
npm run build
```

在 `chrome://extensions` 或 `edge://extensions` 中将 `build/chromium/` 加载为已解压的扩展。
生产构建还会在 `build/chromium-without-katex-and-tiktoken/` 生成精简版本。

提供商凭据通过扩展设置填写。调用 AI 功能时，相关提示词、页面或选区内容会发送至所配置的
提供商。使用这些功能前，请查阅相应提供商的服务条款。

## 开发

```bash
npm run dev       # 监听模式的开发构建
npm run pretty    # 格式化源文件
npm run lint      # 运行 ESLint
npm test          # 运行 Node 测试套件
```

架构、构建变体、测试、安全要求和扩展手动冒烟测试说明请参阅 [AGENTS.md](AGENTS.md)。

## 参与贡献

改动范围、验证方式和问题报告要求请参阅[贡献指南](.github/CONTRIBUTING.md)。

## 许可与署名

LumoPage 采用 [MIT 许可证](LICENSE)。第三方署名记录于
[THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES)。
