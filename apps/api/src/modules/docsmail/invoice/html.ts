// The on-screen view of the tax invoice: one self-contained page (pictures inside it), sized for A4 printing and
// readable on a phone. Every value is escaped.
import type { InvoiceDoc, InvoiceImage, InvoiceParty } from './model';

const esc = (v: string): string => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const src = (img: InvoiceImage): string => `data:image/${img.type === 'jpg' ? 'jpeg' : 'png'};base64,${img.data.toString('base64')}`;
const lines = (list: string[]): string => list.map((l) => `<div>${esc(l)}</div>`).join('');
const when = (cond: unknown, html: string): string => (cond ? html : '');

const CSS = `
*{box-sizing:border-box;margin:0;padding:0}
body{background:#eef1f4;font-family:'Noto Sans','DejaVu Sans','Segoe UI',Arial,sans-serif;font-size:13px;line-height:1.45;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.inv{--ink:#1b3448;--band:#1b3448;--rule:#dfe4e9;--zebra:#f5f7f9;--head-ink:#fff;color:var(--ink)}
.inv.export{--ink:#111;--band:#efefef;--rule:#bbb;--zebra:#fff;--head-ink:#111}
.page{position:relative;width:210mm;max-width:100%;min-height:297mm;margin:16px auto;background:#fff;padding:11mm 12mm;box-shadow:0 2px 18px rgba(0,0,0,.12);display:flex;flex-direction:column}
.row{display:flex;justify-content:space-between;gap:24px}
.title{font-size:36px;font-weight:700;letter-spacing:.3px;line-height:1.15}
.export .title{font-size:30px}
.meta{display:grid;grid-template-columns:auto auto;gap:4px 28px;align-items:baseline}
.export .meta{grid-auto-flow:column;grid-template-rows:auto auto;grid-template-columns:none;gap:2px 56px}
.label{font-size:11px;color:#5b6b7a;text-transform:uppercase}
.big{font-size:17px;font-weight:700}
.rule{border:0;border-top:1px solid var(--rule);margin:12px 0}
.company{font-size:22px;font-weight:700;line-height:1.3}
.export .company{font-size:27px}
.strong{font-weight:700}
.small{font-size:11.5px}
.qr{width:150px;height:150px;image-rendering:pixelated;flex:none}
.logo{max-height:52px;max-width:180px;margin-bottom:6px}
.mono{word-break:break-all}
.statement{font-weight:700;font-size:12.5px;margin:6px 0 2px}
.box{border:1px solid var(--rule);padding:12px 16px;margin-top:12px}
.two{display:grid;grid-template-columns:1fr 1fr;gap:26px}
.export .party{border:1px solid var(--rule);padding:12px 16px}
.export .two{margin-top:14px}
.h{font-weight:700;font-size:13.5px;margin-bottom:8px}
.refs{display:grid;grid-template-columns:1fr 1fr;gap:3px 26px}
table{width:100%;border-collapse:collapse;margin-top:12px;font-size:12px}
thead{display:table-header-group}
th{background:var(--band);color:var(--head-ink);text-align:left;padding:10px 9px;font-weight:700}
td{padding:7px 9px;vertical-align:top;border-bottom:1px solid var(--rule)}
tbody tr:nth-child(even) td{background:var(--zebra)}
tr{page-break-inside:avoid}
.export th,.export td{border:1px solid var(--rule)}
.num{text-align:right;white-space:nowrap}
.nowrap{white-space:nowrap}
.itemsub{font-size:11px}
.after{display:grid;grid-template-columns:1fr 340px;gap:24px;margin-top:12px;page-break-inside:avoid}
.totals{align-self:start}
.totals div{display:flex;justify-content:space-between;padding:3px 9px}
.totals .grand{background:var(--ink);color:#fff;font-weight:700;font-size:15px;padding:11px 12px;margin-top:6px;align-items:center}
.totals .grand b{font-size:20px}
.export .totals{border:1px solid var(--rule);padding:6px 6px 10px}
.export .totals .grand{background:none;color:#111;margin-top:4px}
.export .totals .grand b{font-size:17px}
.sign{display:grid;grid-template-columns:1fr auto;gap:24px;page-break-inside:avoid}
.signbox{text-align:center;min-width:240px}
.signbox img{max-height:86px;max-width:200px;margin:8px auto 4px;display:block}
.signspace{height:72px}
.foot{margin-top:auto;padding-top:14px;display:flex;justify-content:space-between;align-items:flex-end;font-size:10.5px;color:#5b6b7a}
.stamp{position:absolute;top:42%;left:50%;transform:translate(-50%,-50%) rotate(-24deg);font-size:46px;font-weight:800;color:rgba(190,30,30,.16);white-space:nowrap;pointer-events:none;border:4px solid rgba(190,30,30,.16);padding:6px 22px}
.annex td:first-child{width:200px;font-weight:700}
@media (max-width:720px){.page{margin:0;padding:16px;min-height:0;box-shadow:none}.row,.two,.refs,.after,.sign{display:block}.after>*,.two>*,.sign>*{margin-top:10px}.title{font-size:26px}.scroll{overflow-x:auto}.qr{width:120px;height:120px;margin-top:8px}}
@media print{@page{size:A4;margin:0}body{background:#fff}.page{margin:0;box-shadow:none;width:210mm;min-height:297mm;page-break-after:always}.page:last-child{page-break-after:auto}}
`;

function party(title: string, p: InvoiceParty, exp: boolean): string {
  return `<div class="party"><div class="h">${title}</div>
    <div class="strong">${esc(p.name)}</div>${lines(p.address)}
    ${when(p.gstin, `<div class="strong">GSTIN: ${esc(p.gstin)}</div>`)}
    <div>${[when(p.state, `${exp ? '' : 'State: '}${esc(p.state)}`), when(p.stateCode, `${exp ? 'State code' : 'Code'}: ${esc(p.stateCode)}`), when(p.vendorCode, `Vendor code: ${esc(p.vendorCode)}`)].filter(Boolean).join(' | ')}</div></div>`;
}

function qrImage(d: InvoiceDoc): string {
  return d.einvoice?.qr ? `<img class="qr" alt="e-invoice QR code" src="${src(d.einvoice.qr)}">` : '';
}

function einvoiceText(d: InvoiceDoc): string {
  const e = d.einvoice;
  if (!e) return '';
  return `<div class="mono small">IRN: ${esc(e.irn)}</div>
    <div class="small">${[when(e.ackNo, `Ack. No.: ${esc(e.ackNo)}`), when(e.ackDate, `Ack. Date: ${esc(e.ackDate)}`)].filter(Boolean).join(' &nbsp;|&nbsp; ')}</div>`;
}

function itemsTable(d: InvoiceDoc): string {
  const standard = d.layout === 'STANDARD';
  const disc = d.hasDiscount;
  return `<div class="scroll"><table><thead><tr>
    <th>No.</th><th>${standard ? 'Item code / Description' : 'Description / Specifications'}</th><th>HSN/SAC</th>
    ${standard ? '<th class="num">Qty.</th><th>Unit</th>' : '<th>Quantity</th>'}
    <th class="num">Rate (INR)</th>${disc ? '<th class="num">Disc %</th>' : ''}<th class="num">Amount (INR)</th></tr></thead><tbody>
    ${d.lines
      .map(
        (l) => `<tr><td>${esc(l.no)}</td><td><div class="strong">${esc(l.title)}</div>${l.details
          .map((x) => `<div class="itemsub${x.endsWith(':') ? ' strong' : ''}">${esc(x)}</div>`)
          .join('')}</td><td>${esc(l.hsn)}</td>${standard ? `<td class="num">${esc(l.qty)}</td><td>${esc(l.unit)}</td>` : `<td class="nowrap">${esc(`${l.qty} ${l.unit}`)}</td>`}
        <td class="num">${esc(l.rate)}</td>${disc ? `<td class="num">${esc(l.discount || '—')}</td>` : ''}<td class="num">${esc(l.amount)}</td></tr>`,
      )
      .join('')}
  </tbody></table></div>`;
}

function totalsAndWords(d: InvoiceDoc): string {
  return `<div class="after"><div>
      <div class="strong">Total quantity: ${esc(d.totalQuantity)}</div>
      <div class="h" style="margin:16px 0 2px">Amount in words</div><div>${esc(d.amountInWords)}</div>
      ${when(d.layout === 'STANDARD' && d.totalTax, `<div class="strong" style="margin-top:16px">Total tax: ${esc(d.totalTax)}</div><div class="small">Tax in words: ${esc(d.taxInWords)}</div>`)}
    </div><div class="totals">
      ${d.totals.map((t) => `<div><span>${esc(t.label)}</span><span>${esc(t.value)}</span></div>`).join('')}
      <div class="grand"><span>TOTAL (INR)</span><b>${esc(d.grandTotal)}</b></div>
    </div></div>
    ${when(d.layout === 'EXPORT' || !d.totalTax, `<hr class="rule"><div class="strong">Tax amount in words: ${esc(d.taxInWords)}</div>`)}`;
}

function signature(d: InvoiceDoc): string {
  return `<hr class="rule"><div class="sign"><div>
      ${when(d.declaration, `<div class="strong small">Declaration</div><div class="small">${esc(d.declaration)}</div>`)}
      ${when(d.reverseCharge, `<div class="small" style="margin-top:6px">Tax payable on reverse charge: ${esc(d.reverseCharge)}</div>`)}
      ${when(d.notes, `<div class="small" style="margin-top:6px">Notes: ${esc(d.notes)}</div>`)}
    </div><div class="signbox"><div class="strong small">For ${esc(d.seller.name)}</div>
      ${d.signature ? `<img alt="Signature and stamp" src="${src(d.signature)}">` : '<div class="signspace"></div>'}
      ${when(d.signatory, `<div class="small">${esc(d.signatory)}</div>`)}<div class="small">Authorised Signatory</div></div></div>`;
}

const foot = (d: InvoiceDoc, page: string): string =>
  `<div class="foot"><div><div>${esc(d.generated)}</div><div>${esc(d.printedOn)}</div></div><div>E. &amp; O.E.${page ? ` | ${page}` : ''}</div></div>`;

function standardBody(d: InvoiceDoc): string {
  const s = d.seller;
  return `<div class="row"><div><div class="title">${esc(d.title)}</div>${when(d.copy, `<div class="small">${esc(d.copy)}</div>`)}</div>
      <div class="meta"><span class="label">${esc(d.numberLabel)}</span><span class="big">${esc(d.number)}</span><span class="label">${esc(d.dateLabel)}</span><span class="big">${esc(d.date)}</span></div></div>
    <hr class="rule">
    <div class="row"><div>
      ${d.logo ? `<img class="logo" alt="Company logo" src="${src(d.logo)}">` : ''}
      <div class="company">${esc(s.name)}</div><div style="margin:6px 0">${lines(s.address)}</div>
      <div class="strong" style="font-size:14.5px">${[when(s.gstin, `GSTIN: ${esc(s.gstin)}`), when(s.pan, `PAN: ${esc(s.pan)}`)].filter(Boolean).join(' &nbsp;|&nbsp; ')}</div>
      <div style="margin:4px 0 8px">State: ${esc(s.state)} &nbsp;|&nbsp; State code: ${esc(s.stateCode)}</div>
      ${d.einvoice ? `<div class="strong small">E-INVOICE DETAILS</div>${einvoiceText(d)}` : ''}
    </div>${qrImage(d)}</div>
    ${when(d.exportStatement, `<div class="statement">${esc(d.exportStatement)}</div>`)}
    <hr class="rule">
    <div class="two">${party('BILL TO', d.buyer, false)}${party('SHIP TO', d.shipTo, false)}</div>
    <hr class="rule">
    <div class="refs">${d.references.map((r, i) => `<div class="${i === 0 ? 'strong' : ''}">${esc(r.label)}: ${esc(r.value)}</div>`).join('')}</div>`;
}

function exportBody(d: InvoiceDoc): string {
  const s = d.seller;
  return `${d.logo ? `<img class="logo" alt="Company logo" src="${src(d.logo)}">` : ''}
    <div class="company">${esc(s.name)}</div>
    <div class="small" style="margin-top:6px">${esc(s.address.join(', '))}</div>
    <div class="small">${[when(s.gstin, `GSTIN: ${esc(s.gstin)}`), when(s.pan, `PAN: ${esc(s.pan)}`), `${esc(s.state)}, Code: ${esc(s.stateCode)}`].filter(Boolean).join(' | ')}</div>
    <div class="small">${[when(s.email, `Email: ${esc(s.email)}`), when(d.lut, `LUT / Bond No.: ${esc(d.lut?.number ?? '')}`)].filter(Boolean).join(' | ')}</div>
    <hr class="rule">
    <div class="row"><div><div class="title">${esc(d.title)}</div>${when(d.copy, `<div class="small">${esc(d.copy)}</div>`)}</div>
      <div class="meta"><span class="label">${esc(d.numberLabel)}</span><span class="big">${esc(d.number)}</span><span class="label">Date</span><span class="big">${esc(d.date)}</span></div></div>
    ${when(d.exportStatement, `<div class="statement">${esc(d.exportStatement)}</div>`)}
    <div class="box"><div class="row"><div>
      <div class="h">${d.einvoice ? 'E-INVOICE &amp; ORDER REFERENCES' : d.kind === 'QUOTATION' ? 'QUOTATION REFERENCES' : 'ORDER REFERENCES'}</div>${einvoiceText(d)}
      <div class="refs small" style="margin-top:6px">${d.references.map((r) => `<div>${esc(r.label)}: ${esc(r.value)}</div>`).join('')}</div>
    </div>${qrImage(d)}</div></div>
    <div class="two">${party('BILL TO', d.buyer, true)}${party('SHIP TO', d.shipTo, true)}</div>
    ${d.lut ? `<div class="box"><div class="refs small">
      <div class="strong" style="font-size:13px">LUT / Bond No.: ${esc(d.lut.number)}</div><div>${when(d.lut.period, `Period: ${esc(d.lut.period)}`)}</div>
      <div>Reference: ${esc(d.lut.reference)}</div><div>${when(d.lut.forgone, `${esc(d.lut.forgoneLabel)}: ${esc(d.lut.forgone)}`)}</div></div></div>` : ''}`;
}

export function invoiceHtml(d: InvoiceDoc): string {
  const pages = d.eway ? 2 : 1;
  const stamp = d.stamp ? `<div class="stamp">${esc(d.stamp)}</div>` : '';
  const annex = d.eway
    ? `<section class="page">${stamp}<div class="company">e-Way Bill details</div><div class="small">As recorded in the ERP for invoice ${esc(d.number)}. The e-way bill itself is issued by the government portal.</div>
        <table class="annex"><tbody>${d.eway.map((r) => `<tr><td>${esc(r.label)}</td><td>${esc(r.value)}</td></tr>`).join('')}</tbody></table>${foot(d, `Page 2 of ${pages}`)}</section>`
    : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${d.kind === 'QUOTATION' ? 'Quotation' : 'Tax Invoice'} ${esc(d.number)}</title><style>${CSS}</style></head><body><main class="inv${d.layout === 'EXPORT' ? ' export' : ''}">
<section class="page">${stamp}${d.layout === 'EXPORT' ? exportBody(d) : standardBody(d)}${itemsTable(d)}${totalsAndWords(d)}${signature(d)}${foot(d, pages > 1 ? `Page 1 of ${pages}` : '')}</section>
${annex}</main></body></html>`;
}
