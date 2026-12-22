// Customer Drawing Master: "View Drawing File" on every row (Engineering / CDM report 12221, §4A). Opens the drawing in
// the in-browser preview; a drawing with several files first lists them.
import { useState } from 'react';
import { FilePreview } from '../../components/FilePreview';
import { Modal } from '../../components/Modal';
import { useToast } from '../../components/Toast';
import { download } from '../../lib/api';
import { toUiError } from '../../lib/errors';
import { listDocuments, type DocumentRow } from './phase4Api';

export function DrawingFileButton({ pageId, recordId, code }: { pageId: string; recordId: string; code: string }) {
  const toast = useToast();
  const [files, setFiles] = useState<DocumentRow[] | null>(null);
  const [show, setShow] = useState<DocumentRow | null>(null);
  const [busy, setBusy] = useState(false);

  async function open(): Promise<void> {
    setBusy(true);
    try {
      const docs = (await listDocuments(pageId, recordId)).filter((d) => d.scanStatus === 'CLEAN');
      if (docs.length === 0) toast(`No drawing file is attached to ${code} yet.`);
      else if (docs.length === 1) setShow(docs[0] ?? null);
      else setFiles(docs);
    } catch (e) {
      toast(toUiError(e).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="btn sm primary" aria-label={`View Drawing File ${code}`} title="Open the drawing file" disabled={busy} onClick={() => void open()}>
        View Drawing File
      </button>
      {files && !show ? (
        <Modal
          size="sm"
          title={`Drawing files — ${code}`}
          onClose={() => setFiles(null)}
          footer={
            <button type="button" className="btn" onClick={() => setFiles(null)}>
              Close
            </button>
          }
        >
          <ul className="doc-list">
            {files.map((d) => (
              <li key={d.id}>
                <b>{d.title}</b> <span className="v8-sub">{d.fileName}</span>{' '}
                <button type="button" className="btn sm" onClick={() => setShow(d)}>
                  View
                </button>
              </li>
            ))}
          </ul>
        </Modal>
      ) : null}
      {show ? (
        <FilePreview
          source={{
            title: show.title,
            mimeType: show.mimeType,
            load: () => download(`/pages/${encodeURIComponent(pageId)}/records/${encodeURIComponent(recordId)}/documents/${encodeURIComponent(show.id)}/download`),
          }}
          onClose={() => setShow(null)}
        />
      ) : null}
    </>
  );
}
