import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  type DocumentData,
} from 'firebase/firestore';
import type { Language } from './knowledgeBase';
import type { Studio } from './studio';

// Test Run results (ADR-0006): the dev app uploads every answer of a run, the Studio shows them side by side per
// configuration, Authors rate them, and the team exports the answers, Ratings and a summary as CSV.

/** What a Test Run ran under; written by the dev app (Android: StudioTests.kt). */
export interface TestConfiguration {
  model: string;
  engine: 'card_search' | 'skills';
  accelerator: 'CPU' | 'GPU';
  allowGuesses: boolean;
}

/** The exact state a result ran against. */
export interface RunState {
  knowledgeBaseHash: string;
  /** The Release the phone had, or null for the Draft. */
  releaseNumber: number | null;
  appVersion: string;
  phone: string;
}

export interface TestRun extends RunState {
  id: string;
  testSet: string;
  /** The Test Set's name when the run started. */
  testSetName: string;
  configurations: TestConfiguration[];
  /** How many Test Cases the Test Set had. */
  cases: number;
  /** The member who ran it. */
  savedBy: string;
  savedAt: Date | null;
  /** How many answers are uploaded so far. */
  answers: number;
}

/** One answer of a run: the Test Case as it was asked, and what the phone found out about the answer. */
export interface TestAnswer extends RunState {
  id: string;
  testCase: string;
  /** The Test Case's place in its Test Set, from 0. */
  order: number;
  question: string;
  language: Language;
  persona: string | null;
  expectedCards: string[];
  mustSay: string[];
  mustNotSay: string[];
  configuration: TestConfiguration;
  text: string;
  sourceCards: string[];
  isGuess: boolean;
  isNoInformation: boolean;
  /** Whether the expected cards were among the sources; null when the Test Case expects none. Not meaningful when the answer failed. */
  expectedCardsFound: boolean | null;
  firstWordMs: number | null;
  totalMs: number;
  /** The Needs matched for the Persona. */
  needs: string[];
  /** Why no answer came, or null. */
  error: string | null;
  savedAt: Date | null;
}

/** What an Author rates an answer on, each 1 (bad) to 5 (good); for unsupported claims, 5 is none. */
export const CRITERIA = ['correctness', 'completeness', 'clarity', 'unsupportedClaims'] as const;
export type Criterion = (typeof CRITERIA)[number];

export type NewRating = Record<Criterion, number> & { comment: string };

/** One Author's Rating of one answer. */
export interface Rating extends NewRating {
  /** The id of the answer. */
  answer: string;
  savedBy: string;
  savedAt: Date | null;
}

export const RATING_COMMENT_MAX_LENGTH = 5000;

export class ScoreOutOfRangeError extends Error {
  constructor() {
    super('Give every score a whole number from 1 to 5.');
  }
}

function runs(studio: Studio) {
  return collection(studio.db, 'testRuns');
}

const date = (value: unknown) => (value instanceof Timestamp ? value.toDate() : null);

function runState(data: DocumentData): RunState {
  return {
    knowledgeBaseHash: data.knowledgeBaseHash,
    releaseNumber: data.releaseNumber ?? null,
    appVersion: data.appVersion,
    phone: data.phone,
  };
}

function configuration(data: DocumentData): TestConfiguration {
  return { model: data.model, engine: data.engine, accelerator: data.accelerator, allowGuesses: data.allowGuesses };
}

function toRun(id: string, data: DocumentData, answers: number): TestRun {
  return {
    id,
    testSet: data.testSet,
    testSetName: data.testSetName,
    configurations: (data.configurations as DocumentData[]).map(configuration),
    cases: data.cases,
    ...runState(data),
    savedBy: data.savedBy,
    savedAt: date(data.savedAt),
    answers,
  };
}

function toAnswer(id: string, data: DocumentData): TestAnswer {
  return {
    id,
    testCase: data.testCase,
    order: data.order,
    question: data.question,
    language: data.language,
    persona: data.persona ?? null,
    expectedCards: data.expectedCards ?? [],
    mustSay: data.mustSay ?? [],
    mustNotSay: data.mustNotSay ?? [],
    configuration: configuration(data.configuration),
    text: data.text,
    sourceCards: data.sourceCards ?? [],
    isGuess: data.isGuess,
    isNoInformation: data.isNoInformation,
    expectedCardsFound: data.expectedCardsFound ?? null,
    firstWordMs: data.firstWordMs ?? null,
    totalMs: data.totalMs,
    needs: data.needs ?? [],
    error: data.error ?? null,
    ...runState(data),
    savedAt: date(data.savedAt),
  };
}

function toRating(data: DocumentData): Rating {
  return {
    answer: data.answer,
    correctness: data.correctness,
    completeness: data.completeness,
    clarity: data.clarity,
    unsupportedClaims: data.unsupportedClaims,
    comment: data.comment,
    savedBy: data.savedBy,
    savedAt: date(data.savedAt),
  };
}

/** Every Test Run, newest first, with how many answers each has so far. */
export async function listTestRuns(studio: Studio): Promise<TestRun[]> {
  const snapshot = await getDocs(query(runs(studio), orderBy('savedAt', 'desc')));
  return Promise.all(
    snapshot.docs.map(async (d) =>
      toRun(d.id, d.data(), (await getCountFromServer(collection(d.ref, 'answers'))).data().count),
    ),
  );
}

/** A Test Run with its answers in the order they were asked, and every Rating of them; null when there is no such run. */
export async function loadTestRun(
  studio: Studio,
  id: string,
): Promise<{ run: TestRun; answers: TestAnswer[]; ratings: Rating[] } | null> {
  const ref = doc(runs(studio), id);
  const [found, answers, ratings] = await Promise.all([getDoc(ref), getDocs(collection(ref, 'answers')), getDocs(collection(ref, 'ratings'))]);
  if (!found.exists()) return null;
  return {
    run: toRun(id, found.data(), answers.size),
    answers: answers.docs.map((d) => toAnswer(d.id, d.data())).sort(byConfigurationThenOrder(found.data().configurations)),
    ratings: ratings.docs.map((d) => toRating(d.data())),
  };
}

/** Answers as they were asked: the run's configurations in turn, each through the Test Set in order. */
function byConfigurationThenOrder(configurations: DocumentData[]) {
  const keys = configurations.map((c) => configurationKey(configuration(c)));
  const place = (a: TestAnswer) => {
    const i = keys.indexOf(configurationKey(a.configuration));
    return i === -1 ? keys.length : i;
  };
  return (a: TestAnswer, b: TestAnswer) => place(a) - place(b) || a.order - b.order || a.id.localeCompare(b.id);
}

/** The id of an Author's Rating of an answer: one per Author and answer, so rating again changes it. */
function ratingId(answerId: string, uid: string) {
  return `${answerId}_${uid}`;
}

/** Rates an answer as the signed-in Author, or changes their Rating of it. */
export async function rateAnswer(studio: Studio, runId: string, answerId: string, rating: NewRating): Promise<void> {
  if (CRITERIA.some((c) => !Number.isInteger(rating[c]) || rating[c] < 1 || rating[c] > 5)) throw new ScoreOutOfRangeError();
  const uid = studio.auth.currentUser?.uid ?? '';
  await setDoc(doc(runs(studio), runId, 'ratings', ratingId(answerId, uid)), {
    answer: answerId,
    correctness: rating.correctness,
    completeness: rating.completeness,
    clarity: rating.clarity,
    unsupportedClaims: rating.unsupportedClaims,
    comment: rating.comment.trim().slice(0, RATING_COMMENT_MAX_LENGTH),
    savedBy: uid,
    savedAt: serverTimestamp(),
  });
}

/** One string per configuration, to group answers by. */
export function configurationKey(c: TestConfiguration): string {
  return [c.model, c.engine, c.accelerator, c.allowGuesses ? 'guesses' : 'no-guesses'].join('|');
}

export interface Spread {
  /** Null while there is nothing to average. */
  average: number | null;
  /** The standard deviation of the scores. */
  spread: number | null;
}

/** How one configuration did in a run. */
export interface ConfigurationSummary {
  configuration: TestConfiguration;
  answers: number;
  /** Answers that failed with an error. */
  failed: number;
  /** Answers with at least one Rating. */
  ratedAnswers: number;
  ratings: number;
  criteria: Record<Criterion, Spread>;
  /** Answers whose Test Case expects cards (failed ones left out), and of them those that found them. */
  expectedCardsChecked: number;
  expectedCardsFound: number;
  /** Over answers that did not fail; null when there are none. */
  medianFirstWordMs: number | null;
  medianTotalMs: number | null;
}

function spreadOf(scores: number[]): Spread {
  if (scores.length === 0) return { average: null, spread: null };
  const average = scores.reduce((a, b) => a + b, 0) / scores.length;
  const variance = scores.reduce((sum, s) => sum + (s - average) ** 2, 0) / scores.length;
  return { average, spread: Math.sqrt(variance) };
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** A summary per configuration, in the run's order; configurations only found in answers come after. */
export function summarize(run: TestRun, answers: TestAnswer[], ratings: Rating[]): ConfigurationSummary[] {
  const configurations = new Map(run.configurations.map((c) => [configurationKey(c), c]));
  answers.forEach((a) => {
    if (!configurations.has(configurationKey(a.configuration))) configurations.set(configurationKey(a.configuration), a.configuration);
  });
  return [...configurations].map(([key, c]) => {
    const own = answers.filter((a) => configurationKey(a.configuration) === key);
    const ids = new Set(own.map((a) => a.id));
    const rated = ratings.filter((r) => ids.has(r.answer));
    const answered = own.filter((a) => a.error === null);
    const checked = answered.filter((a) => a.expectedCardsFound !== null);
    return {
      configuration: c,
      answers: own.length,
      failed: own.length - answered.length,
      ratedAnswers: new Set(rated.map((r) => r.answer)).size,
      ratings: rated.length,
      criteria: Object.fromEntries(CRITERIA.map((criterion) => [criterion, spreadOf(rated.map((r) => r[criterion]))])) as Record<
        Criterion,
        Spread
      >,
      expectedCardsChecked: checked.length,
      expectedCardsFound: checked.filter((a) => a.expectedCardsFound).length,
      medianFirstWordMs: median(answered.flatMap((a) => (a.firstWordMs === null ? [] : [a.firstWordMs]))),
      medianTotalMs: median(answered.map((a) => a.totalMs)),
    };
  });
}

type Cell = string | number | boolean | null;

/** Text a spreadsheet would run as a formula starts with one of these; such a cell gets a leading apostrophe. */
const FORMULA = /^[=+\-@\t\r]/;

function csvCell(value: Cell): string {
  if (value === null) return '';
  if (typeof value !== 'string') return String(value);
  const text = FORMULA.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Rows as CSV: a byte-order mark so spreadsheets read UTF-8, cells quoted where needed, CRLF line ends. */
export function toCsv(rows: Cell[][]): string {
  return '﻿' + rows.map((row) => row.map(csvCell).join(',') + '\r\n').join('');
}

/** How ids in a result are named in a CSV file. */
export interface ResultNames {
  member: (uid: string) => string;
  persona: (id: string) => string;
  card: (id: string) => string;
  need: (id: string) => string;
}

/** A criterion as a CSV column name, e.g. `unsupported_claims`. */
const column = (c: Criterion) => c.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

const decimal = (n: number | null) => (n === null ? null : n.toFixed(2));
const onOff = (on: boolean) => (on ? 'on' : 'off');
const listed = (ids: string[], name: (id: string) => string) => ids.map(name).join('; ');

/** The answers of a run with their Ratings: one row per Rating, an answer nobody rated yet on a row of its own. */
export function answersCsv(run: TestRun, answers: TestAnswer[], ratings: Rating[], names: ResultNames): string {
  const header = [
    'run',
    'test_set',
    'case_number',
    'question',
    'language',
    'persona',
    'model',
    'engine',
    'accelerator',
    'guesses',
    'answer',
    'error',
    'source_cards',
    'expected_cards',
    'expected_cards_found',
    'guess',
    'no_information',
    'first_word_ms',
    'total_ms',
    'needs',
    'must_say',
    'must_not_say',
    'knowledge_base_hash',
    'release',
    'app_version',
    'phone',
    'rated_by',
    ...CRITERIA.map(column),
    'comment',
  ];
  const rows = answers.flatMap((a) => {
    const own = ratings.filter((r) => r.answer === a.id);
    const answer: Cell[] = [
      run.id,
      run.testSetName,
      a.order + 1,
      a.question,
      a.language,
      a.persona === null ? null : names.persona(a.persona),
      a.configuration.model,
      a.configuration.engine,
      a.configuration.accelerator,
      onOff(a.configuration.allowGuesses),
      a.text,
      a.error,
      listed(a.sourceCards, names.card),
      listed(a.expectedCards, names.card),
      a.error === null ? a.expectedCardsFound : null,
      a.isGuess,
      a.isNoInformation,
      a.firstWordMs,
      a.totalMs,
      listed(a.needs, names.need),
      a.mustSay.join('; '),
      a.mustNotSay.join('; '),
      a.knowledgeBaseHash,
      a.releaseNumber,
      a.appVersion,
      a.phone,
    ];
    if (own.length === 0) return [[...answer, null, ...CRITERIA.map(() => null), null]];
    return own.map((r) => [...answer, names.member(r.savedBy), ...CRITERIA.map((c) => r[c]), r.comment]);
  });
  return toCsv([header, ...rows]);
}

/** The summary of a run: one row per configuration. */
export function summaryCsv(run: TestRun, summaries: ConfigurationSummary[]): string {
  const header = [
    'run',
    'test_set',
    'model',
    'engine',
    'accelerator',
    'guesses',
    'answers',
    'failed',
    'rated_answers',
    'ratings',
    ...CRITERIA.flatMap((c) => [`${column(c)}_average`, `${column(c)}_spread`]),
    'expected_cards_checked',
    'expected_cards_found',
    'expected_cards_found_share',
    'median_first_word_ms',
    'median_total_ms',
    'knowledge_base_hash',
    'release',
    'app_version',
    'phone',
  ];
  const rows = summaries.map((s): Cell[] => [
    run.id,
    run.testSetName,
    s.configuration.model,
    s.configuration.engine,
    s.configuration.accelerator,
    onOff(s.configuration.allowGuesses),
    s.answers,
    s.failed,
    s.ratedAnswers,
    s.ratings,
    ...CRITERIA.flatMap((c) => [decimal(s.criteria[c].average), decimal(s.criteria[c].spread)]),
    s.expectedCardsChecked,
    s.expectedCardsFound,
    decimal(s.expectedCardsChecked ? s.expectedCardsFound / s.expectedCardsChecked : null),
    s.medianFirstWordMs,
    s.medianTotalMs,
    run.knowledgeBaseHash,
    run.releaseNumber,
    run.appVersion,
    run.phone,
  ]);
  return toCsv([header, ...rows]);
}
