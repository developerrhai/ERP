// The extra columns of a table that draws its own rows: <ExtraHead /> in the heading row and <ExtraCells id={row.id} />
// in each row. The rows say which records are listed; their values are read in one request. A column shows only when a
// listed record has a value in it.
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { showValue, type ExtraDef } from './ExtraFields';

type Values = Record<string, unknown>;
interface Store {
  defs: ExtraDef[];
  values: Record<string, Values>;
  listed: Map<string, number>;
  asked: Set<string>;
  defsAsked: boolean;
  subs: Set<() => void>;
  timer: ReturnType<typeof setTimeout> | null;
}

const stores = new Map<string, Store>();
const emit = (s: Store): void => s.subs.forEach((f) => f());

function storeOf(pageId: string): Store {
  let s = stores.get(pageId);
  if (s) return s;
  const made: Store = { defs: [], values: {}, listed: new Map(), asked: new Set(), defsAsked: false, subs: new Set(), timer: null };
  stores.set(pageId, made);
  return made;
}

/** Nothing is asked of the server until a real record is listed. */
function read(pageId: string, s: Store): void {
  if (s.listed.size === 0) return;
  if (!s.defsAsked) {
    s.defsAsked = true;
    api<{ customFields: ExtraDef[] }>(`/forms/${pageId}/meta`)
      .then((m) => {
        s.defs = m?.customFields ?? [];
        emit(s);
        read(pageId, s);
      })
      .catch(() => undefined);
    return;
  }
  if (s.timer) return;
  s.timer = setTimeout(() => {
    s.timer = null;
    const ids = [...s.listed.keys()].filter((id) => !s.asked.has(id)).slice(0, 200);
    if (s.defs.length === 0 || ids.length === 0) return;
    ids.forEach((id) => s.asked.add(id));
    api<Record<string, Values>>(`/custom-fields/${pageId}?ids=${ids.join(',')}`)
      .then((v) => {
        for (const id of ids) s.values[id] = v?.[id] ?? {};
        emit(s);
        read(pageId, s);
      })
      .catch(() => undefined);
  }, 0);
}

if (typeof window !== 'undefined') {
  window.addEventListener('custom-fields-saved', () => {
    for (const [pageId, s] of stores) {
      s.asked.clear();
      read(pageId, s);
    }
  });
}

function useColumns(): { pageId: string; store: Store | null; columns: ExtraDef[] } {
  const { pageId = '' } = useParams();
  const [, redraw] = useState(0);
  const store = stores.get(pageId) ?? null;
  useEffect(() => {
    if (!pageId) return;
    const s = storeOf(pageId);
    const again = (): void => redraw((n) => n + 1);
    s.subs.add(again);
    again();
    return () => {
      s.subs.delete(again);
      // the last table of the page is gone: read afresh next time
      if (s.subs.size === 0 && stores.get(pageId) === s) stores.delete(pageId);
    };
  }, [pageId]);
  const columns = store ? store.defs.filter((d) => [...store.listed.keys()].some((id) => showValue(store.values[id]?.[d.key]) !== '')) : [];
  return { pageId, store, columns };
}

export function ExtraHead() {
  const { columns } = useColumns();
  return (
    <>
      {columns.map((c) => (
        <th key={c.key} scope="col">
          {c.label}
        </th>
      ))}
    </>
  );
}

export function ExtraCells({ id }: { id: unknown }) {
  const { pageId, store, columns } = useColumns();
  const key = typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id) ? id : '';
  useEffect(() => {
    if (!pageId || !key) return;
    const s = storeOf(pageId);
    s.listed.set(key, (s.listed.get(key) ?? 0) + 1);
    read(pageId, s);
    return () => {
      const n = (s.listed.get(key) ?? 1) - 1;
      if (n > 0) s.listed.set(key, n);
      else s.listed.delete(key);
    };
  }, [pageId, key]);
  return (
    <>
      {columns.map((c) => (
        <td key={c.key}>{showValue(store?.values[key]?.[c.key]) || '—'}</td>
      ))}
    </>
  );
}
