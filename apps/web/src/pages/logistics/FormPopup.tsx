// One pop-up form for the Logistics, Fleet and Gate pages: fields, optional repeating lines, Save. Drop-down lists are
// read from /logistics/options/<list>.
import { useEffect, useState, type FormEvent } from 'react';
import { Modal } from '../../components/Modal';
import { request } from '../../lib/api';
import { message } from '../wms/WmsRegister';

export interface Field {
  name: string;
  label: string;
  type?: 'text' | 'number' | 'date' | 'datetime' | 'check';
  /** a server list (/logistics/options/<list>) or fixed [value, label] choices make the field a drop-down */
  list?: string;
  choices?: [string, string][];
  required?: boolean;
  initial?: string | number | boolean;
  hint?: string;
}

export interface FormSpec {
  title: string;
  fields: Field[];
  lines?: { label: string; fields: Field[]; min?: number };
  save: string;
  done: string;
  submit: (values: Record<string, unknown>, lines: Record<string, unknown>[]) => Promise<unknown>;
  /** the record being edited */
  load?: () => Promise<Record<string, unknown>>;
}

type Values = Record<string, string | boolean>;
type Option = { id: string; label: string };

const blank = (fields: Field[]): Values =>
  Object.fromEntries(fields.map((f) => [f.name, f.type === 'check' ? Boolean(f.initial) : String(f.initial ?? '')]));

const shown = (f: Field, v: unknown): string | boolean => {
  if (f.type === 'check') return Boolean(v);
  if (v === null || v === undefined) return '';
  if (f.type === 'date') return String(v).slice(0, 10);
  if (f.type === 'datetime') {
    const d = new Date(String(v));
    return Number.isNaN(d.getTime()) ? '' : new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  }
  return String(v);
};

/** What is sent: numbers as numbers; an empty field is left out on a new record and cleared on an edit. */
function payload(fields: Field[], values: Values, editing: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    const v = values[f.name];
    if (f.type === 'check') out[f.name] = Boolean(v);
    else if (v === '' || v === undefined) {
      if (editing) out[f.name] = null;
    } else if (f.type === 'number') out[f.name] = Number(v);
    else if (f.type === 'datetime') out[f.name] = new Date(String(v)).toISOString();
    else out[f.name] = String(v).trim();
  }
  return out;
}

function Input({ f, value, options, onChange }: { f: Field; value: string | boolean; options: Option[] | undefined; onChange: (v: string | boolean) => void }) {
  const label = `${f.label}${f.required ? ' *' : ''}`;
  if (f.type === 'check') {
    return (
      <div className="field">
        <label>
          <input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} /> {label}
        </label>
      </div>
    );
  }
  const choices: [string, string][] | undefined = f.choices ?? (f.list ? (options ?? []).map((o) => [o.id, o.label]) : undefined);
  return (
    <div className="field">
      <label>
        {label}
        {choices ? (
          <select required={f.required} value={String(value)} onChange={(e) => onChange(e.target.value)}>
            <option value="">{f.list && !options ? 'Loading…' : f.list && options?.length === 0 ? 'Nothing to choose yet' : '— choose —'}</option>
            {choices.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        ) : (
          <input
            type={f.type === 'datetime' ? 'datetime-local' : (f.type ?? 'text')}
            {...(f.type === 'number' ? { min: 0, step: 'any' } : {})}
            required={f.required}
            value={String(value)}
            onChange={(e) => onChange(e.target.value)}
          />
        )}
      </label>
      {f.hint ? <span className="v8-sub">{f.hint}</span> : null}
    </div>
  );
}

export function FormPopup({ spec, onClose, onSaved }: { spec: FormSpec; onClose: () => void; onSaved: (done: string) => void }) {
  const [values, setValues] = useState<Values>(() => blank(spec.fields));
  const [lines, setLines] = useState<Values[]>(() => Array.from({ length: spec.lines?.min ?? 0 }, () => blank(spec.lines!.fields)));
  const [options, setOptions] = useState<Record<string, Option[]>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(Boolean(spec.load));

  // the spec is fixed for the life of the pop-up
  useEffect(() => {
    let live = true;
    const lists = [...new Set([...spec.fields, ...(spec.lines?.fields ?? [])].flatMap((f) => (f.list ? [f.list] : [])))];
    for (const list of lists) {
      request<Option[]>(`/logistics/options/${list}`)
        .then((r) => live && setOptions((o) => ({ ...o, [list]: r.data })))
        .catch((e: unknown) => live && setError(message(e)));
    }
    spec
      .load?.()
      .then((rec) => {
        if (!live) return;
        setValues(Object.fromEntries(spec.fields.map((f) => [f.name, shown(f, rec[f.name])])));
        setLoading(false);
      })
      .catch((e: unknown) => live && setError(message(e)));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const send = (e: FormEvent): void => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    const editing = Boolean(spec.load);
    spec
      .submit(
        payload(spec.fields, values, editing),
        lines.map((l) => payload(spec.lines!.fields, l, false)),
      )
      .then(() => onSaved(spec.done))
      .catch((err: unknown) => {
        setError(message(err));
        setBusy(false);
      });
  };

  return (
    <Modal
      title={spec.title}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="logistics-form" className="btn primary" disabled={busy || loading}>
            {busy ? 'Saving…' : spec.save}
          </button>
        </>
      }
    >
      <form id="logistics-form" onSubmit={send}>
        {error ? (
          <div className="msg error show static" role="alert">
            {error}
          </div>
        ) : null}
        <div className="grid2">
          {spec.fields.map((f) => (
            <Input key={f.name} f={f} value={values[f.name] ?? ''} options={f.list ? options[f.list] : undefined} onChange={(v) => setValues((cur) => ({ ...cur, [f.name]: v }))} />
          ))}
        </div>
        {spec.lines ? (
          <fieldset className="lines">
            <legend>{spec.lines.label}</legend>
            {lines.map((line, i) => (
              <div key={i} className="line-row grid2">
                {spec.lines!.fields.map((f) => (
                  <Input
                    key={f.name}
                    f={f}
                    value={line[f.name] ?? ''}
                    options={f.list ? options[f.list] : undefined}
                    onChange={(v) => setLines((cur) => cur.map((l, j) => (j === i ? { ...l, [f.name]: v } : l)))}
                  />
                ))}
                {lines.length > (spec.lines!.min ?? 0) ? (
                  <div className="field">
                    <button type="button" className="btn sm danger" onClick={() => setLines((cur) => cur.filter((_, j) => j !== i))}>
                      Remove line
                    </button>
                  </div>
                ) : null}
              </div>
            ))}
            <button type="button" className="btn sm" onClick={() => setLines((cur) => [...cur, blank(spec.lines!.fields)])}>
              ＋ Add line
            </button>
          </fieldset>
        ) : null}
      </form>
    </Modal>
  );
}
