# Lumina Proxy API

This document describes the server-side proxy APIs used by the Lumina frontend to interact with OpenAI. The proxy keeps the API key server-side and provides both regular and streaming endpoints.

Base URL (development): `http://localhost:3001`

Notes:
- The server entrypoint for development is `server/run.ts` (which imports and starts the app exported from `server/server.ts`). The project uses a TS-first workflow and `start:server` runs the server via `ts-node` (no compiled `dist/` required in dev).
- During tests, the server runs with `NODE_ENV=test` and uses a deterministic mock OpenAI client (no real network calls). When running tests in Node, the frontend client uses an absolute proxy URL; set `API_BASE_URL` to override the default `http://localhost:3001`.
- Keep your `OPENAI_API_KEY` in `.env` for local development. The server will log a warning if the key is missing (unless `NODE_ENV=test`).
- The server `run.ts` now binds to `127.0.0.1` by default; set `HOST`/`PORT` env vars to override.
- Vite's dev proxy target was updated to `http://localhost:3001` to avoid IPv4/IPv6 resolution mismatches with `127.0.0.1`.
- `clarifyOnly` should be sent as a top-level boolean in the request body (not nested under `context`).
- Runtime default: streaming is enabled for `/api/chat` unless `stream: false` is provided. In test mode the mock client only streams when `{ stream: true }` is explicitly set.

Session start behavior:
- By default, on opening the Chats tab the app will check for the most-recent pending small action and run the follow-up flow before starting a new topic.
- The UI provides an explicit option `Start a New Coaching Session` (shown when a session is in progress or after saving). If the user selects this option the app will immediately return to the initial chat screen and will NOT run the follow-up check for pending actions.

Default streaming behavior:
- Streaming is enabled by default. When the frontend does not explicitly set `stream: false` in the `/api/chat` request, the proxy will attempt to stream the model output (or the frontend can call `/api/chat/stream` to receive SSE explicitly). The UI exposes a `Streaming Mode` toggle (default ON) so users can opt out per session.

Advice output formatting rules (important):
- Summary: 1–2 concise lines.
- Options: optional. If the model provides any option(s), each option MUST be formatted as `phrase: explanation` where `phrase` is a short label (few words) and `explanation` is one or two concise sentences explaining that option. For two alternatives, present them as `A) Phrase: explanation` and `B) Phrase: explanation`. For a single alternative, present it as `Option: Phrase: explanation`. If no alternatives are provided, omit the Options section entirely.
- Recommended small action (<=10 min): a single, concrete action the user can complete within ten minutes. Do not include numeric indexing or letter prefixes before the recommendation (no leading `1.`, `A)`, etc.). Advice responses must also never include numbered indices like `1.` or `2.` anywhere, and must never contain markdown headings such as `###`.

---

## POST /api/chat

Purpose: Send a chat request to the model and receive a full assistant response (non-streaming). This endpoint also accepts `stream: true`; in that case, the proxy will attempt to stream the model output (or the frontend can call `/api/chat/stream` to receive SSE explicitly).

Request JSON body (all keys optional except `userMessage`):
- `userMessage` (string) — the user's message / prompt
- `history` (array of messages) — conversation history used to build context (each message object should include `role` and `content`)
- `context` (object) — optional contextual hints the server includes in the system message. Typical fields used by frontend:
  - `category` (string)
  - `advice` (string)
  - `historyContext` (string)
  - `pendingPlan` (array|string)
- `clarifyOnly` (boolean) — if true, the server instructs the model to ask exactly one concise clarifying question and returns only that question (no advice/options/actions).
- `stream` (boolean) — if true, the server will try to stream back; the response will include `streamed: true` when streaming behavior was used.

Example request (clarify-only):

```bash
curl -X POST http://localhost:3001/api/chat \
  -H "Content-Type: application/json" \
  -d '{
    "userMessage":"I want to get more focused at work",
    "history": [],
    "context": { "category":"Focus", "advice":"Ask clarifying questions" },
    "clarifyOnly": true
  }'
```

Successful response (non-streaming):
- HTTP 200
- JSON body: `{ "text": "<assistant_text>", "streamed": false }`

Special-case: follow-up decision prompt
- For follow-up workflows, the frontend asks the model to return a strict JSON decision, e.g. the prompt:
  `Decide whether the action should be marked "completed" or remain "pending". Respond with a JSON object exactly like {"status":"completed"|"pending","reason":"brief explanation"} and nothing else.`
- The server will forward the model output; the frontend should attempt to parse JSON out of the returned `text` and fall back to regex extraction if needed.

Error responses:
- 500: server-side error (missing OpenAI key or unexpected error)
- 502: OpenAI API error (details provided when available)

Notes:
- Use `clarifyOnly: true` to implement step 2 of the session flow: the model asks exactly one concise clarifying question based on the user's initial question. The intended session flow is:

  1. User asks a question
  2. OpenAI API asks exactly 1 clarifying question based on the user's initial question (`clarifyOnly: true`)
  3. Get user's reply
  4. Combine user's question and clarification response so that OpenAI API will produce coaching advice.

---

## POST /api/chat/stream

Purpose: Explicit Server-Sent Events (SSE) streaming endpoint. Returns assistant output as SSE `data:` chunks to the client. When OpenAI streaming is supported, the proxy will proxy streaming; otherwise the proxy computes a non-streaming completion and emits it in small chunks to simulate streaming.

Request JSON body: same fields as `/api/chat` (the server honors `clarifyOnly` and `stream` flags).

Response:
- Content-Type: `text/event-stream`
- A sequence of SSE events with `data: <chunk>` lines. When streaming completes, the server emits an `event: done` with `data: [DONE]`.

SSE chunk format (examples):
- `data: <text chunk>\n\n` (repeat)
- `event: done\ndata: [DONE]\n\n` (end marker)

Client behavior (recommended):
- Use `fetch` or EventSource to open a streaming connection. If using `fetch`, read the response body as a ReadableStream and parse chunks; `services/openaiService.ts` provides an `onChunk` callback that the frontend uses to render incrementally.

Error handling:
- If streaming initiation fails, the server falls back to a non-streaming completion and sends the full text split into smaller SSE chunks.
- 502 indicates an OpenAI API error.

---

## POST /api/plan

Purpose: Generate an action plan (3–5 concrete steps) from a conversation history. The server instructs the model to return a JSON object like `{ "actions": ["step1", "step2"] }`.

Request JSON body:
- `history` (array) — the chat history to summarize into actions
- `systemInstruction` (string, optional) — extra system instruction text

Example request:

```bash
curl -X POST http://localhost:3001/api/plan \
  -H "Content-Type: application/json" \
  -d '{ "history": [ { "role": "user", "content": "I keep getting distracted" } ] }'
```

Successful response:
- HTTP 200
- JSON body: `{ "actions": ["Action 1", "Action 2", ...] }`

Notes:
- The server tries to parse JSON out of whatever the model returns. If parsing fails, it returns an empty `actions` array.

---

## Test-mode and integration guidance

- When `NODE_ENV === 'test'` the server uses a deterministic mock OpenAI client (no network calls). Integration tests should import the Express `app` directly from `server/server.ts` (or `server/server` without extension) and use `supertest(app)`.
- The server file `server/server.ts` exports the `app` instance for tests; to run the dev server use `node dist/server/run.js` after compiling with `pnpm run build:server` (the repo also includes `server/run.ts` for local development if you prefer running via ts-node).
- The frontend test helpers and `services/openaiService.ts` look for `API_BASE_URL` when running in Node/tests. Set `API_BASE_URL` to the proxy URL if you run tests against a non-default host.

### Request/Response Schemas & Validation

The proxy validates incoming requests using `zod`. The canonical TypeScript interfaces are available at `server/types.ts` and the runtime `zod` validators live in `server/validators.ts`.

Key request shapes:

- `ChatRequest` (partial):

```ts
interface ChatRequest {
  userMessage: string; // required
  history?: { role: string; content: string }[];
  context?: {
    category?: string;
    advice?: string;
    historyContext?: string;
    pendingPlan?: string[] | string;
    useStreaming?: boolean;
  };
  clarifyOnly?: boolean;
  stream?: boolean;
}
```

- `PlanRequest` (partial):

```ts
interface PlanRequest {
  history?: { role: string; content: string }[];
  systemInstruction?: string;
}
```

Validation behavior:
- Requests that fail validation return HTTP 400 with a JSON body `{ error: 'Invalid request', details: <zod error format> }`.
- Use the TypeScript interfaces in `server/types.ts` to type client code if you want compile-time guarantees.


Example integration test flow (high level):
1. Set `process.env.NODE_ENV = 'test'` before importing the server.
2. Import `app` from `server/server.ts` (or `server/server`) and call `supertest(app).post('/api/chat').send({...})`.
3. Assert the returned JSON or SSE behavior. Example deterministic responses used in tests:
  - Clarify-only question: `Did you complete the small action? (Yes/No/Partially)`
  - Decision JSON: `{"status":"completed","reason":"User indicated completion in follow-up."}`

---

## Running & scripts

- Start proxy (dev):

```bash
pnpm run start:server
```

- Start frontend (dev):

```bash
pnpm run dev
```

- Run tests (unit + integration):

```bash
pnpm exec vitest run --run
```

Or run in watch mode:

```bash
pnpm exec vitest --watch
```

---

## Root GET /

Purpose: Small HTML status page to quickly confirm the proxy is running and link to API endpoints.

Response: small HTML page with links to `POST /api/chat` and `POST /api/plan`.

---

## Error codes and debugging

- 500: Internal server error (check server logs). Common causes: missing `OPENAI_API_KEY`.
- 502: Bad gateway / OpenAI error. The server will try to include `details` from the OpenAI response if available.

Server logs:
- The server logs OpenAI SDK errors and internal exceptions to the console; check terminal where `pnpm run start:server` is running.

---

## Tips for development

- Keep your OpenAI API key in `.env` as `OPENAI_API_KEY` and restart the server after changes.
- Use `pnpm run start:server` to run the proxy and `pnpm run dev` to run the frontend.
- The frontend expects the proxy at `http://127.0.0.1:3001` (see `vite.config.ts` proxy setting).

---

Below are canonical TypeScript interface excerpts and programmatic client examples you can copy into your codebase.

---

## Typed interfaces (server)

The canonical request/response interfaces live in `server/types.ts`. Example excerpts:

```ts
// server/types.ts (excerpt)
export interface ChatRequestContext {
  category?: string;
  advice?: string;
  historyContext?: string;
  pendingPlan?: string[] | string;
  useStreaming?: boolean;
  systemInstruction?: string | undefined;
}

export interface ChatRequest {
  userMessage: string;
  history?: Array<{ role: string; content: string }>;
  context?: ChatRequestContext;
  clarifyOnly?: boolean;
  stream?: boolean;
}

export interface ChatResponse {
  text: string;
  streamed?: boolean;
}

export interface PlanRequest {
  history?: Array<{ role: string; content: string }>;
  systemInstruction?: string;
}

export interface PlanResponse {
  actions: string[];
}
```

Use these types to get compile-time guarantees if you call the proxy directly from TypeScript code.

---

## Programmatic client examples

Below are copy-pasteable examples showing how to call the proxy from Node or the browser and how to use the frontend helpers in `services/openaiService.ts`.

1) Fetch example (Node/browser): clarify-only request

```ts
// Node: set API_BASE_URL to the proxy URL, e.g. process.env.API_BASE_URL
const base = process.env.API_BASE_URL || 'http://localhost:3001';

const res = await fetch(`${base}/api/chat`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    userMessage: 'I want to be less distracted at work',
    history: [],
    context: { category: 'Focus', advice: 'Ask clarifying questions' },
    clarifyOnly: true
  })
});

const json = await res.json();
console.log('Clarifying question:', json.text);
```

2) Using the built-in helpers (`services/openaiService.ts`)

```ts
import { callLumina, generateActionPlan } from './services/openaiService';
import { ChatMessage } from './types';

// Ask a clarifying question (non-streaming)
const reply = await callLumina(
  process.env.API_KEY || '',
  'I want to get less distracted',
  [] as ChatMessage[],
  { category: 'Focus', advice: 'Ask clarifying questions' },
  { stream: false, clarifyOnly: true }
);
console.log('Clarifier:', reply);

// Generate an action plan from a conversation
const history: ChatMessage[] = [ { role: 'user', content: 'I keep getting distracted', timestamp: new Date().toISOString() } as any ];
const plan = await generateActionPlan(process.env.API_KEY || '', history);
console.log('Plan actions:', plan);
```

3) Follow-up decision parsing (example):

```ts
// Suppose you received a text response that should be a JSON decision
const decisionText = await callLumina(apiKey, decisionPrompt, history, { category: 'Follow-up', advice: 'Decide completion' });

let decision = null;
try {
  decision = JSON.parse(decisionText);
} catch (e) {
  const m = decisionText.match(/\{[\s\S]*\}/);
  if (m) decision = JSON.parse(m[0]);
}

if (decision?.status === 'completed') {
  // mark completed locally
} else {
  // keep pending
}
```

These snippets demonstrate both low-level `fetch` usage and the convenience helpers in the repo. Use `ChatRequest` / `PlanRequest` types from `server/types.ts` when building TypeScript callers.
