import { beforeEach, describe, expect, it } from 'vitest';
import { loadActionItems, addActionItem, getMostRecentPending, markCompleted, touchFollowUp, createSmallFollowUp } from '../services/actions';

describe('actions service', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('adds and loads action items', () => {
    const a = addActionItem({ text: 'Test action', status: 'pending' as const, sourceSessionId: 's1' });
    const items = loadActionItems();
    expect(items.length).toBe(1);
    expect(items[0].actionId).toBe(a.actionId);
    expect(items[0].text).toBe('Test action');
  });

  it('returns most recent pending by oldest followUp or createdAt', () => {
    addActionItem({ text: 'A1', status: 'pending' as const, createdAt: new Date(2023, 1, 1).toISOString(), sourceSessionId: 's' });
    addActionItem({ text: 'A2', status: 'pending' as const, createdAt: new Date(2023, 6, 1).toISOString(), sourceSessionId: 's' });
    const most = getMostRecentPending();
    expect(most).toBeTruthy();
    expect(most?.text).toBe('A1');
  });

  it('marks completed and sets completedAt', () => {
    const a = addActionItem({ text: 'Complete me', status: 'pending' as const, sourceSessionId: 's' });
    const updated = markCompleted(a.actionId as string) as any;
    expect(updated.status).toBe('completed');
    expect(updated.completedAt).toBeTruthy();
  });

  it('touches follow up timestamp', () => {
    const a = addActionItem({ text: 'Touch me', status: 'pending' as const, sourceSessionId: 's' });
    const before = a.lastFollowUpAt;
    const updated = touchFollowUp(a.actionId as string) as any;
    expect(updated.lastFollowUpAt).toBeTruthy();
    expect(updated.lastFollowUpAt).not.toBe(before);
  });

  it('creates small follow up linked to original', () => {
    const orig = addActionItem({ text: 'Orig', status: 'pending' as const, sourceSessionId: 's' });
    const small = createSmallFollowUp(orig as any, 'Tiny step');
    const items = loadActionItems();
    expect(items.find(i => i.actionId === small.actionId)).toBeTruthy();
    expect(small.text).toContain('Tiny');
  });
});
