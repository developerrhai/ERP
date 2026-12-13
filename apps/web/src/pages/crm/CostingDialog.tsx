// BOM and costing of a quotation (CRM / Sales SRS 2.3): the drawings of the RFQ, the BOM grid (typed, or pasted from
// Excel) and the costing sheet below it. The server works the figures out with the formulas
// of the client's workbooks, so what is shown is what is stored.
import { useEffect, useState } from 'react';
import { ErrorMessage } from '../../components/ErrorMessage';
import { Modal } from '../../components/Modal';
import { useToast } from '../../components/Toast';
import { inr } from '../../lib/approvalsApi';
import { toUiError } from '../../lib/errors';
import { BOM_COLUMNS, COST_COLUMNS, RATE_FIELDS, rowsFromText } from './bom';
import { crmApi, type BomRow, type Costing, type CostingSheet, type PartCost, type Rates } from './crmApi';
import { DocsBoard } from './DocsBoard';
import { RFQ_DOC_KINDS } from './RfqForm';

export function CostingButton({ quotationId, canEdit, onApplied }: { quotationId: string; canEdit: boolean; onApplied: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn primary" onClick={() => setOpen(true)}>
        BOM &amp; Costing
      </button>
      {open ? <CostingDialog quotationId={quotationId} canEdit={canEdit} onClose={() => setOpen(false)} onApplied={onApplied} /> : null}
    </>
  );
}

const PART_RESULTS: [key: keyof PartCost, label: string][] = [
  ['netWt', 'Net wt (kg)'], ['grossWt', 'Gross wt (kg)'], ['rmCost', 'RM cost'], ['scrap', 'Scrap deduction'],
  ['material', 'Material (B)'], ['laser', 'Laser'], ['special', 'Drill / tap / buff'], ['cutting', 'Cutting'],
  ['bending', 'Bending'], ['fabrication', 'Fabrication'], ['painting', 'Painting'], ['machining', 'Machining'],
  ['other', 'Other'], ['process', 'Process (A)'], ['hardware', 'Hardware / BO'], ['total', 'Part cost'],
];
const EMPTY_ROW: BomRow = { level: '1', qty: '1' };
const filled = (r: BomRow): boolean => Object.entries(r).some(([k, v]) => k !== 'level' && k !== 'qty' && !!v);

export function CostingDialog({ quotationId, canEdit, onClose, onApplied }: { quotationId: string; canEdit: boolean; onClose: () => void; onApplied: () => void }) {
  const toast = useToast();
  const [sheet, setSheet] = useState<CostingSheet | null>(null);
  const [lineNo, setLineNo] = useState(1);
  const [rows, setRows] = useState<BomRow[]>([EMPTY_ROW]);
  const [profile, setProfile] = useState('');
  const [rates, setRates] = useState<Rates | null>(null);
  const [transport, setTransport] = useState('0');
  const [result, setResult] = useState<Costing | null>(null);
  const [paste, setPaste] = useState<string | null>(null);
  const [newProfile, setNewProfile] = useState('');
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  /** Puts the saved costing of one quotation line on the screen, or a blank one with the default rates. */
  function show(s: CostingSheet, n: number): void {
    const c = s.costings.find((x) => x.lineNo === n) ?? null;
    const def = s.profiles.find((p) => p.isDefault) ?? s.profiles[0];
    setLineNo(n);
    setResult(c);
    setRows(c?.rows.length ? c.rows : [EMPTY_ROW]);
    setProfile(c?.profileName ?? def?.name ?? 'Standard');
    setRates(c?.rates ?? def?.rates ?? null);
    setTransport(String(c?.transport ?? 0));
    setDirty(false);
    setNote('');
    setError('');
  }

  useEffect(() => {
    let live = true;
    void crmApi.costing(quotationId).then(
      (s) => {
        if (!live) return;
        setSheet(s);
        show(s, s.costings[0]?.lineNo ?? s.quotation.lines[0]?.lineNo ?? 1);
      },
      (e: unknown) => live && setError(toUiError(e).message),
    );
    return () => {
      live = false;
    };
  }, [quotationId]);

  const enquiryId = sheet?.enquiry?.id ?? '';
  const editable = canEdit && !!sheet;
  const draft = sheet?.quotation.status === 'Draft' || sheet?.quotation.status === 'Rejected';

  const setCell = (i: number, key: keyof BomRow, value: string): void => {
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [key]: value } : r)));
    setDirty(true);
  };
  /** Read rows are added to what is typed already; the empty starting row is replaced. */
  const addRows = (found: BomRow[], from: string): void => {
    if (found.length === 0) {
      setNote(`No BOM rows were found in ${from}. Copy them with their heading row (Part No., Part Name, Qty ...).`);
      return;
    }
    setRows((rs) => [...rs.filter(filled), ...found]);
    setDirty(true);
    setNote(`${found.length} rows read from ${from}. Check them against the drawing before saving.`);
  };

  async function act(fn: () => Promise<void>): Promise<void> {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      const ui = toUiError(e);
      setError(Object.values(ui.fields).join(' ') || ui.message);
    } finally {
      setBusy(false);
    }
  }

  const save = (): void =>
    void act(async () => {
      if (!rates || !sheet) return;
      const c = await crmApi.saveCosting(quotationId, lineNo, { profileName: profile, rates, rows: rows.filter(filled), transport: Number(transport) || 0 });
      setSheet({ ...sheet, costings: [...sheet.costings.filter((x) => x.lineNo !== lineNo), c] });
      setResult(c);
      setDirty(false);
      toast('Costing saved.');
    });

  const apply = (): void =>
    void act(async () => {
      const r = await crmApi.applyCosting(quotationId, lineNo);
      toast(`Rate of line ${lineNo} set to ${inr(r.rate)}.`);
      setSheet(await crmApi.costing(quotationId));
      onApplied();
    });

  const saveRates = (): void =>
    void act(async () => {
      if (!rates || !sheet) return;
      const p = await crmApi.saveProfile((newProfile.trim() || profile).slice(0, 80), rates);
      setSheet({ ...sheet, profiles: [...sheet.profiles.filter((x) => x.name !== p.name), p] });
      setProfile(p.name);
      setNewProfile('');
      toast(`Rates saved as “${p.name}”.`);
    });

  const totals = result?.totals;
  const cell = (row: BomRow, i: number, key: keyof BomRow, label: string, width: number) => (
    <td key={key}>
      <input aria-label={`${label} ${i + 1}`} value={row[key] ?? ''} disabled={!editable} style={{ width }} onChange={(e) => setCell(i, key, e.target.value)} />
    </td>
  );

  return (
    <Modal
      title={`BOM & Costing · ${sheet?.quotation.number ?? ''}`}
      sub={sheet?.enquiry ? `From RFQ ${sheet.enquiry.number}` : 'This quotation has no RFQ'}
      size="lg"
      onClose={onClose}
      footer={
        <>
          {editable ? (
            <button type="button" className="btn primary" disabled={busy || !rows.some(filled)} onClick={save}>
              {busy ? 'Working…' : 'Save & calculate'}
            </button>
          ) : null}
          {editable && result && draft ? (
            <button type="button" className="btn" disabled={busy || dirty} title={dirty ? 'Save & calculate first' : undefined} onClick={apply}>
              Use as quotation rate
            </button>
          ) : null}
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </>
      }
    >
      {error ? <ErrorMessage>{error}</ErrorMessage> : null}
      {!sheet && !error ? <p className="muted">Loading…</p> : null}
      {sheet && rates ? (
        <>
          <div className="recordbar">
            <label htmlFor="bom-line">Quotation line</label>
            <select id="bom-line" value={lineNo} onChange={(e) => show(sheet, Number(e.target.value))}>
              {sheet.quotation.lines.map((l) => (
                <option key={l.lineNo} value={l.lineNo}>
                  {l.lineNo}. {l.description} (qty {Number(l.qty)}, rate {inr(l.rate)})
                </option>
              ))}
            </select>
          </div>
          {!draft ? <p className="notice">This quotation is {sheet.quotation.status}: revise it before changing its rate.</p> : null}

          {enquiryId ? (
            <>
              <h3>Drawings from the RFQ</h3>
              <DocsBoard pageId="sales-enquiries" recordId={enquiryId} kinds={RFQ_DOC_KINDS} canEdit={false} empty="No drawing on the RFQ." />
            </>
          ) : null}

          <h3>A. Bill of Materials (per one unit of this line)</h3>
          {editable ? (
            <div className="recordbar">
              <button type="button" className="btn" onClick={() => setPaste(paste === null ? '' : null)}>
                Paste from Excel
              </button>
            </div>
          ) : null}
          {paste !== null ? (
            <div className="field">
              <label htmlFor="bom-paste">Copy the BOM rows in Excel, with their heading row, and paste them here</label>
              <textarea id="bom-paste" rows={4} value={paste} onChange={(e) => setPaste(e.target.value)} />
              <button type="button" className="btn" disabled={!paste.trim()} onClick={() => { addRows(rowsFromText(paste), 'the pasted rows'); setPaste(null); }}>
                Add these rows
              </button>
            </div>
          ) : null}
          {note ? <p role="status" className="notice">{note}</p> : null}
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  {BOM_COLUMNS.map(([key, label]) => (
                    <th scope="col" key={key}>{label}</th>
                  ))}
                  <th scope="col" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    {BOM_COLUMNS.map(([key, label, width]) => cell(r, i, key, label, width))}
                    <td>
                      {editable && rows.length > 1 ? (
                        <button type="button" className="btn sm" aria-label={`Remove BOM row ${i + 1}`} onClick={() => { setRows((rs) => rs.filter((_, j) => j !== i)); setDirty(true); }}>
                          ✕
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {editable ? (
            <button type="button" className="btn" onClick={() => { setRows((rs) => [...rs, EMPTY_ROW]); setDirty(true); }}>
              ＋ Add row
            </button>
          ) : null}

          <h3>B. Costing sheet</h3>
          <div className="recordbar">
            <label htmlFor="bom-profile">Rates</label>
            <select
              id="bom-profile"
              value={profile}
              disabled={!editable}
              onChange={(e) => {
                const p = sheet.profiles.find((x) => x.name === e.target.value);
                if (p) { setProfile(p.name); setRates(p.rates); setDirty(true); }
              }}
            >
              {sheet.profiles.some((p) => p.name === profile) ? null : <option value={profile}>{profile}</option>}
              {sheet.profiles.map((p) => (
                <option key={p.id} value={p.name}>{p.name}</option>
              ))}
            </select>
          </div>
          <details>
            <summary>Change the rates</summary>
            <div className="form-grid">
              {RATE_FIELDS.map(([key, label]) => (
                <div className="field" key={key}>
                  <label htmlFor={`rate-${key}`}>{label}</label>
                  <input
                    id={`rate-${key}`}
                    type="number"
                    min={0}
                    step="any"
                    disabled={!editable}
                    value={rates[key]}
                    onChange={(e) => { setRates({ ...rates, [key]: Number(e.target.value) }); setDirty(true); }}
                  />
                </div>
              ))}
            </div>
            {editable ? (
              <div className="recordbar">
                <input aria-label="Name for these rates" placeholder={`Name (blank = update “${profile}”)`} value={newProfile} maxLength={80} onChange={(e) => setNewProfile(e.target.value)} />
                <button type="button" className="btn" disabled={busy} onClick={saveRates}>Save these rates</button>
              </div>
            ) : null}
          </details>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Part</th>
                  {COST_COLUMNS.map(([key, label]) => (
                    <th scope="col" key={key}>{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    <td>{r.partNo || r.partName || `Row ${i + 1}`}</td>
                    {COST_COLUMNS.map(([key, label]) => cell(r, i, key, label, 90))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="field">
            <label htmlFor="bom-transport">Transport (₹)</label>
            <input id="bom-transport" type="number" min={0} value={transport} disabled={!editable} onChange={(e) => { setTransport(e.target.value); setDirty(true); }} />
          </div>

          {totals && result ? (
            <>
              {dirty ? <p className="notice">Changed since the last calculation: press “Save &amp; calculate”.</p> : null}
              <h3>Part by part</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Part</th>
                      {PART_RESULTS.map(([key, label]) => (
                        <th scope="col" key={key}>{label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {totals.parts.map((p, i) => (
                      <tr key={i}>
                        <td>{result.rows[i]?.partNo || result.rows[i]?.partName || `Row ${i + 1}`}</td>
                        {PART_RESULTS.map(([key]) => (
                          <td key={key}>{p[key]}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <h3>Assembly cost</h3>
              <dl className="kv">
                {(
                  [
                    ['Net weight (kg)', String(totals.netWt)],
                    ['Total process cost (A)', inr(String(totals.process))],
                    ['Total material cost (B)', inr(String(totals.material))],
                    ['Hardware / bought out', inr(String(totals.hardware))],
                    [`Overhead ${result.rates.overheadPct}% (on process and BO)`, inr(String(totals.overhead))],
                    [`Profit ${result.rates.profitPct}%`, inr(String(totals.profit))],
                    [`ICC ${result.rates.iccPct}% (on material)`, inr(String(totals.icc))],
                    [`Packing ${result.rates.packingPct}%`, inr(String(totals.packing))],
                    [`Assembly ${result.rates.assemblyPct}%`, inr(String(totals.assembly))],
                    ['Transport', inr(String(totals.transport))],
                    ['Final quoted cost', inr(String(totals.final))],
                  ] as const
                ).map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </>
          ) : null}
        </>
      ) : null}
    </Modal>
  );
}
