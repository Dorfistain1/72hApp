import { describe, expect, it } from 'vitest';
import { feedbackAsText, type Feedback } from '../src/core';

const item: Feedback = {
  id: 'abc123',
  kind: 'bug',
  about: 'app',
  text: 'The Sync button does nothing.\nIt stays grey.',
  page: 'Dev app',
  status: 'new',
  sentBy: 'uid-1',
  author: 'Jana',
  sentAt: new Date('2026-10-10T12:30:00Z'),
};

describe('feedbackAsText', () => {
  it('carries the kind, what it is about, where, who, when and the whole text', () => {
    expect(feedbackAsText(item)).toBe(
      [
        'Kind: bug',
        'About: the app (the Citizens’ phone app)',
        'Where: Dev app',
        'From: Jana',
        'Sent: 2026-10-10T12:30:00.000Z',
        'Status: new',
        'Id: abc123',
        '',
        'The Sync button does nothing.',
        'It stays grey.',
      ].join('\n'),
    );
  });

  it('names a suggestion about the Studio', () => {
    const text = feedbackAsText({ ...item, kind: 'suggestion', about: 'studio' });
    expect(text).toContain('Kind: suggestion');
    expect(text).toContain('About: the Studio (the website where the team writes the cards)');
  });
});
