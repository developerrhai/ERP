// In-browser preview of a stored file (PDF, picture) with a Download button. Used for "View Drawing File" in the Customer
// Drawing Master, Drawing Control and the ECR / ECN formats. Other file types offer the download only.
import { useEffect, useState } from 'react';
import { saveBlob } from '../lib/download';
import { toUiError } from '../lib/errors';
import { ErrorMessage } from './ErrorMessage';
import { Modal } from './Modal';

export interface PreviewSource {
  title: string;
  /** fetches the file with the user's session (the API never serves a file without it) */
  load: () => Promise<{ blob: Blob; filename: string | null }>;
  mimeType?: string;
}

export function FilePreview({ source, onClose }: { source: PreviewSource; onClose: () => void }) {
  const [file, setFile] = useState<{ url: string; blob: Blob; name: string; type: string } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let url = '';
    let alive = true;
    source
      .load()
      .then(({ blob, filename }) => {
        if (!alive) return;
        const name = filename ?? source.title;
        const ext = /\.([A-Za-z0-9]+)$/.exec(name)?.[1]?.toLowerCase() ?? '';
        const type = source.mimeType ?? blob.type ?? (ext === 'pdf' ? 'application/pdf' : '');
        const typed = new Blob([blob], { type: type || blob.type });
        url = URL.createObjectURL(typed);
        setFile({ url, blob: typed, name, type: type || blob.type });
      })
      .catch((e: unknown) => alive && setError(toUiError(e).message));
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const viewable = file ? file.type === 'application/pdf' || file.type.startsWith('image/') : false;
  return (
    <Modal
      title={source.title}
      sub={file?.name}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
          <button type="button" className="btn primary" disabled={!file} onClick={() => file && saveBlob(file.blob, file.name)}>
            Download
          </button>
        </>
      }
    >
      {error ? <ErrorMessage>{error}</ErrorMessage> : null}
      {!file && !error ? <p className="v8-sub">Loading…</p> : null}
      {file && viewable && file.type === 'application/pdf' ? (
        <iframe title={source.title} src={file.url} style={{ width: '100%', height: '70vh', border: '1px solid #ccc' }} />
      ) : null}
      {file && viewable && file.type.startsWith('image/') ? <img alt={source.title} src={file.url} style={{ maxWidth: '100%' }} /> : null}
      {file && !viewable ? <p>This file type cannot be previewed in the browser. Use Download to open it.</p> : null}
    </Modal>
  );
}
