import { describe, it, expect } from 'vitest';
import request from 'supertest';

process.env.NODE_ENV = 'test';
import app from '../../server/server';

describe('streaming integration', () => {
  it('streams via /api/chat when stream:true', async () => {
    const res = await request(app)
      .post('/api/chat')
      .send({ userMessage: 'Give me a summary', history: [], context: {}, stream: true });

    expect(res.status).toBe(200);
    // streaming endpoint should return SSE style content
    expect(res.header['content-type']).toMatch(/text\/event-stream/);
    expect(res.text).toContain('data:');
    expect(res.text).toContain('Summary');
  });

  it('streams via /api/chat/stream', async () => {
    const res = await request(app)
      .post('/api/chat/stream')
      .send({ userMessage: 'Give me a summary', history: [], context: {} });

    expect(res.status).toBe(200);
    expect(res.header['content-type']).toMatch(/text\/event-stream/);
    expect(res.text).toContain('data:');
    expect(res.text).toContain('Summary');
  });
});
