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
import { createHash } from 'node:crypto';
import { readSingleFile } from '../../core/http/multipart';
import { MAX_FILE_BYTES, sanitizeFilename } from '../../core/scan';
import { createCdmRecord } from '../documents/cdm-sync';
import { documentService } from '../documents/service';
import { istDate } from '../approvals/errors';
import { callerOf } from '../inventory/routes-shared';
import { scopeUnits } from '../routing/service';

const PAGE = 'sales-drawings';
const uuid = z.string().uuid();
const idp = z.object({ id: uuid }).strict();
const filep = z.object({ id: uuid, docId: uuid }).strict();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-21.');
const newDrawing = z
  .object({
    customerName: z.string().trim().min(1, 'Choose the customer.').max(150),
    drawingNumber: z.string().trim().min(1, 'Enter the drawing number.').max(60),
    partNumber: z.string().trim().max(60).optional(),
    partDescription: z.string().trim().max(2000).optional(),
    revision: z.string().trim().max(20).optional(),
    receivedDate: date.optional(),
  })
  .strict();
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

  // Drawing Control entry form: a new drawing is a Customer Drawing Master entry, so the CDM always holds it
  r.post('/drawings', requirePageAction('eng-drawing-control', 'add'), validate({ body: newDrawing }), asyncHandler(async (req: Request, res: Response) => {
    const b = validated(res, 'body', newDrawing);
    const caller = callerOf(req);
    const made = await prisma.$transaction((tx) =>
      createCdmRecord(tx, caller, {
        drawingTitle: (b.partDescription || b.drawingNumber).slice(0, 150),
        drawingNumber: b.drawingNumber,
        revision: b.revision || '0',
        customerName: b.customerName,
        ...(b.partNumber ? { partNumber: b.partNumber } : {}),
        ...(b.partDescription ? { partDescription: b.partDescription } : {}),
        receivedDate: b.receivedDate ?? istDate(),
        sourceDocument: 'Drawing Control',
      }),
    );
    if (!made) throw Errors.contextInvalid('Choose a plant first.');
    await recordAudit({ action: 'engineering.drawing.add', actorId: caller.auth.userId, targetType: 'Record', targetId: made.id, detail: { code: made.code, drawingNumber: b.drawingNumber } });
    res.status(201).json({ data: { id: made.id, code: made.code } });
  }));

  // Upload: a new or a revised drawing file. A new revision value updates the entry's Drawing Revision and Received Date.
  r.post('/drawings/:id/files', requirePageAction('eng-drawing-control', 'edit'), validate({ params: idp }), asyncHandler(async (req: Request, res: Response) => {
    const { id } = validated(res, 'params', idp);
    const row = await drawing(req, id);
    const up = await readSingleFile(req, MAX_FILE_BYTES);
    const caller = callerOf(req);
    const name = sanitizeFilename(up.file.filename);
    const sha = createHash('sha256').update(up.file.buffer).digest('hex');
    const doc = await documentService.store(caller, PAGE, { id: row.id, code: row.code }, name, up.file, sha, {
      docType: 'DRAWING',
      title: (up.fields.title ?? '').trim() || name,
    });
    const rev = (up.fields.revision ?? '').trim().slice(0, 20);
    const d = row.data as Record<string, unknown>;
    if (rev && rev !== String(d.revision ?? '')) {
      await prisma.genericRecord.update({
        where: { id },
        data: { data: { ...d, revision: rev, receivedDate: istDate() }, version: { increment: 1 } },
      });
    }
    res.status(201).json({ data: doc });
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
