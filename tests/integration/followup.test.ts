import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';

process.env.NODE_ENV = 'test';
import app from '../../server/server';

describe('follow-up integration', () => {
  it('returns a clarifying question when clarifyOnly is requested', async () => {
    const res = await request(app)
      .post('/api/chat')
      .send({ userMessage: 'Please review', history: [], context: {}, clarifyOnly: true });
    expect(res.status).toBe(200);
    expect(res.body.text).toContain('Did you complete');
  });

  it('returns a JSON decision when asked to decide', async () => {
    const decisionPrompt = 'Decide whether the action should be marked';
    const res = await request(app)
      .post('/api/chat')
      .send({ userMessage: decisionPrompt, history: [], context: {} });
    expect(res.status).toBe(200);
    expect(res.body.text).toContain('{');
    const parsed = JSON.parse(res.body.text);
    expect(parsed.status).toBe('completed');
  });
});
