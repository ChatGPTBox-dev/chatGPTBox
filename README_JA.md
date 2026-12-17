# LumoPage

LumoPage は、AI チャット、ページ・選択範囲のツール、サイト別統合を提供する Chromium
ブラウザー拡張機能です。

[English](README.md) · [简体中文](README_ZH.md) · [日本語](README_JA.md) ·
[Indonesia](README_IN.md) · [Türkçe](README_TR.md)

LumoPage は独立した製品です。旧 ChatGPTBox の設定、会話、認証情報、バックアップについて、
専用の移行手段や互換性の保証は提供しません。

## 機能

- <kbd>Ctrl</kbd>+<kbd>B</kbd> または <kbd>Cmd</kbd>+<kbd>B</kbd> でページ上に AI
  チャットを開きます。
- 選択ツールとコンテキストメニューで、翻訳、要約、文章の改善、コード説明、カスタム
  プロンプトなどを実行できます。
- 独立パネルと Chromium サイドパネルで会話を続けられます。
- 対応する AI プロバイダー、Web アカウントモード、OpenAI 互換のカスタムエンドポイントを
  設定できます。
- 検索エンジン、GitHub、GitLab、Reddit、StackOverflow、Zhihu、Bilibili、YouTube などの
  サイト統合を利用できます。
- 対応する Bilibili と YouTube の動画を要約できます。音声文字起こしにはタスクごとの確認が
  必要です。
- 会話内容の保存やコピー、コードと数式のレンダリング、表示言語の選択に対応します。

## 要件

- Chrome または Edge 125 以降。
- 開発とビルドには Node.js 22 以降が必要です。

## ビルドとインストール

```bash
npm ci
npm run build
```

`chrome://extensions` または `edge://extensions` で `build/chromium/` をパッケージ化
されていない拡張機能として読み込みます。本番ビルドでは、
`build/chromium-without-katex-and-tiktoken/` に最小バリアントも生成されます。

プロバイダーの認証情報は拡張機能の設定で入力します。AI 機能を実行すると、関連する
プロンプト、ページ、選択範囲の内容が設定済みのプロバイダーに送信されます。利用前に各
プロバイダーの利用規約を確認してください。

## 開発

```bash
npm run dev       # ウォッチモードの開発ビルド
npm run pretty    # ソースを整形
npm run lint      # ESLint を実行
npm test          # Node テストスイートを実行
```

アーキテクチャ、ビルドバリアント、テスト、セキュリティ要件、手動スモークテストについては
[AGENTS.md](AGENTS.md) を参照してください。

## コントリビューション

変更範囲、検証、問題報告のガイドラインは[コントリビューションガイド](.github/CONTRIBUTING.md)を
参照してください。

## ライセンスと帰属表示

LumoPage は [MIT ライセンス](LICENSE)で提供されます。第三者の帰属表示は
[THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES) に記載されています。
