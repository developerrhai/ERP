// QA 16-12: a GST % box must never hold a negative figure. One guard for every screen, so forms added later are
// covered too: no minus sign (typed or pasted), and no arrow / mouse-wheel stepping below zero.
const GST = /(gst(?!in)|tax\s*(%|rate|pct))/i;

function isGstBox(target: EventTarget | null): target is HTMLInputElement {
  if (!(target instanceof HTMLInputElement) || (target.type !== 'number' && target.inputMode !== 'decimal')) return false;
  const cell = target.closest('td');
  const head = cell ? cell.closest('table')?.querySelectorAll('thead tr:last-child > *')[cell.cellIndex] : null;
  const names = [
    target.getAttribute('aria-label'),
    target.name,
    target.id,
    ...[...(target.labels ?? [])].map((l) => l.textContent),
    head?.textContent,
  ];
  return names.some((n) => !!n && GST.test(n));
}

export function installGstGuard(doc: Document = document): void {
  doc.addEventListener(
    'keydown',
    (e) => {
      if (['-', 'Subtract', 'ArrowDown', 'ArrowUp'].includes(e.key) && isGstBox(e.target)) e.preventDefault();
    },
    true,
  );
  doc.addEventListener(
    'beforeinput',
    (e) => {
      const typed = e.data ?? e.dataTransfer?.getData('text') ?? '';
      if (typed.includes('-') && isGstBox(e.target)) e.preventDefault();
    },
    true,
  );
  doc.addEventListener(
    'paste',
    (e) => {
      if ((e.clipboardData?.getData('text') ?? '').includes('-') && isGstBox(e.target)) e.preventDefault();
    },
    true,
  );
  // scrolling the page over a focused box would step the figure: leave the box instead
  doc.addEventListener(
    'wheel',
    (e) => {
      if (isGstBox(e.target) && doc.activeElement === e.target) e.target.blur();
    },
    { capture: true, passive: true },
  );
}
