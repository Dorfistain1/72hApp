import { useRef, useState } from 'react';
import { uploadImage } from '../core';
import { studio } from '../firebase';
import { useT } from './texts';

/** A button that picks an image file and uploads it into the Images section; reports the image id. */
export function UploadImage({
  label,
  className,
  onUploaded,
}: {
  label?: string;
  className?: string;
  onUploaded: (imageId: string) => void | Promise<void>;
}) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    try {
      await onUploaded(await uploadImage(studio, file, file.name));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className={className} disabled={busy} onClick={() => input.current?.click()}>
        {busy ? t('studio.upload.uploading') : (label ?? t('studio.upload.image'))}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void upload(file);
        }}
      />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
