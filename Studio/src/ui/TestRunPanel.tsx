import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CRITERIA,
  RATING_COMMENT_MAX_LENGTH,
  answersCsv,
  configurationKey,
  listMembers,
  listPersonas,
  loadTestRun,
  rateAnswer,
  summarize,
  summaryCsv,
  type Criterion,
  type Member,
  type NeedNode,
  type NewRating,
  type Persona,
  type Rating,
  type ResultNames,
  type Spread,
  type TestAnswer,
  type TestConfiguration,
  type TestRun,
} from '../core';
import { studio } from '../firebase';
import { languageName, when } from './format';
import { useT, type T } from './texts';
import type { CardOption } from './TestsPanel';
import { ErrorLine, useAction, useDirtyForms, useFormSave, useReportDirty } from './TestsPanel';

const CRITERION_TEXT = {
  correctness: 'studio.tests.criterion.correctness',
  completeness: 'studio.tests.criterion.completeness',
  clarity: 'studio.tests.criterion.clarity',
  unsupportedClaims: 'studio.tests.criterion.unsupportedClaims',
} as const satisfies Record<Criterion, string>;

const oneDecimal = new Intl.NumberFormat(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function seconds(t: T, ms: number | null): string {
  return ms === null ? '–' : t('studio.tests.seconds', { seconds: oneDecimal.format(ms / 1000) });
}

function spread(s: Spread): string {
  return s.average === null ? '–' : `${oneDecimal.format(s.average)} ± ${oneDecimal.format(s.spread ?? 0)}`;
}

/** A configuration as the results page names it, e.g. `Gemma-4-E2B-it · Skills · GPU · Guesses off`. */
function configurationName(t: T, c: TestConfiguration): string {
  return [
    c.model,
    t(c.engine === 'skills' ? 'studio.tests.engine.skills' : 'studio.tests.engine.cardSearch'),
    c.accelerator,
    t(c.allowGuesses ? 'studio.tests.guessesOn' : 'studio.tests.guessesOff'),
  ].join(' · ');
}

function download(csv: string, name: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** One Test Run's results: a summary per configuration, every Test Case with its answers side by side, and Ratings. */
export function TestRunPanel({
  id,
  cards,
  needs,
  onBack,
  onDirtyChange,
}: {
  id: string;
  cards: CardOption[];
  needs: NeedNode[];
  onBack: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const t = useT();
  const [loaded, setLoaded] = useState<{ run: TestRun; answers: TestAnswer[] } | null | undefined>(undefined);
  const [ratings, setRatings] = useState<Rating[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [personas, setPersonas] = useState<Persona[]>([]);
  const { error, run, load } = useAction();
  const markDirty = useDirtyForms(onDirtyChange);
  const me = studio.auth.currentUser?.uid ?? '';

  useEffect(() => {
    void load(async () => {
      const [found, team, people] = await Promise.all([loadTestRun(studio, id), listMembers(studio), listPersonas(studio)]);
      setLoaded(found && { run: found.run, answers: found.answers });
      setRatings(found?.ratings ?? []);
      setMembers(team);
      setPersonas(people);
    });
  }, [id, load]);

  const names = useMemo(
    () => ({
      member: (uid: string) => members.find((m) => m.uid === uid)?.name ?? uid,
      persona: (personaId: string) => personas.find((p) => p.id === personaId)?.name ?? t('studio.tests.deletedPersona'),
      card: (cardId: string) => cards.find((c) => c.id === cardId)?.title ?? cardId,
      need: (needId: string) => needs.find((n) => n.needId === needId)?.title ?? needId,
    }),
    [members, personas, cards, needs, t],
  );

  if (loaded === undefined) return error ? <ErrorLine error={error} /> : <p className="hint">{t('studio.common.opening')}</p>;

  const back = (
    <p>
      <button type="button" className="quiet" onClick={onBack}>
        ← {t('studio.tests.backToTests')}
      </button>
    </p>
  );
  if (loaded === null) {
    return (
      <section className="tests test-run">
        {back}
        <p className="hint">{t('studio.tests.runMissing')}</p>
      </section>
    );
  }

  const { run: testRun, answers } = loaded;
  const summaries = summarize(testRun, answers, ratings);
  const configurations = summaries.map((s) => s.configuration);
  /** The Test Cases asked, in Test Set order, each with its answers by configuration. */
  const testCases = [...new Map(answers.map((a) => [a.testCase, a])).values()].sort((a, b) => a.order - b.order);

  async function rate(answer: TestAnswer, rating: NewRating) {
    const saved = await run(() => rateAnswer(studio, testRun.id, answer.id, rating));
    if (saved) {
      setRatings((list) => [
        ...list.filter((r) => !(r.answer === answer.id && r.savedBy === me)),
        { ...rating, comment: rating.comment.trim(), answer: answer.id, savedBy: me, savedAt: new Date() },
      ]);
    }
    return saved;
  }

  return (
    <section className="tests test-run">
      {back}
      <h1>{testRun.testSetName}</h1>
      <p className="hint">
        {t('studio.tests.ranBy', {
          date: testRun.savedAt ? when.format(testRun.savedAt) : '',
          member: names.member(testRun.savedBy),
          phone: testRun.phone,
          version: testRun.appVersion,
        })}{' '}
        {testRun.releaseNumber === null
          ? t('studio.tests.ranOnDraft', { hash: testRun.knowledgeBaseHash })
          : t('studio.tests.ranOnRelease', { hash: testRun.knowledgeBaseHash, release: testRun.releaseNumber })}
      </p>
      <p className="hint">{t('studio.tests.runAnswers', { count: answers.length, total: testRun.cases * testRun.configurations.length })}</p>
      <ErrorLine error={error} />

      <h2>{t('studio.tests.summary')}</h2>
      <p className="hint">{t('studio.tests.summaryHint')}</p>
      <div className="run-table">
        <table>
          <thead>
            <tr>
              <th scope="col">{t('studio.tests.configuration')}</th>
              {configurations.map((c) => (
                <th scope="col" key={configurationKey(c)}>
                  {configurationName(t, c)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">{t('studio.tests.answerCount')}</th>
              {summaries.map((s) => (
                <td key={configurationKey(s.configuration)}>{s.answers}</td>
              ))}
            </tr>
            <tr>
              <th scope="row">{t('studio.tests.failedCount')}</th>
              {summaries.map((s) => (
                <td key={configurationKey(s.configuration)}>{s.failed}</td>
              ))}
            </tr>
            <tr>
              <th scope="row">{t('studio.tests.ratingCount')}</th>
              {summaries.map((s) => (
                <td key={configurationKey(s.configuration)}>
                  {s.ratings} ({s.ratedAnswers})
                </td>
              ))}
            </tr>
            {CRITERIA.map((criterion) => (
              <tr key={criterion}>
                <th scope="row">{t(CRITERION_TEXT[criterion])}</th>
                {summaries.map((s) => (
                  <td key={configurationKey(s.configuration)}>{spread(s.criteria[criterion])}</td>
                ))}
              </tr>
            ))}
            <tr>
              <th scope="row">{t('studio.tests.expectedFound')}</th>
              {summaries.map((s) => (
                <td key={configurationKey(s.configuration)}>
                  {s.expectedCardsChecked === 0
                    ? '–'
                    : t('studio.tests.foundShare', {
                        found: s.expectedCardsFound,
                        checked: s.expectedCardsChecked,
                        percent: Math.round((100 * s.expectedCardsFound) / s.expectedCardsChecked),
                      })}
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">{t('studio.tests.medianFirstWord')}</th>
              {summaries.map((s) => (
                <td key={configurationKey(s.configuration)}>{seconds(t, s.medianFirstWordMs)}</td>
              ))}
            </tr>
            <tr>
              <th scope="row">{t('studio.tests.medianTotal')}</th>
              {summaries.map((s) => (
                <td key={configurationKey(s.configuration)}>{seconds(t, s.medianTotalMs)}</td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>

      <p className="tests-actions">
        <span>{t('studio.tests.download')}:</span>
        <button type="button" onClick={() => download(answersCsv(testRun, answers, ratings, names), `72h-test-run-${testRun.id}-answers.csv`)}>
          {t('studio.tests.downloadAnswers')}
        </button>
        <button type="button" onClick={() => download(summaryCsv(testRun, summaries), `72h-test-run-${testRun.id}-summary.csv`)}>
          {t('studio.tests.downloadSummary')}
        </button>
      </p>

      <ol className="run-cases">
        {testCases.map((testCase) => (
          <li key={testCase.testCase}>
            <h2>{t('studio.tests.question', { number: testCase.order + 1 })}</h2>
            <p className="run-question" lang={testCase.language}>
              {testCase.question}
            </p>
            <p className="hint">
              {t('studio.tests.language')}: {languageName(testCase.language)}
              {testCase.persona !== null && ` · ${t('studio.tests.persona')}: ${names.persona(testCase.persona)}`}
              {testCase.expectedCards.length > 0 &&
                ` · ${t('studio.tests.expectedCards')}: ${testCase.expectedCards.map(names.card).join(', ')}`}
            </p>
            {(testCase.mustSay.length > 0 || testCase.mustNotSay.length > 0) && (
              <div className="test-points" lang={testCase.language}>
                {testCase.mustSay.length > 0 && <Points title={t('studio.tests.mustSay')} points={testCase.mustSay} />}
                {testCase.mustNotSay.length > 0 && <Points title={t('studio.tests.mustNotSay')} points={testCase.mustNotSay} />}
              </div>
            )}
            <div className="run-answers">
              {configurations.map((c) => {
                const answer = answers.find(
                  (a) => a.testCase === testCase.testCase && configurationKey(a.configuration) === configurationKey(c),
                );
                return (
                  <article key={configurationKey(c)} className="run-answer">
                    <h3>{configurationName(t, c)}</h3>
                    {answer ? (
                      <AnswerResult
                        answer={answer}
                        ratings={ratings.filter((r) => r.answer === answer.id)}
                        me={me}
                        names={names}
                        onDirtyChange={(d) => markDirty(answer.id, d)}
                        onRate={(rating) => rate(answer, rating)}
                      />
                    ) : (
                      <p className="hint">{t('studio.tests.notAnswered')}</p>
                    )}
                  </article>
                );
              })}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Points({ title, points }: { title: string; points: string[] }) {
  return (
    <div>
      <span className="item-label">{title}</span>
      <ul>
        {points.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
    </div>
  );
}

/** One answer: its text, what the phone checked, the other Authors' Ratings and the reader's own. */
function AnswerResult({
  answer,
  ratings,
  me,
  names,
  onDirtyChange,
  onRate,
}: {
  answer: TestAnswer;
  ratings: Rating[];
  me: string;
  names: Pick<ResultNames, 'member' | 'card' | 'need'>;
  onDirtyChange: (dirty: boolean) => void;
  onRate: (rating: NewRating) => Promise<boolean>;
}) {
  const t = useT();
  const mine = ratings.find((r) => r.savedBy === me) ?? null;
  const others = ratings.filter((r) => r.savedBy !== me);
  return (
    <>
      {answer.error !== null ? (
        <p className="error">{t('studio.tests.failed', { error: answer.error })}</p>
      ) : (
        <p className="run-answer-text" lang={answer.language}>
          {answer.text}
        </p>
      )}
      <ul className="run-checks">
        {answer.error === null && answer.expectedCardsFound !== null && (
          <li className={answer.expectedCardsFound ? 'good' : 'bad'}>
            {answer.expectedCardsFound ? '✓ ' : '✗ '}
            {t(answer.expectedCardsFound ? 'studio.tests.found' : 'studio.tests.notFound')}
          </li>
        )}
        {answer.isGuess && <li className="bad">{t('studio.tests.guess')}</li>}
        {answer.isNoInformation && <li>{t('studio.tests.noInformation')}</li>}
        <li>{t('studio.tests.times', { first: seconds(t, answer.firstWordMs), total: seconds(t, answer.totalMs) })}</li>
      </ul>
      <p className="hint">
        {answer.sourceCards.length > 0
          ? t('studio.tests.sources', { cards: answer.sourceCards.map(names.card).join(', ') })
          : t('studio.tests.noSources')}
        {answer.needs.length > 0 && ` · ${t('studio.tests.needs', { needs: answer.needs.map(names.need).join(', ') })}`}
      </p>
      {others.length > 0 && (
        <div className="run-ratings">
          <span className="item-label">{t('studio.tests.otherRatings')}</span>
          <ul>
            {others.map((r) => (
              <li key={r.savedBy}>
                <strong>{names.member(r.savedBy)}</strong>:{' '}
                {CRITERIA.map((c) => `${t(CRITERION_TEXT[c])} ${r[c]}`).join(', ')}
                {r.comment && <q>{r.comment}</q>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <RatingForm field={answer.id} saved={mine} onDirtyChange={onDirtyChange} onSave={onRate} />
    </>
  );
}

type RatingFormState = Record<Criterion, number | null> & { comment: string };

const toRatingForm = (r: NewRating | null): RatingFormState =>
  r
    ? { correctness: r.correctness, completeness: r.completeness, clarity: r.clarity, unsupportedClaims: r.unsupportedClaims, comment: r.comment }
    : { correctness: null, completeness: null, clarity: null, unsupportedClaims: null, comment: '' };

/** The reader's own Rating of an answer: 1 to 5 on each criterion and a comment, saved on its own. */
function RatingForm({
  field,
  saved,
  onDirtyChange,
  onSave,
}: {
  field: string;
  saved: NewRating | null;
  onDirtyChange: (dirty: boolean) => void;
  onSave: (rating: NewRating) => Promise<boolean>;
}) {
  const t = useT();
  const [form, setForm] = useState<RatingFormState>(() => toRatingForm(saved));
  const [stored, setStored] = useState<RatingFormState>(form);
  const dirty = JSON.stringify(form) !== JSON.stringify(stored);
  useReportDirty(dirty, onDirtyChange);
  const complete = CRITERIA.every((c) => form[c] !== null);
  const { status, submit, onKeyDown, edited } = useFormSave(
    useCallback(async () => {
      const rating = { ...form, comment: form.comment.trim() } as NewRating;
      const done = await onSave(rating);
      if (done) {
        setStored(rating);
        // Typed on while saving: that stays, unsaved.
        setForm((f) => (f === form ? rating : f));
      }
      return done;
    }, [form, onSave]),
    dirty && complete,
  );
  const edit = (change: Partial<RatingFormState>) => {
    setForm((f) => ({ ...f, ...change }));
    edited();
  };
  const shown = status === 'saving' ? t('studio.common.saving') : dirty ? t('studio.common.unsaved') : status === 'saved' ? t('studio.common.saved') : '';

  return (
    <div className={dirty ? 'run-rating pending' : 'run-rating'} onKeyDown={onKeyDown}>
      <span className="item-label">{t('studio.tests.yourRating')}</span>
      <p className="hint">{t('studio.tests.rateHint')}</p>
      {CRITERIA.map((criterion) => (
        <fieldset key={criterion} className="run-score">
          <legend>{t(CRITERION_TEXT[criterion])}</legend>
          {[1, 2, 3, 4, 5].map((score) => (
            <label key={score}>
              <input
                type="radio"
                name={`${field}-${criterion}`}
                value={score}
                checked={form[criterion] === score}
                onChange={() => edit({ [criterion]: score })}
              />
              <span>{score}</span>
            </label>
          ))}
        </fieldset>
      ))}
      <label>
        <span className="item-label">{t('studio.tests.comment')}</span>
        <textarea
          className="item-text"
          maxLength={RATING_COMMENT_MAX_LENGTH}
          value={form.comment} onChange={(e) => edit({ comment: e.target.value })} />
      </label>
      <div className="card-actions">
        <button type="button" className="primary" disabled={!dirty || !complete || status === 'saving'} onClick={() => void submit()}>
          {t('studio.tests.saveRating')}
        </button>
        <span className={`save-status ${status ?? ''}`} role="status">
          {shown}
        </span>
      </div>
    </div>
  );
}
