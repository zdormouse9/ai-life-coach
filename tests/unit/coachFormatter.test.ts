import { describe, it, expect } from 'vitest';
import { parseAdvice, formatAdvice } from '../../services/coachFormatter';

describe('coachFormatter', () => {
  it('parses and formats a well-formed advice text', () => {
    const raw = `Summary: Keep it brief.\nOptions:\n  A) Do X: A quick action to try.\n  B) Do Y: A brief alternative to consider.\nRecommended small action (<=10 min):\n  - Take 5 minutes to try X.`;
    const parsed = parseAdvice(raw);
    const formatted = formatAdvice(parsed);
    expect(formatted).toContain('Summary: Keep it brief.');
    expect(formatted).toContain('Options:');
    expect(formatted).toContain('Recommended small action');
    // Ensure no numeric indices like '1.' or heading markers '###' are present
    expect(formatted).not.toMatch(/\b\d+\./);
    expect(formatted).not.toContain('###');
    // Ensure options contain a colon separating phrase and explanation
    expect(formatted).toMatch(/A\)\s+[^:]+:\s+.+/);
    expect(formatted).toMatch(/B\)\s+[^:]+:\s+.+/);
  });

  it('omits Options section when none provided and formats single option correctly', () => {
    const rawNone = `Summary: Quick tip.\nRecommended small action (<=10 min):\n  - Do a 2-minute walk.`;
    const parsedNone = parseAdvice(rawNone);
    const formattedNone = formatAdvice(parsedNone);
    expect(formattedNone).toContain('Summary: Quick tip.');
    expect(formattedNone).not.toContain('Options:');
    expect(formattedNone).not.toMatch(/\b\d+\./);
    expect(formattedNone).not.toContain('###');

    const rawOne = `Summary: One option.\nOptions:\n  A) Try standing up for 2 minutes: A short physical reset.\nRecommended small action (<=10 min):\n  - Stand for 2 minutes.`;
    const parsedOne = parseAdvice(rawOne);
    const formattedOne = formatAdvice(parsedOne);
    expect(formattedOne).toMatch(/Option:\s+[^:]+:\s+.+/);
    expect(formattedOne).not.toMatch(/\b\d+\./);
    expect(formattedOne).not.toContain('###');
  });
});
