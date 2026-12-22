// Phase 26 exports: the project dossier PDF and the history workbook.
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { prisma } from '../../core/db/prisma';
import { FONT_FILES } from '../../core/pdf';
import { Errors } from '../../core/http/errors';
import { query } from '../procurement/core';
import type { Row } from '../procurement/core';
import type { Caller } from '../records/service';
import { spineService } from './service';

const S = (v: unknown): string => String(v ?? '');
const D = (v: unknown): string => (v ? new Date(S(v)).toISOString().slice(0, 10) : '-');

export interface DossierModel {
  project: Row;
  gates: Row[];
  specs: Row[];
  tests: Row[];
  documents: Row[];
  history: Row[];
  /** PDF 2 audit (22 Dec): the QA Dossier builds itself from the records the ERP already holds */
  drawings: Row[];
  qap: Row[];
  heat: Row[];
  qc: Row[];
  customerInspections: Row[];
  generatedAt: string;
}

export async function dossierModel(caller: Caller, projectId: string): Promise<DossierModel> {
  const project = (await query(
    prisma,
    `SELECT p.id, p.code, p.name, p.status, p.start_date, p.end_date, p.contract_value, c.name AS customer, u.code AS plant, pm.name AS manager
       FROM projects p LEFT JOIN customers c ON c.id = p.customer_id JOIN units u ON u.id = p.unit_id LEFT JOIN users pm ON pm.id = p.project_manager_id
      WHERE p.id = $1::uuid`,
    projectId,
  ))[0];
  if (!project) throw Errors.notFound('Project not found.');
  const gates = await spineService.gates(caller, projectId); // also checks the plant
  const approvers = await query(
    prisma,
    `SELECT a.request_id::text AS request_id, string_agg(DISTINCT u.name, ', ') AS names
       FROM approval_actions a JOIN users u ON u.id = a.actor_id WHERE a.action IN ('APPROVE','AUTO_APPROVED') AND a.request_id = ANY($1::uuid[]) GROUP BY a.request_id`,
    gates.map((g) => g.approval_request_id).filter(Boolean),
  );
  const by = new Map(approvers.map((a) => [S(a.request_id), S(a.names)]));
  for (const g of gates) g.approvers = by.get(S(g.approval_request_id)) ?? null;
  const specs = await spineService.listSpecs(caller, projectId);
  const tests = await spineService.listTests(caller, projectId);
  const documents = await spineService.listDocuments(caller, projectId);
  const history = (await spineService.history(caller, projectId, { limit: 40 })).rows;
  const qa = await qaSections(S(project.id), S(project.code));
  return { project, gates, specs, tests, documents, history, ...qa, generatedAt: new Date().toISOString() };
}

/**
 * The QA Dossier needs no typing: customer drawings (CDM, by project code), the QAP of the project's parts, the heat / batch
 * numbers of those parts, every incoming / stage / final / welding QC report on them and the customer's inspection sign-offs.
 * A section that cannot be read is left empty rather than failing the whole dossier.
 */
async function qaSections(projectId: string, projectCode: string): Promise<Pick<DossierModel, 'drawings' | 'qap' | 'heat' | 'qc' | 'customerInspections'>> {
  const safe = async (sql: string, ...args: unknown[]): Promise<Row[]> => {
    try {
      return await query(prisma, sql, ...args);
    } catch {
      return [];
    }
  };
  const items = `SELECT DISTINCT l.item_id FROM sales_orders o JOIN sales_order_lines l ON l.order_id = o.id WHERE o.project_id = $1::uuid AND o.deleted_at IS NULL AND l.item_id IS NOT NULL`;
  const [drawings, qap, heat, qc, customerInspections] = await Promise.all([
    safe(
      `SELECT g.code, g.data->>'drawingNumber' AS drawing_no, g.data->>'revision' AS revision, g.data->>'customerName' AS customer,
              (SELECT string_agg(d.title, ', ' ORDER BY d.created_at) FROM record_documents d WHERE d.page_id = 'sales-drawings' AND d.record_id = g.id AND d.deleted_at IS NULL) AS files
         FROM generic_records g WHERE g.page_id = 'sales-drawings' AND g.deleted_at IS NULL AND g.data->>'projectCode' = $1 ORDER BY g.created_at LIMIT 200`,
      projectCode,
    ),
    safe(`SELECT code, name, kind FROM qms_plans WHERE status = 'ACTIVE' AND item_id IN (${items}) ORDER BY code LIMIT 200`, projectId),
    safe(
      `SELECT b.batch_no, i.name AS item, b.supplier_name, b.grn_ref, b.qc_status FROM batches b JOIN items i ON i.id = b.item_id
        WHERE b.item_id IN (${items}) AND NOT b.recalled ORDER BY b.created_at LIMIT 300`,
      projectId,
    ),
    safe(
      `SELECT q.number, q.kind, q.doc_date::text AS doc_date, q.status, q.result, q.accepted_qty::text AS accepted, q.rejected_qty::text AS rejected
         FROM qms_inspections q WHERE q.deleted_at IS NULL AND q.status <> 'Cancelled' AND q.item_id IN (${items}) ORDER BY q.doc_date, q.created_at LIMIT 300`,
      projectId,
    ),
    safe(
      `SELECT g.code, g.data->>'inspectionDate' AS inspection_date, g.data->>'inspectorName' AS inspector, g.data->>'heatNumber' AS heat,
              g.data->>'acceptedQuantity' AS accepted, g.data->>'rejectedQuantity' AS rejected, g.data->>'inspectionResult' AS result
         FROM generic_records g WHERE g.page_id = 'qms-customer-inspection' AND g.deleted_at IS NULL AND g.data->>'projectCode' = $1 ORDER BY g.created_at LIMIT 200`,
      projectCode,
    ),
  ]);
  return { drawings, qap, heat, qc, customerInspections };
}

export function dossierPdf(m: DossierModel): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: `Project dossier ${S(m.project.code)}` } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.registerFont('sans', FONT_FILES.sans);
    doc.registerFont('bold', FONT_FILES.sansBold);
    const h1 = (t: string) => { doc.moveDown(0.8).font('bold').fontSize(13).text(t).moveDown(0.3).font('sans').fontSize(9); };
    const row = (cols: string[], widths: number[]) => {
      const y = doc.y;
      let x = 40;
      cols.forEach((c, i) => { doc.text(c, x, y, { width: widths[i]! - 4, ellipsis: true, lineBreak: false }); x += widths[i]!; });
      doc.y = y + 13;
      doc.x = 40;
      if (doc.y > 780) doc.addPage();
    };

    // cover
    doc.font('bold').fontSize(20).text('Project Dossier', { align: 'center' }).moveDown(0.4);
    doc.fontSize(14).text(`${S(m.project.code)}  ${S(m.project.name)}`, { align: 'center' }).moveDown(1);
    doc.font('sans').fontSize(10);
    for (const [k, v] of [['Customer', S(m.project.customer) || '-'], ['Plant', S(m.project.plant)], ['Project manager', S(m.project.manager) || '-'], ['Status', S(m.project.status)], ['Start', D(m.project.start_date)], ['Target end', D(m.project.end_date)], ['Generated', D(m.generatedAt)]] as const) {
      doc.text(`${k}: ${v}`, { align: 'center' });
    }

    h1('Gates');
    row(['Gate', 'Name', 'State', 'Due', 'Approved', 'Approvers'], [48, 170, 62, 58, 62, 115]);
    for (const g of m.gates) row([S(g.code), S(g.name), S(g.state), D(g.due_date), D(g.approved_at), S(g.approvers) || '-'], [48, 170, 62, 58, 62, 115]);

    h1('Specifications');
    row(['No', 'Parameter', 'Target', 'Tol -', 'Tol +', 'Unit', 'Rev', 'Status'], [60, 160, 55, 45, 45, 45, 35, 70]);
    for (const s of m.specs) row([S(s.spec_no), S(s.parameter), S(s.target), S(s.tol_minus), S(s.tol_plus), S(s.unit), String(s.revision), S(s.status)], [60, 160, 55, 45, 45, 45, 35, 70]);

    h1('Test results');
    row(['Test', 'Gate', 'Spec', 'Value', 'Result', 'Date'], [150, 50, 90, 70, 55, 100]);
    for (const t of m.tests) row([S(t.test_name), S(t.gate_code) || '-', S(t.spec_no) || '-', S(t.value), S(t.result) || 'pending', D(t.tested_at)], [150, 50, 90, 70, 55, 100]);

    h1('Documents');
    row(['Type', 'Title', 'Rev', 'Status'], [60, 280, 40, 90]);
    for (const d of m.documents) row([S(d.doc_type), S(d.title), String(d.revision), S(d.status)], [60, 280, 40, 90]);

    const QA_ROWS = (title: string, head: string[], widths: number[], rows: Row[], cells: (r: Row) => string[]): void => {
      h1(title);
      row(head, widths);
      if (rows.length === 0) doc.text('Nothing recorded yet.');
      for (const r of rows) row(cells(r), widths);
    };
    QA_ROWS('Customer drawings (CDM)', ['Code', 'Drawing No.', 'Rev', 'Customer', 'Files'], [60, 100, 35, 120, 200], m.drawings, (r) => [S(r.code), S(r.drawing_no), S(r.revision) || '-', S(r.customer), S(r.files) || '-']);
    QA_ROWS('QAP (quality assurance plan)', ['Code', 'Plan', 'Kind'], [90, 300, 125], m.qap, (r) => [S(r.code), S(r.name), S(r.kind)]);
    QA_ROWS('Heat / batch numbers and MTC', ['Heat / batch no.', 'Item', 'Supplier', 'GRN', 'QC'], [90, 150, 110, 90, 75], m.heat, (r) => [S(r.batch_no), S(r.item), S(r.supplier_name) || '-', S(r.grn_ref) || '-', S(r.qc_status)]);
    QA_ROWS('QC reports (incoming, stage, final)', ['Report', 'Kind', 'Date', 'Status', 'Result', 'Accepted', 'Rejected'], [90, 75, 60, 70, 60, 60, 60], m.qc, (r) => [S(r.number), S(r.kind), S(r.doc_date), S(r.status), S(r.result) || '-', S(r.accepted) || '-', S(r.rejected) || '-']);
    QA_ROWS('Customer inspection sign-offs', ['Code', 'Date', 'Inspector', 'Heat no.', 'Accepted', 'Rejected', 'Result'], [60, 65, 100, 80, 60, 60, 90], m.customerInspections, (r) => [S(r.code), S(r.inspection_date), S(r.inspector), S(r.heat) || '-', S(r.accepted) || '-', S(r.rejected) || '-', S(r.result) || '-']);

    h1('History (latest events)');
    for (const e of m.history) {
      doc.text(`${D(e.at)}  ${S(e.department) || '-'}  ${S(e.kind)}  ${S(e.doc_no) || ''}  ${S(e.text)}`, { width: 515 });
      if (doc.y > 780) doc.addPage();
    }

    h1('Signatures');
    doc.moveDown(2);
    for (const who of ['Project Manager', 'Quality Head', 'Customer']) {
      const y = doc.y;
      doc.moveTo(40, y).lineTo(220, y).stroke();
      doc.text(who, 40, y + 3);
      doc.y = y + 40;
    }
    doc.end();
  });
}

export async function historyWorkbook(rows: Row[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Project history');
  ws.columns = [
    { header: 'Date', key: 'at', width: 20 }, { header: 'Department', key: 'department', width: 18 }, { header: 'Person', key: 'actor', width: 20 },
    { header: 'Event', key: 'kind', width: 14 }, { header: 'Document', key: 'doc_no', width: 22 }, { header: 'Text', key: 'text', width: 60 },
  ];
  for (const r of rows) ws.addRow({ at: new Date(S(r.at)), department: r.department, actor: r.actor, kind: r.kind, doc_no: r.doc_no, text: r.text });
  ws.getRow(1).font = { bold: true };
  return Buffer.from(await wb.xlsx.writeBuffer());
}
