import { describe, it, expect, vi } from 'vitest';
import { callLumina } from '../../services/openaiService';

describe('callLumina clarifyOnly flag', () => {
  it('sends clarifyOnly at top-level in request body', async () => {
    let capturedBody: any = null;
    (globalThis as any).fetch = vi.fn(async (url: string, opts?: any) => {
      capturedBody = JSON.parse(opts.body);
      return Promise.resolve({ ok: true, json: async () => ({ text: 'Did you complete it?' }) });
    });

    const res = await callLumina('fake', 'Please help', [], { category: 'Test', advice: 'Help', useStreaming: false }, { stream: false, clarifyOnly: true });

    expect(res).toBe('Did you complete it?');
    expect(capturedBody).toBeTruthy();
    expect(capturedBody.clarifyOnly).toBe(true);
    // clarifyOnly must NOT be nested inside context
    expect(capturedBody.context).toBeTruthy();
    expect(capturedBody.context.clarifyOnly).toBeUndefined();
  });
});
