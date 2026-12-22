// Prints (or saves as PDF from the browser's print dialog) a formatted sheet. The sheet is written into a hidden frame, so
// no pop-up is opened and the ERP page behind it is left alone.
export function printSheet(title: string, bodyHtml: string): void {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  if (!doc || !frame.contentWindow) {
    frame.remove();
    return;
  }
  doc.open();
  doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>
    @page { size: A4 landscape; margin: 10mm; }
    body { font: 11px Arial, sans-serif; color: #111; }
    h1 { font-size: 15px; margin: 0 0 4px; } p { margin: 0 0 8px; color: #444; }
    table { border-collapse: collapse; width: 100%; }
    th, td { border: 1px solid #333; padding: 4px 5px; text-align: left; vertical-align: top; }
    th { background: #e8edf3; }
  </style></head><body>${bodyHtml}</body></html>`);
  doc.close();
  const cleanup = (): void => {
    setTimeout(() => frame.remove(), 500);
  };
  frame.contentWindow.addEventListener('afterprint', cleanup);
  setTimeout(() => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(cleanup, 60_000);
  }, 100);
}

export function escapeHtml(v: unknown): string {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}

/** 2026-12-21 -> 21.12.2026 (the format of the client's Excel sheets) */
export function dotDate(v: unknown): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v ?? ''));
  return m ? `${m[3]}.${m[2]}.${m[1]}` : String(v ?? '');
}
