// What a hand-over carries, read-only, for the departments that are part of it. The receiving department has no right on the
// sender's own screen (Projects cannot open Sales Orders), yet it has to see the record before it accepts it.
import { prisma } from '../../core/db/prisma';
import { Errors } from '../../core/http/errors';
import { accessUserOf, can } from '../../core/rbac/access';
import { defaultStorage } from '../../core/storage';
import { recordAudit } from '../../core/audit/audit-service';
import { buildPrintDto } from '../docsmail/print';
import { query } from '../procurement/core';
import type { Row } from '../procurement/core';
import type { Caller } from '../records/service';
import { isElevated } from './service';

async function movementFor(caller: Caller, movementId: string): Promise<Row> {
  const m = (
    await query(
      prisma,
      `SELECT m.id::text AS id, m.doc_type, m.doc_id::text AS doc_id, m.state, m.unit_id::text AS unit_id, m.to_unit_id::text AS to_unit_id,
              f.name AS from_department, t.name AS to_department
         FROM work_movements m
         LEFT JOIN departments f ON f.id = m.from_department_id
         LEFT JOIN departments t ON t.id = m.to_department_id
        WHERE m.id = $1::uuid`,
      movementId,
    )
  )[0];
  if (!m || !caller.ctx.unitIds.some((u) => u === m.unit_id || u === m.to_unit_id)) throw Errors.notFound('Hand-over not found.');
  const user = accessUserOf(caller.auth.user);
  const mine = new Set(user.departments.map((d) => d.toLowerCase()));
  const party =
    mine.has(String(m.from_department ?? '').toLowerCase()) ||
    // a recalled hand-over was taken back before the other side had it
    (m.state !== 'RECALLED' && mine.has(String(m.to_department ?? '').toLowerCase()));
  if (!party && !isElevated(caller) && !(await can(user, String(m.doc_type), 'view'))) {
    throw Errors.forbidden('This record was not handed over to your department.');
  }
  return m;
}

/** The record's own files, and for a sales order the quotation and enquiry behind it (customer PO, URS). */
async function filesOf(docType: string, docId: string) {
  const targets: { pageId: string; recordId: string }[] = [{ pageId: docType, recordId: docId }];
  if (docType === 'sales-orders') {
    const links = await query(
      prisma,
      `SELECT o.quotation_id::text AS quotation_id, e.id::text AS enquiry_id
         FROM sales_orders o LEFT JOIN sales_enquiries e ON e.quotation_id = o.quotation_id AND e.deleted_at IS NULL
        WHERE o.id = $1::uuid`,
      docId,
    );
    for (const l of links) {
      if (l.quotation_id) targets.push({ pageId: 'sales-quotations', recordId: String(l.quotation_id) });
      if (l.enquiry_id) targets.push({ pageId: 'sales-enquiries', recordId: String(l.enquiry_id) });
    }
  }
  const docs = await prisma.recordDocument.findMany({
    where: { deletedAt: null, OR: targets },
    orderBy: { createdAt: 'asc' },
    take: 50,
  });
  if (docs.length === 0) return [];
  const files = await prisma.storedFile.findMany({ where: { id: { in: docs.map((d) => d.fileId) }, deletedAt: null, scanStatus: 'CLEAN' } });
  const byId = new Map(files.map((f) => [f.id, f]));
  return docs.flatMap((d) => {
    const f = byId.get(d.fileId);
    return f ? [{ id: d.id, title: d.title, docType: d.docType, fileName: f.originalFilename, fileId: f.id }] : [];
  });
}

export async function movementDocument(caller: Caller, movementId: string) {
  const m = await movementFor(caller, movementId);
  const docType = String(m.doc_type);
  const { dto } = await buildPrintDto(caller, docType, String(m.doc_id), { handedOver: true });
  return {
    title: dto.title,
    docNo: dto.docNo,
    docDate: dto.docDate,
    parties: dto.parties.map((p) => ({ role: p.role, name: p.name })),
    facts: dto.facts,
    lines: dto.lines,
    totals: dto.totals,
    files: (await filesOf(docType, String(m.doc_id))).map(({ fileId: _hidden, ...f }) => f),
    // the full screen is offered only to people who may open it
    screen: (await can(accessUserOf(caller.auth.user), docType, 'view')) ? docType : null,
  };
}

export async function movementFile(caller: Caller, movementId: string, documentId: string) {
  const m = await movementFor(caller, movementId);
  const doc = (await filesOf(String(m.doc_type), String(m.doc_id))).find((f) => f.id === documentId);
  const file = doc ? await prisma.storedFile.findFirst({ where: { id: doc.fileId } }) : null;
  const blob = file ? await defaultStorage.get(file.id) : null;
  if (!file || !blob) throw Errors.notFound('Document not found.');
  await recordAudit({
    action: 'DOCUMENT_DOWNLOADED',
    actorId: caller.auth.userId,
    targetType: 'Record',
    targetId: String(m.doc_id),
    meta: caller.meta,
    detail: { pageId: String(m.doc_type), documentId, via: 'handover' },
  });
  return { buffer: blob.buffer, fileName: file.originalFilename, mimeType: file.mimeType };
}
