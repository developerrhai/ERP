// The custom fields of a record on its Edit form and in the register tables. Add forms get them from DemoFields
// (inside Modal); this file covers changing them afterwards and seeing them in the list.
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, ApiError } from '../lib/api';
import { alreadyAsked } from './DemoFields';
import { useToast } from './Toast';

export interface ExtraDef {
  key: string;
  label: string;
  type: string;
  options: string[] | null;
  required: boolean;
  help: string | null;
  default: string | null;
  inList: boolean;
}

type Values = Record<string, unknown>;

export const showValue = (v: unknown): string =>
  v === undefined || v === null || v === ''
    ? ''
    : Array.isArray(v)
      ? v.join(', ')
      : typeof v === 'boolean'
        ? v
          ? 'Yes'
          : 'No'
        : /^\d{4}-\d{2}-\d{2}$/.test(String(v))
          ? String(v).split('-').reverse().join('-')
          : String(v);

// a page without fields, or a server that cannot answer, simply shows none: the form itself must still work
function useDefs(pageId: string): ExtraDef[] {
  const [defs, setDefs] = useState<ExtraDef[]>([]);
  useEffect(() => {
    let alive = true;
    setDefs([]);
    if (!pageId) return;
    api<{ customFields: ExtraDef[] }>(`/forms/${pageId}/meta`)
      .then((m) => alive && setDefs(m?.customFields ?? []))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [pageId]);
  return defs;
}

function Control({ def, value, onChange }: { def: ExtraDef; value: unknown; onChange: (v: unknown) => void }) {
  const id = useId();
  const text = value === undefined || value === null ? '' : String(value);
  const label = `${def.label}${def.required ? ' *' : ''}`;
  if (def.type === 'bool') {
    return (
      <div className="field">
        <label htmlFor={id}>
          <input id={id} type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} /> {label}
        </label>
      </div>
    );
  }
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {def.type === 'select' ? (
        <select id={id} value={text} onChange={(e) => onChange(e.target.value)}>
          <option value="">—</option>
          {(def.options ?? []).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      ) : (
        <input
          id={id}
          type={def.type === 'date' ? 'date' : def.type === 'number' || def.type === 'decimal' ? 'number' : 'text'}
          step={def.type === 'number' ? 1 : def.type === 'decimal' ? 'any' : undefined}
          maxLength={def.type === 'text' ? 500 : undefined}
          value={text}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
}

/** Inputs for the Edit form of one record (nothing on Add). ownLabels = what the form itself asks, not to ask twice. */
export function useExtraFields(pageId: string, recordId: string | null | undefined, ownLabels: string[]) {
  const toast = useToast();
  const defs = useDefs(recordId ? pageId : '');
  const [values, setValues] = useState<Values>({});
  const [saved, setSaved] = useState<Values>({});

  useEffect(() => {
    let alive = true;
    setValues({});
    setSaved({});
    if (!recordId) return;
    api<Values>(`/custom-fields/${pageId}/${recordId}`)
      .then((v) => {
        if (!alive) return;
        setValues(v ?? {});
        setSaved(v ?? {});
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [pageId, recordId]);

  /** Sends only what changed. The record itself is already saved by now, so a failure is told, not thrown: pressing
   *  Save again must never make a second record. */
  const save = useCallback(
    async (id: string): Promise<void> => {
      const changed: Values = {};
      for (const d of defs) {
        const now = values[d.key] === '' ? null : (values[d.key] ?? null);
        if (now !== (saved[d.key] ?? null)) changed[d.key] = now;
      }
      if (Object.keys(changed).length === 0) return;
      try {
        await api(`/custom-fields/${pageId}/${id}`, { method: 'PUT', body: { values: changed } });
        setSaved((cur) => ({ ...cur, ...changed }));
      } catch (e) {
        toast(`The record is saved, but its extra fields are not. Open it with Edit and try again. ${e instanceof ApiError ? e.message : ''}`);
      }
    },
    [pageId, defs, values, saved, toast],
  );

  const shown = defs.filter((d) => d.type !== 'file' && d.type !== 'lookup' && (!d.key.startsWith('demo_') || values[d.key] !== undefined || !alreadyAsked(d.label, ownLabels)));
  const node =
    !recordId || shown.length === 0 ? null : (
      <div className="grid2">
        {shown.map((d) => (
          <Control key={d.key} def={d} value={values[d.key]} onChange={(v) => setValues((cur) => ({ ...cur, [d.key]: v }))} />
        ))}
      </div>
    );

  return { node, save };
}

/** The same inputs as a block to drop into any Edit pop-up: they are saved when a change to that record succeeds. */
export function EditExtras({ recordId }: { recordId: unknown }) {
  const { pageId = '' } = useParams();
  const id = typeof recordId === 'string' || typeof recordId === 'number' ? String(recordId) : '';
  const box = useRef<HTMLDivElement>(null);
  const [asked, setAsked] = useState<string[]>([]);
  const { node, save } = useExtraFields(pageId, /^[0-9a-f-]{36}$/i.test(id) ? id : null, asked);

  // what the pop-up already asks for, so the same thing is not asked twice
  useEffect(() => {
    const dialog = box.current?.closest('[role=dialog]');
    if (!dialog) return;
    const own = [...dialog.querySelectorAll('label, th')].filter((n) => !box.current?.contains(n)).map((n) => n.textContent ?? '');
    setAsked((cur) => (cur.join('|') === own.join('|') ? cur : own));
  });

  useEffect(() => {
    if (!id) return;
    const after = (e: Event): void => {
      if ((e as CustomEvent<string>).detail.includes(id)) void save(id);
    };
    window.addEventListener('record-saved', after);
    return () => window.removeEventListener('record-saved', after);
  }, [id, save]);

  return <div ref={box}>{node}</div>;
}

/** A downloaded list gets the same extra columns as the screen: they are added to the heading and to each row. */
export async function addExtraToExport(pageId: string, ids: string[], header: string[], rows: string[][]): Promise<void> {
  try {
    const meta = await api<{ customFields: ExtraDef[] }>(`/forms/${pageId}/meta`);
    const real = ids.filter((id) => /^[0-9a-f-]{36}$/i.test(id));
    if (!meta?.customFields.length || real.length === 0) return;
    const values: Record<string, Values> = {};
    for (let i = 0; i < real.length; i += 200) Object.assign(values, await api<Record<string, Values>>(`/custom-fields/${pageId}?ids=${real.slice(i, i + 200).join(',')}`));
    const have = new Set(header.map((h) => h.trim().toLowerCase()));
    const used = meta.customFields.filter((d) => !have.has(d.label.trim().toLowerCase()) && ids.some((id) => showValue(values[id]?.[d.key]) !== ''));
    header.push(...used.map((d) => d.label));
    rows.forEach((row, i) => row.push(...used.map((d) => showValue(values[ids[i] ?? '']?.[d.key]))));
  } catch {
    // the list still downloads, without the extra columns
  }
}

/** Extra columns of a register: those with a value in at least one of the listed records, and the text of one cell. */
export function useExtraColumns(pageId: string, recordIds: string[], own: readonly { key: string; label: string }[] = []) {
  const ids = recordIds.filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 200).join(',');
  const defs = useDefs(ids ? pageId : '');
  const [values, setValues] = useState<Record<string, Values>>({});
  const wanted = defs.length > 0 && ids !== '';
  const [saves, setSaves] = useState(0);

  useEffect(() => {
    const again = (): void => setSaves((n) => n + 1);
    window.addEventListener('custom-fields-saved', again);
    return () => window.removeEventListener('custom-fields-saved', again);
  }, []);

  useEffect(() => {
    if (!wanted) return;
    let alive = true;
    api<Record<string, Values>>(`/custom-fields/${pageId}?ids=${ids}`)
      .then((v) => alive && setValues(v ?? {}))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [pageId, ids, wanted, saves]);

  const used = defs.filter((d) => recordIds.some((id) => showValue(values[id]?.[d.key]) !== ''));
  // a field named like a column the list already has fills that column's blanks instead of adding a second one
  const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();
  const columns = used.filter((d) => !own.some((c) => same(c.label, d.label)));
  const fill = <T extends object>(row: T, recordId: string): T => {
    let out = row;
    for (const d of used) {
      const value = values[recordId]?.[d.key];
      if (value === undefined || value === null || value === '') continue;
      for (const c of own) {
        const now = (out as Record<string, unknown>)[c.key];
        if (same(c.label, d.label) && (now === undefined || now === null || now === '' || now === '—')) out = { ...out, [c.key]: value };
      }
    }
    return out;
  };
  return { columns, fill, cell: (recordId: string, key: string): string => showValue(values[recordId]?.[key]) || '—' };
}
