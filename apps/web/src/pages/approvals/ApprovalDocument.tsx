// QA 16-12: the document itself, shown to the approver before Approve / Reject.
import { useState } from 'react';
import { useToast } from '../../components/Toast';
import { RecordDocsModal } from '../../components/workspace/RecordDialogs';
import { api, download } from '../../lib/api';
import type { ApprovalRequest } from '../../lib/approvalsApi';
import { saveFile } from '../../lib/docsMailApi';
import { toUiMessage } from '../../lib/errors';
import { useLoad } from '../../lib/useLoad';

interface Pair {
  label: string;
  value: string;
}
interface DocumentView {
  title: string;
  docNo: string;
  docDate: string;
  parties: { role: string; name: string; gstin?: string; address?: string }[];
  facts: Pair[];
  lines: { columns: { key: string; label: string; align?: 'left' | 'right' }[]; rows: Record<string, string | number | null>[] } | null;
  sections: { title: string; rows?: Pair[]; text?: string }[];
  totals: Pair[];
  notes?: string;
}

const Facts = ({ rows }: { rows: Pair[] }) => (
  <table>
    <tbody>
      {rows.map((f, i) => (
        <tr key={`${f.label}-${i}`}>
          <th scope="row">{f.label}</th>
          <td>{f.value}</td>
        </tr>
      ))}
    </tbody>
  </table>
);

export function ApprovalDocument({ request }: { request: ApprovalRequest }) {
  const toast = useToast();
  const [files, setFiles] = useState(false);
  const base = `/approvals/requests/${request.id}`;
  const load = useLoad(() => api<DocumentView>(`${base}/document`), [request.id]);
  const d = load.data;
  const pdf = (): void => {
    download(`${base}/document.pdf`)
      .then((f) => saveFile(f, `${request.docCode}.pdf`))
      .catch((e: unknown) => toast(toUiMessage(e)));
  };
  return (
    <section aria-label="Document" className="card">
      <div className="actions">
        <button type="button" className="btn sm" onClick={pdf}>
          Download PDF
        </button>
        <button type="button" className="btn sm" onClick={() => setFiles(true)}>
          Attached files
        </button>
      </div>
      {load.error ? (
        <div className="msg error show static" role="alert">
          {load.error}
        </div>
      ) : null}
      {!d && load.loading ? <p className="v8-sub">Loading the document…</p> : null}
      {d ? (
        <>
          <h3>
            {d.title} {d.docNo}
          </h3>
          <p className="v8-sub">Dated {d.docDate}</p>
          {d.parties.map((p, i) => (
            <p key={i}>
              <b>{p.role}:</b> {[p.name, p.address, p.gstin ? `GSTIN ${p.gstin}` : ''].filter(Boolean).join(', ')}
            </p>
          ))}
          <div className="table-wrap">
            <Facts rows={d.facts} />
          </div>
          {d.lines ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    {d.lines.columns.map((c) => (
                      <th key={c.key} scope="col">
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {d.lines.rows.map((r, i) => (
                    <tr key={i}>
                      {d.lines!.columns.map((c) => (
                        <td key={c.key} style={{ textAlign: c.align ?? 'left' }}>
                          {r[c.key] ?? ''}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          {d.sections.map((s, i) => (
            <div key={i}>
              {s.title ? <h4>{s.title}</h4> : null}
              {s.rows?.length ? <Facts rows={s.rows} /> : null}
              {s.text ? <p>{s.text}</p> : null}
            </div>
          ))}
          {d.totals.length ? <Facts rows={d.totals} /> : null}
          {d.notes ? <p>{d.notes}</p> : null}
        </>
      ) : null}
      {files ? (
        <RecordDocsModal docType={request.docType} docId={request.docId} docNo={request.docCode} status={request.status} canEdit={false} onClose={() => setFiles(false)} />
      ) : null}
    </section>
  );
}
