// The fields the demo ERP has on a page's Add form that our form does not ask for yet. They are the page's custom fields
// (seeded from the demo registry, editable under Administration > Custom Fields), shown in every Add pop-up of that page
// and saved against the record as soon as it is created.
import { useEffect, useRef, useState, type RefObject } from 'react';
import { api, onRecordCreated } from '../lib/api';
import { toUiMessage } from '../lib/errors';
import { useToast } from './Toast';

interface Def {
  key: string;
  label: string;
  type: string;
  options?: string[] | null;
  required?: boolean;
}

/** pop-ups that enter a new record; several are worded after the event ("Receive against PO", "Report a breakdown") */
const ADD_TITLE = /^\s*(＋\s*)?(add|new|create|onboard|record|raise|report a|log|receive|set up|hand over|register|book)\b/i;

const SAME: Record<string, string> = {
  product: 'item', material: 'item', component: 'item', supplier: 'vendor', client: 'customer', quantity: 'qty',
  min: 'time', gstin: 'gst', notes: 'remarks', phone: 'mobile', hourly: 'hour', hours: 'hour', hrs: 'hour', source: 'from', destination: 'to', license: 'licence',
};
const NOISE = new Set(['the', 'of', 'a', 'or', 'semi', 'finished', 'per']);
const SUFFIX = new Set(['id', 'code', 'no', 'number', 'name']);
/** words that make the demo label longer without making it another field ("Required Qty / Base" is "Qty per base") */
const FILLER = new Set(['required', 'actual', 'primary', 'time']);

function words(label: string): string[] {
  const all = label
    .toLowerCase()
    .replace(/\([^)]*\)|\*/g, ' ')
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !NOISE.has(w))
    .map((w) => SAME[w] ?? w);
  const core = all.filter((w) => !SUFFIX.has(w));
  return core.length ? core : all;
}

/** True when the form already asks for this demo field under its own wording. */
export function alreadyAsked(demoLabel: string, formLabels: string[], title = ''): boolean {
  const want = words(demoLabel);
  // "Work Center Name" on "New work center" is the form's plain "Name" (or "Code")
  const noun = words(title.replace(ADD_TITLE, ''));
  const own = /\b(name|code|no|number)\s*$/i.test(demoLabel) && want.length > 0 && want.every((w) => noun.includes(w));
  if (own && formLabels.some((l) => /^\s*(name|code|number)\b/i.test(l))) return true;
  return formLabels.some((label) => {
    const has = words(label);
    if (has.length === 0) return false;
    if (want.every((w) => has.includes(w))) return true;
    return has.every((w) => want.includes(w)) && want.every((w) => has.includes(w) || FILLER.has(w));
  });
}

/** A label's own words: without the choices, buttons and hints of the control it wraps. */
function ownText(label: HTMLElement): string {
  const copy = label.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('select, input, textarea, button, small, [role="listbox"], [role="alert"]').forEach((n) => n.remove());
  const first = [...copy.childNodes].find((n) => n.textContent?.trim());
  return first?.textContent?.trim() ?? '';
}

function pageIdNow(): string {
  return /\/m\/([a-z0-9-]+)/.exec(window.location.pathname)?.[1] ?? '';
}

export function DemoFields({ title, dialog }: { title: string; dialog: RefObject<HTMLDivElement> }) {
  const toast = useToast();
  const [pageId] = useState(pageIdNow);
  const on = Boolean(pageId) && ADD_TITLE.test(title);
  const [defs, setDefs] = useState<Def[]>([]);
  const [asked, setAsked] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const live = useRef(values);
  live.current = values;
  const bools = useRef(new Set<string>());
  bools.current = new Set(defs.filter((d) => d.type === 'bool').map((d) => d.key));

  useEffect(() => {
    if (!on) return undefined;
    let alive = true;
    api<{ customFields: Def[] }>(`/forms/${pageId}/meta`)
      .then((m) => alive && setDefs(m?.customFields ?? []))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [on, pageId]);

  // what the form itself asks for; re-read when the form redraws (a type picked can add fields)
  useEffect(() => {
    const el = dialog.current;
    if (!on || !el) return undefined;
    const read = (): void => {
      const own = [...el.querySelectorAll<HTMLElement>('label, th, input[aria-label], select[aria-label]')]
        .filter((n) => !n.closest('[data-demo-fields]'))
        .map((n) => (n.matches('label, th') ? ownText(n) : (n.getAttribute('aria-label') ?? '')))
        .filter(Boolean);
      // a pop-up with nothing to type in is a view, whatever its title says
      const typed = [...el.querySelectorAll('input, select, textarea')].some((n) => !n.closest('[data-demo-fields]'));
      setAsked(typed ? JSON.stringify(own) : '');
    };
    read();
    const watch = new MutationObserver(read);
    watch.observe(el, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, [on, dialog]);

  const labels = asked ? (JSON.parse(asked) as string[]) : [];
  const shown = defs.filter((d) => d.key.startsWith('demo_') && !alreadyAsked(d.label, labels, title));

  useEffect(() => {
    if (!on) return undefined;
    return onRecordCreated((recordId) => {
      const filled = Object.fromEntries(Object.entries(live.current).filter(([, v]) => v.trim() !== ''));
      if (Object.keys(filled).length === 0) return;
      api(`/custom-fields/${pageId}/${recordId}`, { method: 'PUT', body: { values: Object.fromEntries(Object.entries(filled).map(([k, v]) => [k, bools.current.has(k) ? v === 'true' : v])) } }).catch((e: unknown) =>
        toast(`The record was saved, but its additional details were not: ${toUiMessage(e)}`),
      );
    });
  }, [on, pageId, toast]);

  if (!on || !labels.length || shown.length === 0) return null;
  return (
    <fieldset data-demo-fields className="demo-fields">
      <legend>Additional details</legend>
      <div className="form-grid">
        {shown.map((d) => {
          const id = `xf-${d.key}`;
          const value = values[d.key] ?? '';
          const set = (v: string): void => setValues((o) => ({ ...o, [d.key]: v }));
          return (
            <div className="field" key={d.key}>
              <label htmlFor={id}>
                {d.label}
                {d.required ? ' *' : ''}
              </label>
              {d.type === 'select' || d.type === 'bool' ? (
                <select id={id} value={value} onChange={(e) => set(e.target.value)}>
                  <option value="">— choose —</option>
                  {(d.type === 'bool' ? ['true', 'false'] : (d.options ?? [])).map((o) => (
                    <option key={o} value={o}>
                      {d.type === 'bool' ? (o === 'true' ? 'Yes' : 'No') : o}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id={id}
                  type={d.type === 'date' ? 'date' : d.type === 'number' || d.type === 'decimal' ? 'number' : 'text'}
                  step="any"
                  min={d.type === 'number' || d.type === 'decimal' ? 0 : undefined}
                  maxLength={200}
                  value={value}
                  onChange={(e) => set(e.target.value)}
                />
              )}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
