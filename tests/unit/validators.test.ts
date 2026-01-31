import { describe, it, expect } from 'vitest';
import { validateChatRequest, validatePlanRequest } from '../../server/validators';

describe('server validators', () => {
  it('accepts a valid chat request', () => {
    const req = {
      userMessage: 'Hello coach',
      history: [{ role: 'user', content: 'earlier' }],
      context: { category: 'Focus', pendingPlan: ['a'] },
      clarifyOnly: false,
      stream: false
    };
    const r = validateChatRequest(req);
    expect(r.ok).toBe(true);
    expect(r.value.userMessage).toBe('Hello coach');
  });

  it('rejects an invalid chat request (missing userMessage)', () => {
    const req = { history: [{ role: 'user', content: 'x' }] };
    const r = validateChatRequest(req as any);
    expect(r.ok).toBe(false);
  });

  it('accepts a valid plan request', () => {
    const req = { history: [{ role: 'user', content: 'I get distracted' }] };
    const r = validatePlanRequest(req);
    expect(r.ok).toBe(true);
    expect(Array.isArray(r.value.history)).toBe(true);
  });

  it('rejects an invalid plan request (wrong type in history)', () => {
    const req = { history: [{ role: 'user', content: 123 }] } as any;
    const r = validatePlanRequest(req);
    expect(r.ok).toBe(false);
  });
});
