// "Open" on a hand-over: the record's own screen for people who may use it; for everyone else (the receiving department)
// a read-only view of what was handed over, so it can be checked before it is accepted.
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Modal } from '../../components/Modal';
import { useToast } from '../../components/Toast';
import { api, download } from '../../lib/api';
import { saveBlob } from '../../lib/download';
import { toUiMessage } from '../../lib/errors';
import { useMenu } from '../../lib/menu';
import { useLoad } from '../../lib/useLoad';

interface HandedOver {
  title: string;
  docNo: string;
  docDate: string;
  parties: { role: string; name: string }[];
  facts: { label: string; value: string }[];
  lines: { columns: { key: string; label: string }[]; rows: Record<string, string | number | null>[] } | null;
  totals: { label: string; value: string }[];
  files: { id: string; title: string; fileName: string }[];
}

function HandoverView({ movementId, onClose }: { movementId: string; onClose: () => void }) {
  const toast = useToast();
  const doc = useLoad(() => api<HandedOver>(`/work/movements/${movementId}/document`), [movementId]);
  const d = doc.data;
  const save = async (id: string, name: string): Promise<void> => {
    try {
      const file = await download(`/work/movements/${movementId}/document/files/${id}`);
      saveBlob(file.blob, file.filename ?? name);
    } catch (e) {
      toast(toUiMessage(e));
    }
  };
  return (
    <Modal
      title={d ? `${d.title} · ${d.docNo}` : 'Handed-over record'}
      sub={d ? `${d.docDate} · read only` : ''}
      onClose={onClose}
      footer={
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
      }
    >
      {doc.error ? <p role="alert">{doc.error}</p> : null}
      {!d && !doc.error ? <p>Loading…</p> : null}
      {d ? (
        <>
          <div className="table-wrap">
            <table>
              <tbody>
                {[...d.parties.map((p) => ({ label: p.role, value: p.name })), ...d.facts, ...d.totals].map((f, i) => (
                  <tr key={`${f.label}-${i}`}>
                    <th>{f.label}</th>
                    <td>{f.value || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {d.lines ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    {d.lines.columns.map((c) => (
                      <th key={c.key}>{c.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {d.lines.rows.map((r, i) => (
                    <tr key={i}>
                      {d.lines!.columns.map((c) => (
                        <td key={c.key}>{r[c.key] ?? '—'}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          <h4>Attached documents</h4>
          {d.files.length === 0 ? <p className="v8-sub">Nothing is attached to this record.</p> : null}
          {d.files.map((f) => (
            <p key={f.id}>
              <button type="button" className="btn sm" onClick={() => void save(f.id, f.fileName)}>
                Download
              </button>{' '}
              {f.title}
            </p>
          ))}
        </>
      ) : null}
    </Modal>
  );
}

export function MovementOpen({
  movement,
  className,
  label,
  children,
}: {
  movement: { id: string; doc_type: string };
  className?: string;
  label?: string;
  children: ReactNode;
}) {
  const menu = useMenu();
  const [open, setOpen] = useState(false);
  const mayUseScreen = menu.status !== 'ready' || menu.families.some((f) => f.items.some((i) => i.id === movement.doc_type));
  if (mayUseScreen)
    return (
      <Link to={`/m/${movement.doc_type}`} className={className} aria-label={label}>
        {children}
      </Link>
    );
  return (
    <>
      <button type="button" className={className ?? 'btn sm'} aria-label={label} onClick={() => setOpen(true)}>
        {children}
      </button>
      {open ? <HandoverView movementId={movement.id} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
