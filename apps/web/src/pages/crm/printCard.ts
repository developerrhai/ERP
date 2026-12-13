// Prints the CONWIP card in the layout of the company's paper form (format SAI/CONWIP/01).
import type { CardData, ConwipCard } from './crmApi';

const esc = (v: string | null | undefined): string =>
  (v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
/** 2026-12-13 or 2026-12-13T09:30 as the registers show it */
const when = (v: string | undefined): string => (v ?? '').replace(/^(\d{4})-(\d{2})-(\d{2})T?/, '$3-$2-$1 ').trim();

export function cardHtml(p: ConwipCard['project'], d: CardData): string {
  const t = (k: string): string => esc(d[k]);
  const pair = (a: string, av: string, b: string, bv: string): string => `<tr><th>${a}</th><td>${av}</td><th>${b}</th><td>${bv}</td></tr>`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>CONWIP ${esc(p.code)}</title><style>
    @page { size: A4; margin: 10mm }
    body { font: 12px Arial, sans-serif; color: #000; margin: 0 }
    table { width: 100%; border-collapse: collapse; table-layout: fixed }
    th, td { border: 1px solid #000; padding: 7px 8px; text-align: left; vertical-align: top; white-space: pre-wrap; overflow-wrap: anywhere }
    th { font-weight: normal; width: 21% } td { width: 29% }
    .title { text-align: center; font-size: 22px; font-weight: bold; vertical-align: middle }
    .tall { height: 60px }
  </style></head><body>
  <table>
    <tr><td rowspan="3"><strong>Sawant Group</strong></td><td class="title" rowspan="3" colspan="2">CONWIP CARD</td><td>Format No : SAI/CONWIP/01</td></tr>
    <tr><td>Rev : 00</td></tr>
    <tr><td>Date : ${esc(when(d.date))}</td></tr>
  </table>
  <table>
    ${pair('Project ID', esc(p.code), 'Project Name', t('projectName'))}
    ${pair('Customer Details', esc(p.customer), 'Drawing Number &amp; Rev', t('drawingNo'))}
    ${pair('Customer PO / SO', esc([p.customerPoNo, p.orderNo].filter(Boolean).join(' / ')), 'Part Description', t('partDescription'))}
  </table>
  <table>
    <tr><th>Scheduled Delivery Date</th><td>${esc(when(d.scheduledDelivery))}</td><td colspan="2" rowspan="2" class="tall">Pre Fabrication - ${t('preFab')}</td></tr>
    <tr><th>Required Lead Time</th><td>${t('leadTime')}</td></tr>
    <tr><th>Start Date &amp; Time</th><td>${esc(when(d.startAt))}</td><td colspan="2" rowspan="2" class="tall">Fabrication - ${t('fab')}</td></tr>
    <tr><th>End Date &amp; Time</th><td>${esc(when(d.endAt))}</td></tr>
    <tr><th>Team Leader</th><td>${t('teamLeader')}</td><td colspan="2" rowspan="3" class="tall">Post Fabrication - ${t('postFab')}</td></tr>
    <tr><th>Projected Team Member</th><td>${t('teamMembers')}</td></tr>
    <tr><th>Total Required Time Man-days</th><td>${t('manDays')}</td></tr>
    <tr><th class="tall">Quality Inspector Remark</th><td colspan="3">${t('qcRemark')}</td></tr>
  </table>
  </body></html>`;
}

export function printCard(project: ConwipCard['project'], data: CardData): void {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  frame.onload = () => frame.contentWindow?.print();
  frame.srcdoc = cardHtml(project, data);
  document.body.appendChild(frame);
  // the print window needs the frame while it is open
  setTimeout(() => frame.remove(), 600_000);
}
