import { describe, it, expect } from 'vitest';
import { createSmallFollowUp, loadActionItems, markCompleted, touchFollowUp } from '../../services/actions';

describe('actions service', () => {
  it('creates and manages small follow-ups', () => {
    const origin = { actionId: 'test-1', text: 'Do thing', category: 'General', createdAt: new Date().toISOString(), status: 'pending' } as any;
    const small = createSmallFollowUp(origin, 'Small step (<=10 min): Try X');
    expect(small.text).toContain('Small step');
    // touch and markCompleted should not throw
    touchFollowUp(origin.actionId);
    markCompleted(origin.actionId);
  });
});
