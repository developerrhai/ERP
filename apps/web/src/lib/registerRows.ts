// QA 16-12: "Industry PDF" of a register lists every record, not only the page on screen. The registers all page with
// Previous / Next buttons, so the rows are read page by page and the person is returned to the first page.
import { download } from './api';

const MAX_PAGES = 500;
const MAX_ROWS = 10_000;

const text = (c: Element | undefined): string => (c?.textContent ?? '').replace(/\s+/g, ' ').trim();

/** The register on screen: the visible table with a heading row and the most rows. */
function registerTable(): HTMLTableElement | null {
  const tables = [...document.querySelectorAll<HTMLTableElement>('.main table')].filter((t) => t.querySelector('thead'));
  const visible = tables.filter((t) => t.getClientRects().length > 0);
  const size = (t: HTMLTableElement): number => t.querySelectorAll('tbody tr').length;
  return (visible.length ? visible : tables).sort((a, b) => size(b) - size(a))[0] ?? null;
}

/** The first pager button of that name after the table (a page may have a second pager for a panel further down). */
function pagerButton(name: RegExp): HTMLButtonElement | null {
  const table = registerTable();
  if (!table) return null;
  const found = [...document.querySelectorAll<HTMLButtonElement>('.main button')].find(
    (b) => !b.closest('.actionbar') && name.test(text(b)) && (table.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
  );
  return found && !found.disabled ? found : null;
}

const NEXT = /^(next( page)?\s*[›»>→]?|[›»])$/i;
const PREV = /^([‹«<←]?\s*prev(ious)?( page)?|[‹«])$/i;

const body = (): string => text(registerTable()?.querySelector('tbody') ?? undefined);

/** Press a pager button and wait for the next page to be drawn. false = nothing new came. */
async function turn(button: HTMLButtonElement): Promise<boolean> {
  const before = body();
  button.click();
  for (let waited = 0; waited < 8000; waited += 100) {
    await new Promise((r) => setTimeout(r, 100));
    const now = body();
    if (now !== before && now !== '' && !/^loading/i.test(now)) return true;
  }
  return false;
}

async function toFirstPage(): Promise<void> {
  for (let i = 0; i < MAX_PAGES; i++) {
    const prev = pagerButton(PREV);
    if (!prev || !(await turn(prev))) return;
  }
}

/** Every record of the register on screen (with its current search and filters), without tick-box and button columns. */
export async function collectRegister(): Promise<{ columns: string[]; rows: string[][] } | null> {
  if (!registerTable()) return null;
  await toFirstPage();
  const head = [...(registerTable()?.querySelectorAll('thead tr:last-child > *') ?? [])];
  const keep = head
    .map((c, i) => [text(c), i] as const)
    .filter(([label]) => label !== '' && !/^(actions?|docs)$/i.test(label))
    .slice(0, 40);
  const rows: string[][] = [];
  for (let i = 0; i < MAX_PAGES && rows.length < MAX_ROWS; i++) {
    for (const r of registerTable()?.querySelectorAll('tbody tr') ?? []) {
      // a single wide cell is the "no records" line
      if (r.children.length >= head.length) rows.push(keep.map(([, at]) => text(r.children[at]).slice(0, 2000)));
    }
    const next = pagerButton(NEXT);
    if (!next || !(await turn(next))) break;
  }
  await toFirstPage();
  return keep.length ? { columns: keep.map(([label]) => label), rows: rows.slice(0, MAX_ROWS) } : null;
}

/** The register on this page as one PDF on the company letterhead. null = the page has no list. */
export async function registerPdfFile(pageId: string): Promise<Awaited<ReturnType<typeof download>> | null> {
  const title = text(document.querySelector('.main h1, .main h2') ?? undefined) || 'Records';
  const all = await collectRegister();
  return all ? download('/print/register-pdf', { method: 'POST', body: { pageId, title: title.slice(0, 120), ...all } }) : null;
}
