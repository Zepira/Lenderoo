import { describe, expect, it } from '@jest/globals';
import {
  MAX_REPORT_DETAILS,
  REPORT_REASONS,
  blockConfirmMessage,
  reportError,
  reportRow,
  reportTitle,
  reportedPerson,
  type ReportTarget,
} from '../safety';

const person: ReportTarget = { kind: 'person', userId: 'u1', name: 'Ahmed' };
const item: ReportTarget = { kind: 'item', itemId: 'i1', itemName: 'Tent', ownerId: 'u2', ownerName: 'Priya' };

describe('REPORT_REASONS', () => {
  it('matches the database CHECK constraint', () => {
    expect(REPORT_REASONS.map((r) => r.key)).toEqual(['photo', 'text', 'harassment', 'spam', 'other']);
  });
});

describe('reportTitle', () => {
  it('names the person or the item', () => {
    expect(reportTitle(person)).toBe('Report Ahmed');
    expect(reportTitle(item)).toBe('Report "Tent"');
  });
});

describe('reportedPerson', () => {
  it('is the person, or the item\'s owner', () => {
    expect(reportedPerson(person)).toEqual({ id: 'u1', name: 'Ahmed' });
    expect(reportedPerson(item)).toEqual({ id: 'u2', name: 'Priya' });
  });
});

describe('reportError', () => {
  it('needs a reason', () => {
    expect(reportError(null, 'anything')).toBe('Choose a reason.');
  });
  it('accepts a reason with no details', () => {
    expect(reportError('photo', '')).toBeNull();
    expect(reportError('spam', '   ')).toBeNull();
  });
  it('needs details for "Something else"', () => {
    expect(reportError('other', '  ')).toBe("Tell us what's wrong.");
    expect(reportError('other', 'Rude description')).toBeNull();
  });
  it('limits the length', () => {
    expect(reportError('text', 'x'.repeat(MAX_REPORT_DETAILS))).toBeNull();
    expect(reportError('text', 'x'.repeat(MAX_REPORT_DETAILS + 1))).toMatch(/under/);
  });
});

describe('reportRow', () => {
  it('reports a person', () => {
    expect(reportRow(person, 'harassment', '')).toEqual({ reason: 'harassment', details: null, reported_user_id: 'u1' });
  });
  it('reports an item and its owner, trimming details', () => {
    expect(reportRow(item, 'photo', '  not the item  ')).toEqual({
      reason: 'photo',
      details: 'not the item',
      item_id: 'i1',
      reported_user_id: 'u2',
    });
  });
});

describe('blockConfirmMessage', () => {
  it('explains what blocking does', () => {
    const msg = blockConfirmMessage('Ahmed', false);
    expect(msg).toMatch(/^Ahmed won't be able to find you/);
    expect(msg).toMatch(/won't be told/);
    expect(msg).not.toMatch(/returned/);
  });
  it('mentions open loans when there are some', () => {
    expect(blockConfirmMessage('Ahmed', true)).toMatch(/stay listed until they're returned/);
  });
});
