// The documents of one record as a visible table with the upload controls above it (CRM / Sales SRS: customer
// compliance papers, RFQ drawings and specification sheets). Files are stored by the record documents API.
import { ExtraCells, ExtraHead } from '../../components/ExtraColumns';
import { useEffect, useRef, useState } from 'react';
import { ErrorMessage } from '../../components/ErrorMessage';
import { Modal } from '../../components/Modal';
import { download } from '../../lib/api';
import { toUiError } from '../../lib/errors';
import { formatDateTime } from '../../lib/format';
import { useLoad } from '../../lib/useLoad';
import {
  ACCEPT,
  deleteDocument,
  downloadDocument,
  formatBytes,
  listDocuments,
  MAX_FILE_MB,
  uploadDocument,
  type DocumentRow,
} from '../generic/phase4Api';

export type DocKind = readonly [type: string, label: string];

const PREVIEWABLE = /^(application\/pdf|image\/(png|jpeg))$/;

/** The bytes of one stored document. */
const fetchDocument = (pageId: string, recordId: string, docId: string) =>
  download(`/pages/${pageId}/records/${recordId}/documents/${docId}/download`);

export function DocsBoard({
  pageId,
  recordId,
  kinds,
  canEdit,
  only,
  empty = 'No documents uploaded yet.',
}: {
  pageId: string;
  recordId: string;
  /** what can be uploaded here, as [stored type, label] */
  kinds: readonly DocKind[];
  canEdit: boolean;
  /** show only these stored types (default: everything on the record) */
  only?: readonly string[];
  empty?: string;
}) {
  const docs = useLoad(() => listDocuments(pageId, recordId), [pageId, recordId]);
  const input = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState(kinds[0]?.[0] ?? 'OTHER');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<{ name: string; url: string; image: boolean } | null>(null);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);

  const label = (type: string): string => kinds.find(([t]) => t === type)?.[1] ?? type;
  const rows = (docs.data ?? []).filter((d) => !only || only.includes(d.docType));

  async function act(fn: () => Promise<unknown>): Promise<void> {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(toUiError(e).message);
    } finally {
      setBusy(false);
    }
  }

  const upload = (files: FileList | null): void => {
    const list = Array.from(files ?? []);
    if (list.length === 0) return;
    void act(async () => {
      for (const file of list) {
        if (file.size > MAX_FILE_MB * 1024 * 1024) throw new Error(`${file.name} is larger than ${MAX_FILE_MB} MB.`);
        await uploadDocument(pageId, recordId, file, { docType: kind });
      }
    }).finally(() => {
      if (input.current) input.current.value = '';
      docs.reload();
    });
  };

  const view = (d: DocumentRow): void =>
    void act(async () => {
      const { blob } = await fetchDocument(pageId, recordId, d.id);
      setPreview({ name: d.fileName, url: URL.createObjectURL(new Blob([blob], { type: d.mimeType })), image: d.mimeType.startsWith('image/') });
    });

  return (
    <section aria-label="Documents">
      {canEdit ? (
        <div className="recordbar">
          {kinds.length > 1 ? (
            <select aria-label="Document type" value={kind} onChange={(e) => setKind(e.target.value)}>
              {kinds.map(([t, l]) => (
                <option key={t} value={t}>
                  {l}
                </option>
              ))}
            </select>
          ) : null}
          <button type="button" className="btn primary" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? 'Working…' : '＋ Upload Docs'}
          </button>
          <input ref={input} type="file" multiple accept={ACCEPT} style={{ display: 'none' }} aria-label="Choose files" onChange={(e) => upload(e.target.files)} />
          <span className="muted">PDF, image, Excel, Word, CAD (.dwg .dxf .step) — up to {MAX_FILE_MB} MB each</span>
        </div>
      ) : null}
      {error ? <ErrorMessage>{error}</ErrorMessage> : null}
      {docs.error ? <ErrorMessage>{docs.error}</ErrorMessage> : null}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Type</th>
              <th scope="col">File</th>
              <th scope="col">Size</th>
              <th scope="col">Uploaded by</th>
              <th scope="col">Uploaded on</th>
              <ExtraHead />
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr className="empty-row">
                <td colSpan={6}>{docs.loading ? 'Loading…' : empty}</td>
              </tr>
            ) : null}
            {rows.map((d) => (
              <tr key={d.id}>
                <td>{label(d.docType)}</td>
                <td>{d.fileName}</td>
                <td>{formatBytes(d.size)}</td>
                <td>{d.createdBy?.name ?? '—'}</td>
                <td>{formatDateTime(d.createdAt)}</td>
                <ExtraCells id={d.id} />
                <td>
                  <div className="actions">
                    {PREVIEWABLE.test(d.mimeType) ? (
                      <button type="button" className="btn sm" disabled={busy} onClick={() => view(d)}>
                        View
                      </button>
                    ) : null}
                    <button type="button" className="btn sm" disabled={busy} onClick={() => void act(() => downloadDocument(pageId, recordId, d))}>
                      Download
                    </button>
                    {canEdit ? (
                      <button
                        type="button"
                        className="btn sm danger"
                        disabled={busy}
                        onClick={() => void act(async () => { await deleteDocument(pageId, recordId, d.id); docs.reload(); })}
                      >
                        Remove
                      </button>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {preview ? (
        <Modal title={preview.name} onClose={() => setPreview(null)} footer={<button type="button" className="btn" onClick={() => setPreview(null)}>Close</button>}>
          {preview.image ? (
            <img src={preview.url} alt={preview.name} style={{ maxWidth: '100%' }} />
          ) : (
            <iframe title={preview.name} src={preview.url} style={{ width: '100%', height: '70vh', border: 0 }} />
          )}
        </Modal>
      ) : null}
    </section>
  );
}
