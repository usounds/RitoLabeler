# Rito Labeler

[![npm version](https://img.shields.io/npm/v/@rito-blue/labeler.svg?style=flat-square)](https://www.npmjs.com/package/@rito-blue/labeler)
[![license](https://img.shields.io/npm/l/@rito-blue/labeler.svg?style=flat-square)](https://github.com/usounds/RitoLabeler/blob/main/LICENSE)

Lightweight Bluesky/ATProto labeler server designed for **Cloudflare Workers**. 
Fast, serverless, and easy to deploy.

## Features

- 🚀 **Serverless**: Built for Cloudflare Workers (Hono + Durable Objects).
- 🛠️ **CLI Setup**: Interactive CLI to handle PDS registration and deployment in minutes.
- 🧊 **Ozone Compatible**: Full support for `emitEvent`, `queryStatuses`, and more, making it a perfect backend for Ozone.
- 🛡️ **JWT Auth**: Robust authentication for moderator actions.

## Quick Start

### 1. Initialize your project

Create a new directory and initialize a npm package:

```bash
mkdir my-labeler
cd my-labeler
npx @rito-blue/labeler@latest setup
```

Follow the prompts to enter your Handle, Master Password, and labeler endpoint URL.

### 2. Deploy

Deploy to your Cloudflare account:

```bash
pnpm build && pnpm run deploy
```

## CLI Commands

- `npx labeler setup`: Interactive setup and PDS registration.
- `npx labeler deploy`: Build and deploy to Cloudflare Workers.

## Architecture

Rito Labeler uses:
- **Hono**: High-performance web framework.
- **Durable Objects**: For state management and label indexing.

## License

MIT License - Copyright (c) 2026 usounds.work

## Contributing

Vulnerabilities should be reported via Bluesky [@usounds.work](https://bsky.app/profile/usounds.work).
