import { useEffect, useRef, useState } from 'react';
import { describeImage, type ImageNode, type Language } from '../core';
import { studio } from '../firebase';
import { UploadImage } from './UploadImage';

/**
 * The images a card shows, in display order: attach from the Images section or upload a new one,
 * reorder, remove, and describe each in the card's language. A description belongs to the image,
 * so it is saved at once and is the same on every card showing the image.
 */
export function CardImages({
  attached,
  images,
  language,
  onChange,
  onImagesChanged,
}: {
  /** Image ids, in display order. */
  attached: string[];
  /** Null until the Images section has loaded. */
  images: ImageNode[] | null;
  language: Language;
  onChange: (attached: string[]) => void;
  /** An image was uploaded or described: reloads the Images section. */
  onImagesChanged: () => Promise<void>;
}) {
  const byId = new Map((images ?? []).map((i) => [i.imageId, i]));
  const available = (images ?? []).filter((i) => !attached.includes(i.imageId));

  function move(index: number, by: number) {
    const next = [...attached];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    onChange(next);
  }

  return (
    <div className="card-images">
      <p className="card-images-label">Images</p>
      {attached.length > 0 && (
        <ol>
          {attached.map((imageId, index) => {
            const image = byId.get(imageId);
            return (
              <li key={imageId} className="card-image">
                {image ? (
                  <img src={image.url} alt="" />
                ) : (
                  <span className="card-image-missing">{images ? 'Deleted image' : ''}</span>
                )}
                <div className="card-image-text">
                  <strong>{image?.name ?? imageId}</strong>
                  {image && <Description image={image} language={language} onSaved={onImagesChanged} />}
                </div>
                <div className="card-image-actions">
                  <button type="button" aria-label={`Move ${image?.name ?? imageId} up`} disabled={index === 0} onClick={() => move(index, -1)}>
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${image?.name ?? imageId} down`}
                    disabled={index === attached.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${image?.name ?? imageId} from this card`}
                    onClick={() => onChange(attached.filter((i) => i !== imageId))}
                  >
                    ×
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <div className="card-images-add">
        <label className="visually-hidden" htmlFor="card-attach-image">
          Attach an image
        </label>
        <select
          id="card-attach-image"
          value=""
          disabled={available.length === 0}
          onChange={(e) => e.target.value && onChange([...attached, e.target.value])}
        >
          <option value="">{available.length === 0 ? 'No other images uploaded' : 'Attach an image from Images…'}</option>
          {available.map((i) => (
            <option key={i.imageId} value={i.imageId}>
              {i.name}
            </option>
          ))}
        </select>
        <UploadImage
          label="Upload new…"
          onUploaded={async (imageId) => {
            await onImagesChanged();
            if (!attached.includes(imageId)) onChange([...attached, imageId]);
          }}
        />
      </div>
    </div>
  );
}

/** One image's description in the card's language, saved when the field is left. */
function Description({ image, language, onSaved }: { image: ImageNode; language: Language; onSaved: () => Promise<void> }) {
  const saved = image.description[language] ?? '';
  const [text, setText] = useState(saved);
  const [status, setStatus] = useState<string | null>(null);
  /** The text last sent: Enter and then leaving the field save it once. */
  const sent = useRef(saved);

  useEffect(() => {
    setText(saved);
    sent.current = saved;
  }, [saved]);

  async function save() {
    if (text.trim() === sent.current.trim()) return;
    sent.current = text;
    setStatus('Saving…');
    try {
      await describeImage(studio, image.imageId, language, text);
      setStatus('Saved for every card showing this image');
      void onSaved();
    } catch (e) {
      sent.current = saved;
      setStatus(`Not saved: ${(e as Error).message}`);
    }
  }

  return (
    <>
      <input
        aria-label={`What ${image.name} shows`}
        value={text}
        placeholder="What the image shows"
        onChange={(e) => {
          setText(e.target.value);
          setStatus(null);
        }}
        onBlur={() => void save()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            void save();
          }
        }}
      />
      {status && (
        <span className="card-image-status" role="status">
          {status}
        </span>
      )}
    </>
  );
}
