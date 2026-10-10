import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FEEDBACK_MAX_LENGTH,
  feedbackAsText,
  listFeedback,
  sendFeedback,
  setFeedbackStatus,
  type Feedback,
  type FeedbackAbout,
  type FeedbackKind,
  type FeedbackStatus,
} from '../core';
import { studio } from '../firebase';
import { when } from './format';
import { useT } from './texts';

/**
 * The top bar's Feedback button and its dialog, for every member: first a suggestion or a bug, then the Studio or
 * the app, then the text. `page` names what was open, so a Publisher knows where it happened.
 */
export function FeedbackButton({ page }: { page: string }) {
  const t = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  const [kind, setKind] = useState<FeedbackKind | null>(null);
  const [about, setAbout] = useState<FeedbackAbout | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function open() {
    setKind(null);
    setAbout(null);
    setText('');
    setSent(false);
    setError(null);
    dialog.current?.showModal();
  }

  async function send() {
    if (!kind || !about) return;
    setSending(true);
    setError(null);
    try {
      await sendFeedback(studio, { kind, about, text, page });
      setSent(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  }

  const step = sent ? 'sent' : kind === null ? 'kind' : about === null ? 'about' : 'text';

  return (
    <>
      <button type="button" className="topbar-feedback" onClick={open}>
        {t('studio.feedback.button')}
      </button>
      <dialog ref={dialog} className="feedback-dialog" aria-labelledby="feedback-title">
        <h2 id="feedback-title">{t('studio.feedback.title')}</h2>
        {step === 'kind' && (
          <Choice
            question={t('studio.feedback.kindQuestion')}
            options={[
              { value: 'suggestion', label: t('studio.feedback.suggestion'), hint: t('studio.feedback.suggestionHint') },
              { value: 'bug', label: t('studio.feedback.bug'), hint: t('studio.feedback.bugHint') },
            ]}
            onChoose={(v) => setKind(v as FeedbackKind)}
          />
        )}
        {step === 'about' && (
          <Choice
            question={t('studio.feedback.aboutQuestion')}
            options={[
              { value: 'studio', label: t('studio.feedback.studio'), hint: t('studio.feedback.studioHint') },
              { value: 'app', label: t('studio.feedback.app'), hint: t('studio.feedback.appHint') },
            ]}
            onChoose={(v) => setAbout(v as FeedbackAbout)}
          />
        )}
        {step === 'text' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <label className="feedback-text">
              {kind === 'bug' ? t('studio.feedback.bugText') : t('studio.feedback.suggestionText')}
              <textarea
                value={text}
                autoFocus
                rows={7}
                maxLength={FEEDBACK_MAX_LENGTH}
                onChange={(e) => setText(e.target.value)}
              />
            </label>
            {error && <p className="error">{error}</p>}
            <div className="feedback-actions">
              <button type="submit" className="primary" disabled={sending || !text.trim()}>
                {sending ? t('studio.feedback.sending') : t('studio.feedback.send')}
              </button>
              <button type="button" onClick={() => setAbout(null)} disabled={sending}>
                {t('studio.feedback.back')}
              </button>
            </div>
          </form>
        )}
        {step === 'sent' && <p role="status">{t('studio.feedback.sent')}</p>}
        {step !== 'text' && (
          <div className="feedback-actions">
            {step === 'about' && (
              <button type="button" onClick={() => setKind(null)}>
                {t('studio.feedback.back')}
              </button>
            )}
            <button type="button" onClick={() => dialog.current?.close()}>
              {step === 'sent' ? t('studio.feedback.close') : t('studio.common.cancel')}
            </button>
          </div>
        )}
      </dialog>
    </>
  );
}

function Choice({
  question,
  options,
  onChoose,
}: {
  question: string;
  options: { value: string; label: string; hint: string }[];
  onChoose: (value: string) => void;
}) {
  return (
    <fieldset className="feedback-choice">
      <legend>{question}</legend>
      {options.map((o) => (
        <button key={o.value} type="button" onClick={() => onChoose(o.value)}>
          <strong>{o.label}</strong>
          <span>{o.hint}</span>
        </button>
      ))}
    </fieldset>
  );
}

type Filter<T extends string> = T | 'all';

/** Publisher only: every Feedback sent, newest first, to filter and mark done. */
export function FeedbackPanel() {
  const t = useT();
  const [items, setItems] = useState<Feedback[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<Filter<FeedbackKind>>('all');
  const [about, setAbout] = useState<Filter<FeedbackAbout>>('all');
  const [status, setStatus] = useState<Filter<FeedbackStatus>>('new');
  const [copied, setCopied] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setItems(await listFeedback(studio));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function mark(id: string, next: FeedbackStatus) {
    try {
      await setFeedbackStatus(studio, id, next);
    } catch (e) {
      setError((e as Error).message);
    }
    await reload();
  }

  async function copy(f: Feedback) {
    try {
      await navigator.clipboard.writeText(feedbackAsText(f));
      setCopied(f.id);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const shown = (items ?? []).filter(
    (f) => (kind === 'all' || f.kind === kind) && (about === 'all' || f.about === about) && (status === 'all' || f.status === status),
  );

  return (
    <section className="feedback">
      <h1>{t('studio.publisher.feedback.title')}</h1>
      <div className="feedback-filters">
        <label>
          {t('studio.publisher.feedback.kind')}
          <select value={kind} onChange={(e) => setKind(e.target.value as Filter<FeedbackKind>)}>
            <option value="all">{t('studio.publisher.feedback.all')}</option>
            <option value="suggestion">{t('studio.publisher.feedback.suggestions')}</option>
            <option value="bug">{t('studio.publisher.feedback.bugs')}</option>
          </select>
        </label>
        <label>
          {t('studio.publisher.feedback.about')}
          <select value={about} onChange={(e) => setAbout(e.target.value as Filter<FeedbackAbout>)}>
            <option value="all">{t('studio.publisher.feedback.all')}</option>
            <option value="studio">{t('studio.feedback.studio')}</option>
            <option value="app">{t('studio.feedback.app')}</option>
          </select>
        </label>
        <label>
          {t('studio.publisher.feedback.status')}
          <select value={status} onChange={(e) => setStatus(e.target.value as Filter<FeedbackStatus>)}>
            <option value="new">{t('studio.publisher.feedback.new')}</option>
            <option value="done">{t('studio.publisher.feedback.done')}</option>
            <option value="all">{t('studio.publisher.feedback.all')}</option>
          </select>
        </label>
      </div>
      {error && <p className="error">{error}</p>}
      {items === null && !error && <p className="hint">{t('studio.common.loading')}</p>}
      {items !== null && shown.length === 0 && <p className="hint">{t('studio.publisher.feedback.none')}</p>}
      <ul>
        {shown.map((f) => (
          <li key={f.id} className={f.status === 'done' ? 'done' : undefined}>
            <p className="feedback-meta">
              <span className={`feedback-kind ${f.kind}`}>
                {f.kind === 'bug' ? t('studio.feedback.bug') : t('studio.feedback.suggestion')}
              </span>
              <span>{f.about === 'app' ? t('studio.feedback.app') : t('studio.feedback.studio')}</span>
            </p>
            <p className="feedback-body">{f.text}</p>
            <p className="feedback-from">
              {t('studio.publisher.feedback.from', { author: f.author, when: when.format(f.sentAt), page: f.page })}
            </p>
            <div className="feedback-item-actions">
              <button type="button" onClick={() => mark(f.id, f.status === 'new' ? 'done' : 'new')}>
                {f.status === 'new' ? t('studio.publisher.feedback.markDone') : t('studio.publisher.feedback.markNew')}
              </button>
              <button type="button" onClick={() => copy(f)}>
                {copied === f.id ? t('studio.publisher.feedback.copied') : t('studio.publisher.feedback.copy')}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
