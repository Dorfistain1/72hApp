import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import {
  addPersona,
  addTestCase,
  addTestSet,
  deletePersona,
  deleteTestCase,
  deleteTestSet,
  duplicateTestSet,
  importTestCases,
  listPersonas,
  listTestCases,
  listMembers,
  listTestRuns,
  listTestSets,
  pointsFromLines,
  readQuestionFile,
  renameTestSet,
  savePersona,
  saveTestCase,
  testSetName,
  type Language,
  type NewPersona,
  type NewTestCase,
  type Persona,
  type TestCase,
  type Member,
  type TestRun,
  type TestSet,
  type TreeNode,
} from '../core';
import { studio } from '../firebase';
import { languageName, when } from './format';
import { useT } from './texts';

/** A Knowledge Card a Test Case can expect, with the folders it is in. */
export interface CardOption {
  id: string;
  title: string;
  path: string;
}

/** Every card of the tree, in tree order. */
export function cardOptions(nodes: TreeNode[], above: string[] = []): CardOption[] {
  return nodes.flatMap((n) =>
    n.kind === 'folder' ? cardOptions(n.children, [...above, n.name]) : [{ id: n.id, title: n.title, path: [...above, n.title].join(' / ') }],
  );
}

/** What went wrong last: `run` an action (clearing the last error first), or `load` what is shown (keeping it). */
export function useAction() {
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async (action: () => Promise<unknown>) => {
    try {
      await action();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  }, []);
  const run = useCallback(
    (action: () => Promise<unknown>) => {
      setError(null);
      return load(action);
    },
    [load],
  );
  return { error, run, load };
}

/** Which of a page's forms have unsaved changes, told to the Shell as one. */
export function useDirtyForms(onDirtyChange: (dirty: boolean) => void) {
  const [dirty, setDirty] = useState<ReadonlySet<string>>(new Set());
  const mark = useCallback((key: string, isDirty: boolean) => {
    setDirty((d) => {
      if (d.has(key) === isDirty) return d;
      const next = new Set(d);
      if (isDirty) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);
  useEffect(() => onDirtyChange(dirty.size > 0), [dirty, onDirtyChange]);
  return mark;
}

/** Tells `onDirtyChange` whether a form is dirty, and that it no longer is once the form is gone. */
export function useReportDirty(dirty: boolean, onDirtyChange: (dirty: boolean) => void) {
  const report = useRef(onDirtyChange);
  report.current = onDirtyChange;
  useEffect(() => report.current(dirty), [dirty]);
  useEffect(() => () => report.current(false), []);
}

type SaveStatus = 'saving' | 'saved' | null;

/** Save (also Ctrl+S), delete and how the form stands. */
export function useFormSave(save: () => Promise<boolean>, canSave: boolean) {
  const [status, setStatus] = useState<SaveStatus>(null);
  const busy = useRef(false);
  const submit = useCallback(async () => {
    if (busy.current || !canSave) return;
    busy.current = true;
    setStatus('saving');
    const done = await save();
    busy.current = false;
    setStatus(done ? 'saved' : null);
  }, [save, canSave]);
  const onKeyDown = (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      void submit();
    }
  };
  return { status, submit, onKeyDown, edited: () => setStatus(null) };
}

function FormActions({
  status,
  dirty,
  canSave,
  deleteLabel,
  onSave,
  onDelete,
}: {
  status: SaveStatus;
  dirty: boolean;
  canSave: boolean;
  deleteLabel: string;
  onSave: () => void;
  onDelete: () => void;
}) {
  const t = useT();
  const shown = status === 'saving' ? t('studio.common.saving') : dirty ? t('studio.common.unsaved') : status === 'saved' ? t('studio.common.saved') : '';
  return (
    <div className="card-actions">
      <button type="button" className="primary" disabled={!canSave || status === 'saving'} onClick={onSave}>
        {t('studio.common.save')}
      </button>
      <button type="button" className="danger" onClick={onDelete}>
        {deleteLabel}
      </button>
      <span className={`save-status ${status ?? ''}`} role="status">
        {shown}
      </span>
    </div>
  );
}

export function ErrorLine({ error }: { error: string | null }) {
  return error ? (
    <p className="error" role="alert">
      {error}
    </p>
  ) : null;
}

/** The Tests page: every Test Set, to open, add, rename, duplicate or delete; and the way to the Personas. */
export function TestsPanel({
  onOpen,
  onOpenRun,
  onPersonas,
}: {
  onOpen: (id: string) => void;
  onOpenRun: (id: string) => void;
  onPersonas: () => void;
}) {
  const t = useT();
  const [sets, setSets] = useState<TestSet[] | null>(null);
  const { error, run, load } = useAction();

  const reload = useCallback(() => load(async () => setSets(await listTestSets(studio))), [load]);
  useEffect(() => void reload(), [reload]);

  async function add() {
    const name = window.prompt(t('studio.tests.addPrompt'))?.trim();
    if (!name) return;
    let id = '';
    if (await run(async () => (id = await addTestSet(studio, name)))) onOpen(id);
  }

  async function rename(set: TestSet) {
    const name = window.prompt(t('studio.tests.renamePrompt'), set.name)?.trim();
    if (!name || name === set.name) return;
    await run(() => renameTestSet(studio, set.id, name));
    await reload();
  }

  async function duplicate(set: TestSet) {
    const name = window.prompt(t('studio.tests.duplicatePrompt'), t('studio.tests.copyName', { name: set.name }))?.trim();
    if (!name) return;
    await run(() => duplicateTestSet(studio, set.id, name));
    await reload();
  }

  async function remove(set: TestSet) {
    if (!window.confirm(t.confirm('confirm.deleteTestSet', { name: set.name, count: set.cases }))) return;
    await run(() => deleteTestSet(studio, set.id));
    await reload();
  }

  return (
    <section className="tests">
      <h1>{t('studio.topbar.tests')}</h1>
      <p className="hint">{t('studio.tests.intro')}</p>
      <ErrorLine error={error} />
      <p className="tests-actions">
        <button type="button" className="primary" onClick={() => void add()}>
          {t('studio.tests.add')}
        </button>
        <button type="button" onClick={onPersonas}>
          {t('studio.tests.personas')}
        </button>
      </p>
      {sets === null ? (
        <p className="hint">{t('studio.common.loading')}</p>
      ) : sets.length === 0 ? (
        <p className="hint">{t('studio.tests.none')}</p>
      ) : (
        <ul className="test-set-list">
          {sets.map((set) => (
            <li key={set.id}>
              <button type="button" className="need-open" onClick={() => onOpen(set.id)}>
                <strong>{set.name}</strong>
                <span className="hint">{t.count('studio.tests.cases', set.cases)}</span>
              </button>
              <span className="test-set-buttons">
                <button type="button" className="quiet" onClick={() => void rename(set)}>
                  {t('studio.tests.rename')}
                </button>
                <button type="button" className="quiet" onClick={() => void duplicate(set)}>
                  {t('studio.tests.duplicate')}
                </button>
                <button type="button" className="quiet danger" onClick={() => void remove(set)}>
                  {t('studio.tests.delete')}
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <TestRunList onOpen={onOpenRun} />
    </section>
  );
}

/** Every Test Run, newest first, to open its results. */
function TestRunList({ onOpen }: { onOpen: (id: string) => void }) {
  const t = useT();
  const [runs, setRuns] = useState<TestRun[] | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const { error, load } = useAction();

  useEffect(() => {
    void load(async () => {
      const [found, team] = await Promise.all([listTestRuns(studio), listMembers(studio)]);
      setRuns(found);
      setMembers(team);
    });
  }, [load]);

  const memberName = (uid: string) => members.find((m) => m.uid === uid)?.name ?? uid;
  return (
    <section className="test-runs">
      <h2>{t('studio.tests.runs')}</h2>
      <p className="hint">{t('studio.tests.runsIntro')}</p>
      <ErrorLine error={error} />
      {runs === null ? (
        !error && <p className="hint">{t('studio.common.loading')}</p>
      ) : runs.length === 0 ? (
        <p className="hint">{t('studio.tests.noRuns')}</p>
      ) : (
        <ul className="test-set-list">
          {runs.map((run) => (
            <li key={run.id}>
              <button type="button" className="need-open" onClick={() => onOpen(run.id)}>
                <strong>{run.testSetName}</strong>
                <span className="hint">
                  {t('studio.tests.runLine', {
                    date: run.savedAt ? when.format(run.savedAt) : '',
                    member: memberName(run.savedBy),
                    phone: run.phone,
                  })}
                </span>
              </button>
              <span className="hint">
                {t.count('studio.tests.configurations', run.configurations.length)} ·{' '}
                {t('studio.tests.runAnswers', { count: run.answers, total: run.cases * run.configurations.length })}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const blankCase = (language: Language): NewTestCase => ({
  question: '',
  language,
  persona: null,
  expectedCards: [],
  mustSay: [],
  mustNotSay: [],
});

/** One Test Set: its Test Cases, each a form saved on its own, and importing a question file. */
export function TestSetPanel({
  id,
  languages,
  cards,
  onBack,
  onDirtyChange,
}: {
  id: string;
  languages: Language[];
  cards: CardOption[];
  onBack: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const t = useT();
  const [name, setName] = useState<string | null>(null);
  const [testCases, setTestCases] = useState<TestCase[] | null>(null);
  const [personas, setPersonas] = useState<Persona[]>([]);
  /** A Test Case being written, not yet saved. */
  const [adding, setAdding] = useState(false);
  const [importLanguage, setImportLanguage] = useState<Language>(languages[0] ?? 'cs');
  const [notice, setNotice] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const { error, run, load } = useAction();
  /** Forms with unsaved changes, by Test Case id (`new` for the one being added). */
  const markDirty = useDirtyForms(onDirtyChange);

  const reload = useCallback(
    () =>
      load(async () => {
        const [found, list, people] = await Promise.all([testSetName(studio, id), listTestCases(studio, id), listPersonas(studio)]);
        setName(found);
        setTestCases(list);
        setPersonas(people);
      }),
    [id, load],
  );
  useEffect(() => void reload(), [reload]);

  async function importFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setNotice(null);
    let count = 0;
    const done = await run(async () => {
      const read = readQuestionFile(await file.text(), importLanguage);
      await importTestCases(studio, id, read);
      count = read.length;
    });
    if (done) {
      setNotice(t.count('studio.tests.imported', count, { file: file.name }));
      await reload();
    }
  }

  if (testCases === null) {
    return error ? <ErrorLine error={error} /> : <p className="hint">{t('studio.common.opening')}</p>;
  }

  return (
    <section className="tests test-set">
      <p>
        <button type="button" className="quiet" onClick={onBack}>
          ← {t('studio.tests.back')}
        </button>
      </p>
      <h1>{name ?? t('studio.tests.missing')}</h1>
      <p className="hint">{t.count('studio.tests.cases', testCases.length)}</p>
      <ErrorLine error={error} />
      {notice && (
        <p className="save-status saved" role="status">
          {notice}
        </p>
      )}
      <ol className="test-case-list">
        {testCases.map((c, i) => (
          <li key={c.id}>
            <TestCaseForm
              number={i + 1}
              saved={c}
              languages={languages}
              personas={personas}
              cards={cards}
              onDirtyChange={(d) => markDirty(c.id, d)}
              onSave={async (next) => {
                const saved = await run(() => saveTestCase(studio, id, c.id, next));
                if (saved) await reload();
                return saved;
              }}
              onDelete={async () => {
                if (!window.confirm(t.confirm('confirm.deleteTestCase', { question: c.question }))) return;
                if (await run(() => deleteTestCase(studio, id, c.id))) await reload();
              }}
            />
          </li>
        ))}
      </ol>
      {adding ? (
        <TestCaseForm
          number={testCases.length + 1}
          saved={blankCase(languages[0] ?? 'cs')}
          languages={languages}
          personas={personas}
          cards={cards}
          onDirtyChange={(d) => markDirty('new', d)}
          onSave={async (next) => {
            const saved = await run(() => addTestCase(studio, id, next));
            if (saved) {
              setAdding(false);
              await reload();
            }
            return saved;
          }}
          onDelete={() => setAdding(false)}
        />
      ) : (
        <p>
          <button type="button" className="primary" onClick={() => setAdding(true)}>
            {t('studio.tests.addCase')}
          </button>
        </p>
      )}
      <section className="test-import">
        <h2>{t('studio.tests.import')}</h2>
        <p className="hint">{t('studio.tests.importHint')}</p>
        <div className="item-row">
          <label htmlFor="import-language">{t('studio.tests.importLanguage')}</label>
          <select id="import-language" value={importLanguage} onChange={(e) => setImportLanguage(e.target.value)}>
            {languages.map((l) => (
              <option key={l} value={l}>
                {languageName(l)}
              </option>
            ))}
          </select>
          <button type="button" onClick={() => fileInput.current?.click()}>
            {t('studio.tests.importFile')}
          </button>
        </div>
        <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={(e) => void importFile(e)} />
      </section>
    </section>
  );
}

/** What the form edits: the points as typed, one per line. */
interface Form {
  question: string;
  language: Language;
  persona: string;
  expectedCards: string[];
  mustSay: string;
  mustNotSay: string;
}

function toForm(c: NewTestCase): Form {
  return {
    question: c.question,
    language: c.language,
    persona: c.persona ?? '',
    expectedCards: c.expectedCards,
    mustSay: c.mustSay.join('\n'),
    mustNotSay: c.mustNotSay.join('\n'),
  };
}

function fromForm(f: Form): NewTestCase {
  return { ...f, persona: f.persona || null, mustSay: pointsFromLines(f.mustSay), mustNotSay: pointsFromLines(f.mustNotSay) };
}

const same = (a: Form, b: Form) => JSON.stringify(a) === JSON.stringify(b);

/** One Test Case: the question, its language and Persona, the cards it expects and what it must and must not say. */
function TestCaseForm({
  number,
  saved,
  languages,
  personas,
  cards,
  onDirtyChange,
  onSave,
  onDelete,
}: {
  number: number;
  saved: NewTestCase;
  languages: Language[];
  personas: Persona[];
  cards: CardOption[];
  onDirtyChange: (dirty: boolean) => void;
  /** Whether it was saved. */
  onSave: (testCase: NewTestCase) => Promise<boolean>;
  onDelete: () => void;
}) {
  const t = useT();
  // Reloading the Test Set gives every Test Case anew: only one whose stored content changed starts over.
  const savedKey = JSON.stringify(saved);
  const initial = useMemo(() => toForm(JSON.parse(savedKey) as NewTestCase), [savedKey]);
  const [form, setForm] = useState<Form>(initial);
  /** The stored content the form was last given, and what it last sent to be saved. */
  const shown = useRef(initial);
  const sent = useRef<Form | null>(null);
  // Takes what was stored, e.g. points trimmed, unless the Author has typed on since: that stays, unsaved.
  useEffect(() => {
    setForm((f) => (same(f, shown.current) || (sent.current && same(f, sent.current)) ? initial : f));
    shown.current = initial;
  }, [initial]);

  const dirty = !same(form, initial);
  useReportDirty(dirty, onDirtyChange);
  const canSave = dirty && form.question.trim() !== '';
  const { status, submit, onKeyDown, edited } = useFormSave(
    useCallback(() => {
      sent.current = form;
      return onSave(fromForm(form));
    }, [form, onSave]),
    canSave,
  );

  const edit = (change: Partial<Form>) => {
    setForm((f) => ({ ...f, ...change }));
    edited();
  };
  const shownLanguages = languages.includes(form.language) ? languages : [...languages, form.language];
  const cardTitle = (cardId: string) => cards.find((c) => c.id === cardId)?.path;
  const missingPersona = form.persona !== '' && !personas.some((p) => p.id === form.persona);
  const field = (key: string) => `case-${number}-${key}`;

  return (
    <div className={dirty ? 'test-case pending' : 'test-case'} onKeyDown={onKeyDown}>
      <label className="item-label" htmlFor={field('question')}>
        {t('studio.tests.question', { number })}
      </label>
      <textarea
        id={field('question')}
        className="item-text test-question"
        lang={form.language}
        value={form.question}
        onChange={(e) => edit({ question: e.target.value })}
      />
      <div className="item-row">
        <label htmlFor={field('language')}>{t('studio.tests.language')}</label>
        <select id={field('language')} value={form.language} onChange={(e) => edit({ language: e.target.value })}>
          {shownLanguages.map((l) => (
            <option key={l} value={l}>
              {languageName(l)}
            </option>
          ))}
        </select>
      </div>
      <div className="item-row">
        <label htmlFor={field('persona')}>{t('studio.tests.persona')}</label>
        <select id={field('persona')} value={form.persona} onChange={(e) => edit({ persona: e.target.value })}>
          <option value="">{t('studio.tests.noPersona')}</option>
          {missingPersona && <option value={form.persona}>{t('studio.tests.deletedPersona')}</option>}
          {personas.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      <p className="item-label">{t('studio.tests.expectedCards')}</p>
      <p className="hint">{t('studio.tests.expectedCardsHint')}</p>
      {form.expectedCards.length > 0 && (
        <ul className="expected-cards">
          {form.expectedCards.map((cardId) => (
            <li key={cardId}>
              <span className={cardTitle(cardId) ? undefined : 'missing'}>{cardTitle(cardId) ?? t('studio.tests.unknownCard', { id: cardId })}</span>
              <button
                type="button"
                className="quiet"
                aria-label={t('studio.tests.removeCard')}
                title={t('studio.tests.removeCard')}
                onClick={() => edit({ expectedCards: form.expectedCards.filter((c) => c !== cardId) })}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <select
        aria-label={t('studio.tests.addCard')}
        value=""
        onChange={(e) => e.target.value && edit({ expectedCards: [...form.expectedCards, e.target.value] })}
      >
        <option value="">{t('studio.tests.addCard')}</option>
        {cards
          .filter((c) => !form.expectedCards.includes(c.id))
          .map((c) => (
            <option key={c.id} value={c.id}>
              {c.path}
            </option>
          ))}
      </select>
      <div className="test-points">
        <label>
          <span className="item-label">{t('studio.tests.mustSay')}</span>
          <textarea className="item-text" lang={form.language} value={form.mustSay} onChange={(e) => edit({ mustSay: e.target.value })} />
        </label>
        <label>
          <span className="item-label">{t('studio.tests.mustNotSay')}</span>
          <textarea className="item-text" lang={form.language} value={form.mustNotSay} onChange={(e) => edit({ mustNotSay: e.target.value })} />
        </label>
      </div>
      <p className="hint">{t('studio.tests.pointsHint')}</p>
      <FormActions
        status={status}
        dirty={dirty}
        canSave={canSave}
        deleteLabel={t('studio.tests.deleteCase')}
        onSave={() => void submit()}
        onDelete={onDelete}
      />
    </div>
  );
}

/** The Personas: made-up Citizen Profiles Test Cases are asked as. */
export function PersonasPanel({ onBack, onDirtyChange }: { onBack: () => void; onDirtyChange: (dirty: boolean) => void }) {
  const t = useT();
  const [personas, setPersonas] = useState<Persona[] | null>(null);
  const { error, run, load } = useAction();
  const markDirty = useDirtyForms(onDirtyChange);

  const reload = useCallback(() => load(async () => setPersonas(await listPersonas(studio))), [load]);
  useEffect(() => void reload(), [reload]);

  async function add() {
    const name = window.prompt(t('studio.tests.addPersonaPrompt'))?.trim();
    if (!name) return;
    if (await run(() => addPersona(studio, { name, profile: '' }))) await reload();
  }

  return (
    <section className="tests personas">
      <p>
        <button type="button" className="quiet" onClick={onBack}>
          ← {t('studio.tests.back')}
        </button>
      </p>
      <h1>{t('studio.tests.personas')}</h1>
      <p className="hint">{t('studio.tests.personasIntro')}</p>
      <ErrorLine error={error} />
      <p>
        <button type="button" className="primary" onClick={() => void add()}>
          {t('studio.tests.addPersona')}
        </button>
      </p>
      {personas === null ? (
        <p className="hint">{t('studio.common.loading')}</p>
      ) : personas.length === 0 ? (
        <p className="hint">{t('studio.tests.noPersonas')}</p>
      ) : (
        <ul className="persona-list">
          {personas.map((p) => (
            <li key={p.id}>
              <PersonaForm
                persona={p}
                onDirtyChange={(d) => markDirty(p.id, d)}
                onSave={(next) => run(() => savePersona(studio, p.id, next))}
                onDelete={async () => {
                  if (!window.confirm(t.confirm('confirm.deletePersona', { name: p.name }))) return;
                  if (await run(() => deletePersona(studio, p.id))) await reload();
                }}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PersonaForm({
  persona,
  onDirtyChange,
  onSave,
  onDelete,
}: {
  persona: Persona;
  onDirtyChange: (dirty: boolean) => void;
  /** Whether it was saved. */
  onSave: (persona: NewPersona) => Promise<boolean>;
  onDelete: () => void;
}) {
  const t = useT();
  const [form, setForm] = useState<NewPersona>({ name: persona.name, profile: persona.profile });
  const [saved, setSaved] = useState<NewPersona>(form);
  const dirty = form.name !== saved.name || form.profile !== saved.profile;
  useReportDirty(dirty, onDirtyChange);
  const canSave = dirty && form.name.trim() !== '';
  const { status, submit, onKeyDown, edited } = useFormSave(
    useCallback(async () => {
      const next = { name: form.name.trim(), profile: form.profile.trim() };
      const done = await onSave(next);
      if (done) {
        setSaved(next);
        // Typed on while saving: that stays, unsaved.
        setForm((f) => (f === form ? next : f));
      }
      return done;
    }, [form, onSave]),
    canSave,
  );
  const edit = (change: Partial<NewPersona>) => {
    setForm((f) => ({ ...f, ...change }));
    edited();
  };

  return (
    <div className={dirty ? 'test-case pending' : 'test-case'} onKeyDown={onKeyDown}>
      <label className="item-row">
        <span>{t('studio.tests.personaName')}</span>
        <input value={form.name} onChange={(e) => edit({ name: e.target.value })} />
      </label>
      <label>
        <span className="item-label">{t('studio.tests.personaProfile')}</span>
        <textarea className="item-text" value={form.profile} onChange={(e) => edit({ profile: e.target.value })} />
      </label>
      <FormActions
        status={status}
        dirty={dirty}
        canSave={canSave}
        deleteLabel={t('studio.tests.deletePersona')}
        onSave={() => void submit()}
        onDelete={onDelete}
      />
    </div>
  );
}
