import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MessageRole } from '../types';

// Mock the openai package
vi.mock('openai', () => {
  return {
    default: class OpenAIMock {
      chat = {
        completions: {
          create: async (opts: any) => {
            // If prompt asks for JSON with actions, return a JSON string
            const lastMsg = opts.messages?.slice(-1)?.[0]?.content || '';
            if (lastMsg.includes('Return a JSON object')) {
              return { choices: [{ message: { content: JSON.stringify({ actions: ['step1', 'step2'] }) } }] };
            }
            return { choices: [{ message: { content: 'Acknowledged: ' + (lastMsg.slice(0, 50)) } }] };
          }
        }
      };
    }
  };
});

import { generateActionPlan, callLumina } from '../services/openaiService';

describe('openaiService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Mock fetch used by openaiService to call the local proxy
    (globalThis as any).fetch = vi.fn((url: string, opts?: any) => {
      if (String(url).endsWith('/api/plan')) {
        return Promise.resolve({ ok: true, json: async () => ({ actions: ['step1', 'step2'] }) });
      }
      if (String(url).endsWith('/api/chat')) {
        return Promise.resolve({ ok: true, json: async () => ({ text: 'Assistant reply' }) });
      }
      if (String(url).includes('/api/chat/stream')) {
        // provide a simple reader that yields a single chunk and then closes
        const text = 'Assistant streaming reply';
        const encoder = new TextEncoder();
        const bytes = encoder.encode(text);
        let sent = false;
        const reader = {
          read: async () => {
            if (sent) return { done: true, value: undefined };
            sent = true;
            return { done: false, value: bytes };
          }
        };
        return Promise.resolve({ ok: true, body: { getReader: () => reader } });
      }
      return Promise.resolve({ ok: false, statusText: 'not found' });
    });
  });

  it('parses action plan JSON from model', async () => {
    const actions = await generateActionPlan('fake-key', [{ role: MessageRole.USER, content: 'hello', timestamp: new Date().toISOString() }]);
    expect(Array.isArray(actions)).toBe(true);
    expect(actions.length).toBe(2);
    expect(actions[0]).toBe('step1');
  });

  it('callLumina returns assistant text', async () => {
    const res = await callLumina('fake-key', 'My issue', [], { category: 'Test', advice: 'Help' });
    expect(typeof res).toBe('string');
    expect(res.length).toBeGreaterThan(0);
  });
});
