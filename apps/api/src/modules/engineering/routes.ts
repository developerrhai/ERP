// Client flow 1220: Engineering's view of the Customer Drawing Master. The drawings are the records and files of the
// sales-drawings page; Engineering reads them with its own page rights and records the technical review on the record.
import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { recordAudit } from '../../core/audit/audit-service';
import { authenticate, requirePasswordChanged } from '../../core/auth/authenticate';
import { resolveContext } from '../../core/context/resolve-context';
import { prisma } from '../../core/db/prisma';
import { asyncHandler } from '../../core/http/async-handler';
import { Errors } from '../../core/http/errors';
import { validate, validated } from '../../core/http/validate';
import { requirePageAction } from '../../core/rbac/access';
import { defaultStorage } from '../../core/storage';
import { istDate } from '../approvals/errors';
import { callerOf } from '../inventory/routes-shared';
import { scopeUnits } from '../routing/service';

const PAGE = 'sales-drawings';
const uuid = z.string().uuid();
const idp = z.object({ id: uuid }).strict();
const filep = z.object({ id: uuid, docId: uuid }).strict();
const review = z.object({ decision: z.enum(['ACCEPTED', 'REJECTED']), remarks: z.string().trim().max(500).optional() }).strict();

/** A review counts for the revision it was made on: a new revision waits for review again. */
function current(data: Record<string, unknown>): Record<string, unknown> {
  return (data.reviewedRevision ?? '') === (data.revision ?? '') ? data : { ...data, reviewStatus: undefined, reviewRemarks: undefined };
}

async function drawing(req: Request, id: string) {
  const scope = scopeUnits(callerOf(req));
  const row = await prisma.genericRecord.findFirst({ where: { id, pageId: PAGE, deletedAt: null, ...(scope ? { unitId: { in: scope } } : {}) } });
  if (!row) throw Errors.notFound('Drawing not found.');
  return row;
}

export function createEngineeringRouter(): Router {
  const r = Router();
  r.use(authenticate, requirePasswordChanged, resolveContext);

  r.get('/drawings', requirePageAction('eng-drawing-control', 'view'), asyncHandler(async (req: Request, res: Response) => {
    const scope = scopeUnits(callerOf(req));
    const rows = await prisma.genericRecord.findMany({
      where: { pageId: PAGE, deletedAt: null, ...(scope ? { unitId: { in: scope } } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    const docs = await prisma.recordDocument.findMany({ where: { pageId: PAGE, deletedAt: null, recordId: { in: rows.map((x) => x.id) } } });
    res.json({
      data: rows.map((x) => ({
        id: x.id,
        code: x.code,
        ...current(x.data as Record<string, unknown>),
        files: docs.filter((d) => d.recordId === x.id).map((d) => ({ id: d.id, title: d.title })),
      })),
    });
  }));

  r.post('/drawings/:id/review', requirePageAction('eng-technical-review', 'edit'), validate({ params: idp, body: review }), asyncHandler(async (req: Request, res: Response) => {
    const { id } = validated(res, 'params', idp);
    const b = validated(res, 'body', review);
    if (b.decision === 'REJECTED' && !b.remarks) throw Errors.validation({ remarks: 'Write why the drawing is rejected.' });
    const row = await drawing(req, id);
    const caller = callerOf(req);
    await prisma.genericRecord.update({
      where: { id },
      data: {
        data: { ...(row.data as Record<string, unknown>), reviewStatus: b.decision, reviewRemarks: b.remarks ?? '', reviewedBy: caller.auth.user.name, reviewedOn: istDate(), reviewedRevision: (row.data as Record<string, unknown>).revision ?? '' },
        version: { increment: 1 },
      },
    });
    await recordAudit({ action: 'engineering.drawing.review', actorId: caller.auth.userId, targetType: 'Record', targetId: id, detail: { code: row.code, decision: b.decision } });
    res.json({ data: { id, reviewStatus: b.decision } });
  }));

  r.get('/drawings/:id/files/:docId', requirePageAction('eng-drawing-control', 'view'), validate({ params: filep }), asyncHandler(async (req: Request, res: Response) => {
    const { id, docId } = validated(res, 'params', filep);
    await drawing(req, id);
    const doc = await prisma.recordDocument.findFirst({ where: { id: docId, recordId: id, pageId: PAGE, deletedAt: null } });
    if (!doc) throw Errors.notFound('Document not found.');
    const file = await prisma.storedFile.findFirst({ where: { id: doc.fileId, deletedAt: null } });
    if (!file || file.scanStatus !== 'CLEAN') throw Errors.notFound('Document not found.');
    const blob = await defaultStorage.get(file.id);
    if (!blob) throw Errors.notFound('Document not found.');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Type', file.mimeType);
    res.attachment(file.originalFilename);
    res.send(blob.buffer);
  }));
  return r;
}
