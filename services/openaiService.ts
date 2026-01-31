import { ChatMessage } from '../types';

export type CallLuminaOptions = {
  stream?: boolean;
  clarifyOnly?: boolean;
  onChunk?: (chunk: string) => void;
};

export const callLumina = async (
  _apiKey: string,
  userMessage: string,
  history: ChatMessage[],
  context: { category: string; advice: string; historyContext?: string; pendingPlan?: string[]; useStreaming?: boolean },
  opts?: CallLuminaOptions
): Promise<string> => {
  const useStream = opts?.stream ?? context.useStreaming ?? true;
  const body = { userMessage, history, context: { ...context, systemInstruction: undefined }, clarifyOnly: opts?.clarifyOnly ?? false };

  // Determine fetch base: in Node (tests) we need an absolute URL; in browser, keep relative so Vite proxy works.
  const isNode = typeof window === 'undefined' || typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';
  const base = isNode ? (process.env.API_BASE_URL || 'http://localhost:3001') : '';

  if (useStream) {
    const resp = await fetch(`${base}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });

    if (!resp.ok) {
      const err = await resp.json().catch(() => ({ error: resp.statusText }));
      throw new Error(err?.error || resp.statusText || 'OpenAI proxy error');
    }

    const reader = resp.body?.getReader();
    if (!reader) throw new Error('Streaming not supported by environment');

    let done = false;
    let full = '';
    const decoder = new TextDecoder();
    while (!done) {
      const { value, done: d } = await reader.read();
      done = d;
      if (value) {
        const text = decoder.decode(value, { stream: true });
        // SSE servers may send multiple events; split on double-newline
        const parts = text.split(/\n\n/).filter(Boolean);
        for (const p of parts) {
          if (p.includes('event: done')) continue;
          const line = p.replace(/^data:\s?/, '').replace(/\\n/g, '\n');
          full += line;
          if (opts?.onChunk) opts.onChunk(line);
        }
      }
    }

    return full;
  }

  const resp = await fetch(`${base}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, stream: false })
  });

  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ error: resp.statusText }));
    throw new Error(err?.error || resp.statusText || 'OpenAI proxy error');
  }

  const data = await resp.json();
  return data.text || '';
};

export const generateActionPlan = async (_apiKey: string, history: ChatMessage[]): Promise<string[]> => {
  const isNode = typeof window === 'undefined' || typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';
  const base = isNode ? (process.env.API_BASE_URL || 'http://localhost:3001') : '';
  const resp = await fetch(`${base}/api/plan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ history, systemInstruction: undefined })
  });

  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ error: resp.statusText }));
    console.error('Plan proxy error', err);
    return [];
  }

  const data = await resp.json();
  return data.actions || [];
};
