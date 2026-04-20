# Rito Labeler Stack

[English](#english) | [日本語](#日本語)

---

## English

### 🚀 What is this?
A zero-config tool to set up your own  **Integrated Server (PDS + Labeler)** on Cloudflare Workers with a single command.

### 🛠️ Quick Start
Create a new directory and run the following command:

```bash
mkdir my-rito-labeler
cd my-rito-labeler
npx @rito-blue/labeler@latest setup
```

After setup, run `pnpm build && pnpm run deploy` to go live.

### 📖 Details & Developer Docs
For detailed configuration, authentication, and architecture, please refer to the package READMEs.

- [Backend (PDS + Labeler Core)](packages/labeler/README.md)
- [Frontend (Upcoming)](packages/frontend/README.md)

---

## 日本語

### 🚀 これは何か？
コマンド一発で、自分専用の **統合サーバー（PDS + Labeler）** が Cloudflare Workers 上に構築できるツールです。

### 🛠️ クイックスタート
新しいディレクトリを作成して、以下のコマンドを実行するだけです：

```bash
mkdir my-rito-labeler
cd my-rito-labeler
npx @rito-blue/labeler@latest setup
```

セットアップ完了後、`pnpm build && pnpm run deploy` でデプロイが完了します。

### 📖 詳細と開発者向けドキュメント
バックエンドの詳細な設定、認証、アーキテクチャについては、各パッケージの README を参照してください。

- [バックエンド (PDS + Labeler 本体) の詳細](packages/labeler/README.md)
- [フロントエンド (開発中)](packages/frontend/README.md)

## License
MIT
