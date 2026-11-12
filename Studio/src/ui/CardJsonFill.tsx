import { useState } from 'react';
import { applyCardJson, CardJsonError, cardJsonPrompt, type CardContent, type CardJsonContext, type Language } from '../core';
import { languageName } from './format';
import { useT } from './texts';

/**
 * A widget in the card's settings: copy the AI instructions (never shown), ask an AI about a topic, paste the JSON it
 * returns, and the card's fields are filled in. Nothing is saved; the Author reads the card and saves it.
 */
export function CardJsonFill({
  card,
  context,
  onApply,
}: {
  card: CardContent;
  context: CardJsonContext;
  /** Receives the filled card and the languages written. */
  onApply: (card: CardContent, languages: Language[]) => void;
}) {
  const t = useT();
  const [pasted, setPasted] = useState('');
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  async function copy() {
    const prompt = cardJsonPrompt(context);
    try {
      await navigator.clipboard.writeText(prompt);
      setMessage({ kind: 'ok', text: t('studio.cardJson.copied') });
    } catch {
      setMessage({ kind: 'error', text: t('studio.cardJson.copyFailed') });
    }
  }

  function apply() {
    try {
      const result = applyCardJson(card, pasted, context);
      onApply(result.card, result.languages);
      setPasted('');
      const done = result.languages.length > 0 ? result.languages.map(languageName).join(', ') : t('studio.cardJson.noLanguages');
      setMessage({ kind: 'ok', text: [t('studio.cardJson.applied', { languages: done }), ...result.skipped].join(' ') });
    } catch (e) {
      if (!(e instanceof CardJsonError)) throw e;
      setMessage({ kind: 'error', text: e.message });
    }
  }

  return (
    <details className="card-setting card-json">
      <summary className="item-label">{t('studio.cardJson.title')}</summary>
      <p className="hint">{t('studio.cardJson.hint')}</p>
      <button type="button" onClick={() => void copy()}>
        {t('studio.cardJson.copy')}
      </button>
      <label>
        <span className="visually-hidden">{t('studio.cardJson.paste')}</span>
        <textarea
          value={pasted}
          rows={6}
          spellCheck={false}
          placeholder={t('studio.cardJson.paste')}
          onChange={(e) => {
            setPasted(e.target.value);
            setMessage(null);
          }}
        />
      </label>
      <button type="button" disabled={!pasted.trim()} onClick={apply}>
        {t('studio.cardJson.apply')}
      </button>
      {message && (
        <p className={message.kind === 'error' ? 'error' : 'hint'} role={message.kind === 'error' ? 'alert' : 'status'}>
          {message.text}
        </p>
      )}
    </details>
  );
}
