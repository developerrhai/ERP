// Customer Drawing Master (CDM) auto-sync (Engineering / CDM report 12221, §4A): a drawing uploaded anywhere in the ERP
// (RFQ, Quotation, Customer PO, Drawing Control, ECR / ECN, projects) is also filed in the CDM, so the CDM always holds
// the whole drawing history. The CDM entry points at the same stored file (nothing is copied) and names where it came from.
// Never lets an upload fail: a problem here is logged and the upload goes on.
import type { Prisma } from '@prisma/client';
import { recordAudit } from '../../core/audit/audit-service';
import { prisma } from '../../core/db/prisma';
import { logger } from '../../core/logger';
import { NumberingService } from '../../core/numbering';
import { istDate } from '../approvals/errors';
import { printSourceFor } from '../docsmail/print';
import type { Caller } from '../records/service';

export const CDM_PAGE = 'sales-drawings';

/** Pages whose drawing uploads are filed in the CDM (the CDM itself is the destination, so it is not listed). */
const SOURCE_PAGES: ReadonlySet<string> = new Set([
  'sales-enquiries', // RFQ
  'sales-quotations',
  'sales-orders', // Customer PO
  'sales-projects',
  'mfg-ecn',
  'eng-dn-tracker',
  'eng-drawing-revision',
  'eng-drawing-control',
]);

const nice = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** The customer the source document belongs to, read from whichever columns its table has. */
async function sourceFacts(pageId: string, recordId: string): Promise<{ customer: string; project: string }> {
  const none = { customer: '', project: '' };
  try {
    const doc = await printSourceFor(pageId, recordId);
    if (doc) {
      const rows = await prisma.$queryRawUnsafe<{ j: Record<string, unknown> }[]>(`SELECT to_jsonb(t) AS j FROM ${doc.table} t WHERE t.id = $1::uuid`, recordId);
      const j = rows[0]?.j;
      if (!j) return none;
      let customer = nice(j.customer_name) || nice(j.prospect_name);
      if (!customer && typeof j.customer_id === 'string') {
        customer = nice((await prisma.customer.findUnique({ where: { id: j.customer_id }, select: { name: true } }))?.name);
      }
      return { customer, project: nice(j.project_code) };
    }
    const g = await prisma.genericRecord.findFirst({ where: { id: recordId, pageId } });
    const d = (g?.data ?? {}) as Record<string, unknown>;
    return { customer: nice(d.customerName), project: nice(d.projectCode) };
  } catch {
    return none;
  }
}

/** A new Customer Drawing Master entry, numbered like one typed on the page (null when no plant is chosen). */
export async function createCdmRecord(tx: Prisma.TransactionClient, caller: Caller, data: Record<string, unknown>): Promise<{ id: string; code: string } | null> {
  const unitId = caller.ctx.unitId;
  if (!unitId) return null;
  const code = await NumberingService.allocate(tx, { pageId: CDM_PAGE, unitId, fyId: caller.ctx.fyId, prefix: 'CUS', padding: 5 });
  const created = await tx.genericRecord.create({
    data: {
      pageId: CDM_PAGE,
      unitId,
      fyId: caller.ctx.fyId,
      department: caller.auth.user.department ?? 'Administration',
      code,
      status: 'Draft',
      docDate: new Date(`${istDate()}T00:00:00Z`),
      data: data as Prisma.InputJsonObject,
      createdById: caller.auth.user.id,
    },
  });
  return { id: created.id, code };
}

/** "Drg-123 Rev B.pdf" -> "Drg-123 Rev B" */
const baseName = (n: string): string => n.replace(/\.[A-Za-z0-9]{2,5}$/, '').trim();

export async function syncDrawingToCdm(
  caller: Caller,
  source: { pageId: string; recordId: string; code: string },
  doc: { fileId: string; title: string; fileName: string; docType: string },
): Promise<void> {
  if (doc.docType !== 'DRAWING' || !SOURCE_PAGES.has(source.pageId)) return;
  try {
    const unitId = caller.ctx.unitId;
    if (!unitId) return;
    // the same stored file is never filed twice
    if (await prisma.recordDocument.findFirst({ where: { pageId: CDM_PAGE, fileId: doc.fileId, deletedAt: null }, select: { id: true } })) return;
    const facts = await sourceFacts(source.pageId, source.recordId);
    const number = baseName(doc.title) || baseName(doc.fileName) || 'Drawing';
    const origin = `${source.pageId} ${source.code}`;
    const user = caller.auth.user;
    await prisma.$transaction(async (tx) => {
      // a second drawing file with the same number from the same document joins the entry that already exists
      const found = await tx.$queryRaw<{ id: string }[]>`
        SELECT id::text AS id FROM generic_records
         WHERE page_id = ${CDM_PAGE} AND deleted_at IS NULL AND data->>'sourceDocument' = ${origin} AND data->>'drawingNumber' = ${number} LIMIT 1`;
      let recordId = found[0]?.id;
      let cdmCode = '';
      if (!recordId) {
        const made = await createCdmRecord(tx, caller, {
          drawingTitle: doc.title.slice(0, 150),
          drawingNumber: number.slice(0, 60),
          revision: '0',
          customerName: (facts.customer || 'To be confirmed').slice(0, 150),
          receivedDate: istDate(),
          ...(facts.project ? { projectCode: facts.project.slice(0, 60) } : {}),
          sourceDocument: origin,
          remarks: `Filed automatically from ${origin}.`,
        });
        if (!made) return;
        recordId = made.id;
        cdmCode = made.code;
      }
      await tx.recordDocument.create({
        data: { pageId: CDM_PAGE, recordId, fileId: doc.fileId, docType: 'DRAWING', title: doc.title, createdById: user.id },
      });
      await recordAudit(
        { action: 'CDM_AUTO_SYNC', actorId: user.id, targetType: 'Record', targetId: recordId, detail: { from: origin, fileName: doc.fileName, ...(cdmCode ? { code: cdmCode } : {}) } },
        tx,
      );
    });
  } catch (err) {
    logger.warn({ err, source }, 'CDM auto-sync failed; the upload itself is kept');
  }
}
