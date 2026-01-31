## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies (we recommend `pnpm` to avoid optional native binding issues):
   `pnpm install`
2. Set the `OPENAI_API_KEY` in [.env.local](.env.local) to your OpenAI API key
3. Start the local proxy server (keeps your API key on the server):
   `pnpm run start:server`
   
   Note: `start:server` runs the server using TypeScript directly via `ts-node` (no build step).
   Ensure `ts-node` is installed in `devDependencies` (the repo uses `pnpm exec ts-node server/run.ts`).
4. In another terminal, run the frontend dev server:
   `pnpm run dev`

Notes on defaults:
- Streaming mode is enabled by default in the app and the proxy. The UI exposes a `Streaming Mode` toggle (default ON) to opt out per session. Tests run with `NODE_ENV=test` and will only use streaming when a request explicitly sets `stream: true`.
- Advice output formatting rules enforced by the backend and documented in `docs/API.md`: options should be formatted as `Phrase: explanation` (one or two sentences), recommended small actions must not include numeric or letter prefixes, and responses must not contain markdown headings like `###`.
