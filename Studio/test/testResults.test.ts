import { describe, expect, it } from 'vitest';
import {
  answersCsv,
  configurationKey,
  summarize,
  summaryCsv,
  toCsv,
  type Rating,
  type TestAnswer,
  type TestConfiguration,
  type TestRun,
} from '../src/core';

// What the results page and its CSV files make of a Test Run's answers and Ratings.

const cpu: TestConfiguration = { model: 'Gemma-4-E2B-it', engine: 'skills', accelerator: 'CPU', allowGuesses: false };
const gpu: TestConfiguration = { ...cpu, engine: 'card_search', accelerator: 'GPU', allowGuesses: true };

const state = { knowledgeBaseHash: 'sha256:abc', releaseNumber: 3, appVersion: '1.0.21-dev', phone: 'samsung SM-A556B' };

const run: TestRun = {
  id: 'run-1',
  testSet: 'set-1',
  testSetName: 'Blackout',
  configurations: [cpu, gpu],
  cases: 2,
  ...state,
  savedBy: 'jana',
  savedAt: new Date('2026-10-12T10:00:00Z'),
  answers: 4,
};

function answer(id: string, change: Partial<TestAnswer>): TestAnswer {
  return {
    id,
    testCase: 'case-1',
    order: 0,
    question: 'Nejde proud, co mám dělat?',
    language: 'cs',
    persona: null,
    expectedCards: ['blackout'],
    mustSay: [],
    mustNotSay: [],
    configuration: cpu,
    text: 'Rozsviťte baterku.',
    sourceCards: ['blackout'],
    isGuess: false,
    isNoInformation: false,
    expectedCardsFound: true,
    firstWordMs: 1000,
    totalMs: 4000,
    needs: [],
    error: null,
    ...state,
    savedAt: null,
    ...change,
  };
}

function rating(answerId: string, by: string, scores: [number, number, number, number], comment = ''): Rating {
  const [correctness, completeness, clarity, unsupportedClaims] = scores;
  return { answer: answerId, correctness, completeness, clarity, unsupportedClaims, comment, savedBy: by, savedAt: null };
}

const answers = [
  answer('0-case-1', {}),
  answer('0-case-2', { testCase: 'case-2', order: 1, expectedCardsFound: false, firstWordMs: 3000, totalMs: 8000 }),
  answer('1-case-1', { configuration: gpu, firstWordMs: 500, totalMs: 2000 }),
  answer('1-case-2', {
    configuration: gpu,
    testCase: 'case-2',
    order: 1,
    text: '',
    expectedCardsFound: null,
    firstWordMs: null,
    totalMs: 100,
    error: 'model crashed',
  }),
];

const ratings = [
  rating('0-case-1', 'jana', [5, 4, 5, 5]),
  rating('0-case-1', 'petr', [3, 4, 3, 5]),
  rating('0-case-2', 'jana', [4, 4, 4, 2]),
  rating('1-case-1', 'jana', [2, 2, 2, 1], 'Says "call 112", which the card does not.'),
];

describe('a summary per configuration', () => {
  it('averages every Rating of the configuration per criterion, with its spread', () => {
    const [first, second] = summarize(run, answers, ratings);

    expect(first.configuration).toEqual(cpu);
    expect(first.answers).toBe(2);
    expect(first.ratedAnswers).toBe(2);
    expect(first.ratings).toBe(3);
    expect(first.criteria.correctness.average).toBeCloseTo(4);
    // Population standard deviation of 5, 3, 4.
    expect(first.criteria.correctness.spread).toBeCloseTo(Math.sqrt(2 / 3));
    expect(first.criteria.completeness).toEqual({ average: 4, spread: 0 });
    expect(first.criteria.unsupportedClaims.average).toBeCloseTo(4);

    expect(second.configuration).toEqual(gpu);
    expect(second.ratings).toBe(1);
    expect(second.criteria.clarity).toEqual({ average: 2, spread: 0 });
  });

  it('gives the share of answers that found their expected cards, and the median times, leaving out failed answers', () => {
    const [first, second] = summarize(run, answers, ratings);

    expect(first.expectedCardsChecked).toBe(2);
    expect(first.expectedCardsFound).toBe(1);
    expect(first.medianFirstWordMs).toBe(2000);
    expect(first.medianTotalMs).toBe(6000);

    expect(second.failed).toBe(1);
    expect(second.expectedCardsChecked).toBe(1);
    expect(second.expectedCardsFound).toBe(1);
    expect(second.medianFirstWordMs).toBe(500);
    expect(second.medianTotalMs).toBe(2000);
  });

  it('a configuration with no answers or no Ratings yet has nothing to average', () => {
    const [first, second] = summarize(run, answers.slice(0, 2), []);

    expect(first.ratings).toBe(0);
    expect(first.criteria.correctness).toEqual({ average: null, spread: null });
    expect(second.answers).toBe(0);
    expect(second.medianTotalMs).toBeNull();
    expect(second.expectedCardsChecked).toBe(0);
  });

  it('keeps the run’s order of configurations, and adds any answered under one the run did not list', () => {
    const odd = { ...cpu, model: 'Qwen' };
    const summaries = summarize(run, [...answers, answer('2-case-1', { configuration: odd })], ratings);
    expect(summaries.map((s) => configurationKey(s.configuration))).toEqual([cpu, gpu, odd].map(configurationKey));
  });
});

describe('CSV', () => {
  it('quotes what needs quoting, starts with a byte-order mark for spreadsheets and ends lines with CRLF', () => {
    expect(toCsv([['a', 'b, c', 'say "hi"', 'two\nlines', 1.5, null, true]])).toBe('﻿a,"b, c","say ""hi""","two\nlines",1.5,,true\r\n');
  });

  it('neutralises cells a spreadsheet would run as a formula', () => {
    expect(toCsv([['=1+1', '+420 123', '-x', '@a', 'ok']])).toBe("﻿'=1+1,'+420 123,'-x,'@a,ok\r\n");
  });

  it('answers: one row per Rating, an answer not rated yet on a row of its own', () => {
    const names = {
      member: (uid: string) => ({ jana: 'Jana', petr: 'Petr' })[uid] ?? uid,
      persona: (id: string) => id,
      card: (id: string) => (id === 'blackout' ? 'Blackout' : id),
      need: (id: string) => id,
    };
    const lines = answersCsv(run, answers, ratings, names).replace('﻿', '').trimEnd().split('\r\n');

    expect(lines[0].split(',').slice(0, 4)).toEqual(['run', 'test_set', 'case_number', 'question']);
    expect(lines[0]).toContain('correctness,completeness,clarity,unsupported_claims,comment');
    expect(lines[0]).toContain('knowledge_base_hash,release');
    // 4 Ratings, and the failed answer rated by nobody.
    expect(lines).toHaveLength(1 + 5);
    const header = lines[0].split(',');
    const cell = (line: string, column: string) => toCells(line)[header.indexOf(column)];
    expect(cell(lines[1], 'rated_by')).toBe('Jana');
    expect(cell(lines[2], 'rated_by')).toBe('Petr');
    expect(cell(lines[1], 'model')).toBe('Gemma-4-E2B-it');
    expect(cell(lines[1], 'expected_cards')).toBe('Blackout');
    expect(cell(lines[1], 'release')).toBe('3');
    expect(cell(lines[4], 'comment')).toBe('Says "call 112", which the card does not.');
    expect(cell(lines[5], 'error')).toBe('model crashed');
    expect(cell(lines[5], 'correctness')).toBe('');
  });

  it('summary: one row per configuration', () => {
    const lines = summaryCsv(run, summarize(run, answers, ratings)).replace('﻿', '').trimEnd().split('\r\n');
    expect(lines).toHaveLength(3);
    const header = lines[0].split(',');
    const cell = (line: string, column: string) => toCells(line)[header.indexOf(column)];
    expect(cell(lines[1], 'engine')).toBe('skills');
    expect(cell(lines[1], 'correctness_average')).toBe('4.00');
    expect(cell(lines[1], 'expected_cards_found_share')).toBe('0.50');
    expect(cell(lines[1], 'median_total_ms')).toBe('6000');
    expect(cell(lines[2], 'guesses')).toBe('on');
    expect(cell(lines[2], 'failed')).toBe('1');
  });
});

/** The cells of one CSV line, quotes undone. */
function toCells(line: string): string[] {
  const cells: string[] = [];
  let i = 0;
  while (i <= line.length) {
    if (line[i] === '"') {
      let value = '';
      i++;
      while (i < line.length) {
        if (line[i] === '"' && line[i + 1] === '"') {
          value += '"';
          i += 2;
        } else if (line[i] === '"') {
          i++;
          break;
        } else value += line[i++];
      }
      cells.push(value);
      i++;
    } else {
      const end = line.indexOf(',', i);
      cells.push(line.slice(i, end === -1 ? line.length : end));
      i = end === -1 ? line.length + 1 : end + 1;
    }
  }
  return cells;
}
