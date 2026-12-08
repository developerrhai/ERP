import { Errors } from '../../core/http/errors';
// apps/api/src/modules/logistics/routes.ts
// Phase 18 Router: Logistics, Fleet, Gate & DMS mounted on /api/v1
import { Router } from 'express';
import type { Request, Response } from 'express';
import { authenticate, requirePasswordChanged } from '../../core/auth/authenticate';
import { resolveContext } from '../../core/context/resolve-context';
import { asyncHandler } from '../../core/http/async-handler';
import { registerJobHandler, QUEUES } from '../../core/jobs';
import { callerOf } from '../inventory/routes-shared';
import { requireAuth } from '../../core/auth/auth-context';
import { assertNotOwnRecord, requireAnyPageAction } from '../../core/rbac/guards';
import { prisma } from '../../core/db/prisma';
import { query, norm } from '../procurement/core';
import { fleetService } from './fleet-service';
import { logisticsService } from './logistics-service';
import { gateService } from './gate-service';
import { dmsService } from './dms-service';
import { editRecord, optionList, readRecord } from './forms';
import { mountFamV40 } from '../v40fam';

// Register Phase 18 background workers
registerJobHandler(QUEUES.gateReturnableOverdue, async () => {
  await gateService.runOverdueJob();
});
registerJobHandler(QUEUES.fleetDocsExpiry, async () => {
  await fleetService.runExpiryScan();
});
registerJobHandler(QUEUES.dmsRetention, async () => {
  await dmsService.runRetentionJob();
});
registerJobHandler(QUEUES.dmsExtract, async () => {
  // Extraction handler invoked per-document or batch refresh
});

export function createPhase18Router(): Router {
  const router = Router();
  const PHASE18_PREFIXES = [
    '/vehicles',
    '/drivers',
    '/fuel-logs',
    '/vehicle-services',
    '/transporters',
    '/routes',
    '/freight-rate-cards',
    '/freight',
    '/freight-calculations',
    '/shipments',
    '/pods',
    '/containers',
    '/gate-passes',
    '/gate',
    '/dms',
    '/fam',
    '/logistics',
  ];
  router.use(PHASE18_PREFIXES, authenticate, requirePasswordChanged, resolveContext);

  // ========================================================================= FORMS (lists, View, Edit)
  const FORM_PAGES = [
    'log-shipments', 'log-tracking', 'log-freight', 'log-routes', 'log-transporters', 'log-pod', 'customer-receipts', 'container-track',
    'fleet-vehicles', 'fleet-drivers', 'fleet-fuel', 'fleet-service', 'fleet-documents', 'gate-in', 'gate-out', 'gate-return', 'gate-nonreturn',
  ];
  router.get(
    '/logistics/options/:list',
    requireAnyPageAction(FORM_PAGES, 'view'),
    asyncHandler(async (req: Request, res: Response) => {
      res.json({ data: await optionList(callerOf(req), req.params.list!) });
    }),
  );
  // the right is the one of the page the record is opened on
  router.get(
    '/logistics/records/:pageId/:id',
    (req, res, next) => requireAnyPageAction([String(req.params.pageId)], 'view')(req, res, next),
    asyncHandler(async (req: Request, res: Response) => {
      res.json({ data: await readRecord(callerOf(req), req.params.pageId!, req.params.id!) });
    }),
  );
  router.patch(
    '/logistics/records/:pageId/:id',
    (req, res, next) => requireAnyPageAction([String(req.params.pageId)], 'edit')(req, res, next),
    asyncHandler(async (req: Request, res: Response) => {
      res.json({ data: await editRecord(callerOf(req), req.params.pageId!, req.params.id!, (req.body ?? {}) as Record<string, unknown>) });
    }),
  );

  // ========================================================================= FLEET
  router.get(
    '/vehicles',
    requireAnyPageAction(['fleet-vehicles', 'fleet-fuel', 'fleet-service', 'fleet-documents', 'fleet-drivers', 'log-shipments', 'log-freight', 'log-tracking', 'gate-in', 'gate-out'], 'view'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await fleetService.listVehicles(callerOf(req));
      res.json({ data });
    }),
  );

  router.post(
    '/vehicles',
    requireAnyPageAction(['fleet-vehicles'], 'add'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await fleetService.createVehicle(callerOf(req), req.body);
      res.status(201).json({ data });
    }),
  );

  router.get(
    '/vehicles/:id',
    requireAnyPageAction(['fleet-vehicles', 'fleet-documents', 'fleet-fuel', 'fleet-service'], 'view'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await fleetService.getVehicle(callerOf(req), req.params.id!);
      res.json({ data });
    }),
  );

  router.post(
    '/vehicles/:id/documents',
    requireAnyPageAction(['fleet-documents', 'fleet-vehicles'], 'add'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await fleetService.addVehicleDocument(callerOf(req), req.params.id!, req.body);
      res.status(201).json({ data });
    }),
  );

  router.get(
    '/drivers',
    requireAnyPageAction(['fleet-drivers', 'fleet-vehicles', 'fleet-fuel', 'log-shipments', 'gate-in', 'gate-out'], 'view'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await fleetService.listDrivers(callerOf(req));
      res.json({ data });
    }),
  );

  router.post(
    '/drivers',
    requireAnyPageAction(['fleet-drivers'], 'add'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await fleetService.createDriver(callerOf(req), req.body);
      res.status(201).json({ data });
    }),
  );

  router.get(
    '/fuel-logs',
    requireAnyPageAction(['fleet-fuel'], 'view'),
    asyncHandler(async (req: Request, res: Response) => {
      const vehicleId = typeof req.query.vehicleId === 'string' ? req.query.vehicleId : undefined;
      const data = await fleetService.listFuelLogs(callerOf(req), vehicleId);
      res.json({ data });
    }),
  );

  router.post(
    '/fuel-logs',
    requireAnyPageAction(['fleet-fuel'], 'add'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await fleetService.createFuelLog(callerOf(req), req.body);
      res.status(201).json({ data });
    }),
  );

  router.post(
    '/fuel-logs/:id/post',
    requireAnyPageAction(['fleet-fuel'], 'post'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await fleetService.postFuelLog(callerOf(req), req.params.id!);
      res.json({ data });
    }),
  );

  router.get(
    '/vehicle-services',
    requireAnyPageAction(['fleet-service'], 'view'),
    asyncHandler(async (req: Request, res: Response) => {
      const vehicleId = typeof req.query.vehicleId === 'string' ? req.query.vehicleId : undefined;
      const data = await fleetService.listServices(callerOf(req), vehicleId);
      res.json({ data });
    }),
  );

  router.post(
    '/vehicle-services',
    requireAnyPageAction(['fleet-service'], 'add'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await fleetService.createService(callerOf(req), req.body);
      res.status(201).json({ data });
    }),
  );

  router.post(
    '/vehicle-services/:id/post',
    requireAnyPageAction(['fleet-service'], 'post'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await fleetService.postService(callerOf(req), req.params.id!, req.body?.warehouseId);
      res.json({ data });
    }),
  );

  // ========================================================================= LOGISTICS
  router.get(
    '/transporters',
    requireAnyPageAction(['log-transporters', 'log-shipments', 'log-freight', 'log-routes'], 'view'),
    asyncHandler(async (_req: Request, res: Response) => {
      const data = await logisticsService.listTransporters();
      res.json({ data });
    }),
  );

  router.post(
    '/transporters/:supplierId/profile',
    requireAnyPageAction(['log-transporters'], 'edit'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await logisticsService.upsertTransporterProfile(callerOf(req), req.params.supplierId!, req.body);
      res.json({ data });
    }),
  );

  router.post(
    '/transporters/:id/lanes',
    requireAnyPageAction(['log-transporters'], 'edit'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await logisticsService.addTransporterLane(req.params.id!, req.body);
      res.status(201).json({ data });
    }),
  );

  router.get(
    '/routes',
    requireAnyPageAction(['log-routes', 'log-freight', 'log-shipments', 'log-transporters'], 'view'),
    asyncHandler(async (_req: Request, res: Response) => {
      const data = await logisticsService.listRoutes();
      res.json({ data });
    }),
  );

  router.post(
    '/routes',
    requireAnyPageAction(['log-routes'], 'add'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await logisticsService.createRoute(callerOf(req), req.body);
      res.status(201).json({ data });
    }),
  );

  router.get(
    '/freight-rate-cards',
    requireAnyPageAction(['log-freight'], 'view'),
    asyncHandler(async (_req: Request, res: Response) => {
      const data = await logisticsService.listRateCards();
      res.json({ data });
    }),
  );

  router.post(
    '/freight-rate-cards',
    requireAnyPageAction(['log-freight'], 'add'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await logisticsService.createRateCard(callerOf(req), req.body);
      res.status(201).json({ data });
    }),
  );

  router.post(
    '/freight-rate-cards/:id/approve',
    requireAnyPageAction(['log-freight'], 'approve'),
    asyncHandler(async (req: Request, res: Response) => {
      const card = (await query(prisma, `SELECT approval_status, created_by_id::text AS by FROM freight_rate_cards WHERE id = $1::uuid`, req.params.id!))[0];
      if (!card) throw Errors.notFound('Rate card not found.');
      if (card.approval_status === 'APPROVED') throw Errors.conflict('This rate card is already approved.');
      assertNotOwnRecord(requireAuth(req), [card.by], 'rate card');
      const data = await logisticsService.approveRateCard(req.params.id!);
      res.json({ data });
    }),
  );

  router.post(
    '/freight/calculate',
    requireAnyPageAction(['log-freight', 'log-shipments'], 'view'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await logisticsService.calculateAndSaveFreight(callerOf(req), req.body);
      res.json({ data });
    }),
  );

  router.get(
    '/freight-calculations',
    requireAnyPageAction(['log-freight', 'log-shipments'], 'view'),
    asyncHandler(async (_req: Request, res: Response) => {
      const rows = await query(prisma, `SELECT * FROM freight_calculations ORDER BY created_at DESC`);
      res.json({ data: rows.map(norm) });
    }),
  );

  router.get(
    '/shipments',
    requireAnyPageAction(['log-shipments', 'log-tracking', 'log-pod', 'log-freight'], 'view'),
    asyncHandler(async (req: Request, res: Response) => {
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      const data = await logisticsService.listShipments(callerOf(req), status);
      res.json({ data });
    }),
  );

  router.post(
    '/shipments',
    requireAnyPageAction(['log-shipments'], 'add'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await logisticsService.createShipment(callerOf(req), req.body);
      res.status(201).json({ data });
    }),
  );

  router.post(
    '/shipments/:id/allocate',
    requireAnyPageAction(['log-shipments'], 'edit'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await logisticsService.allocateShipment(callerOf(req), req.params.id!, req.body);
      res.json({ data });
    }),
  );

  router.get(
    '/shipments/:id/events',
    requireAnyPageAction(['log-shipments', 'log-tracking', 'log-pod'], 'view'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await logisticsService.listTrackingEvents(req.params.id!);
      res.json({ data });
    }),
  );

  router.post(
    '/shipments/:id/events',
    requireAnyPageAction(['log-tracking', 'log-shipments'], 'add'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await logisticsService.addTrackingEvent(callerOf(req), req.params.id!, req.body);
      res.status(201).json({ data });
    }),
  );

  router.get(
    '/pods',
    requireAnyPageAction(['log-pod', 'log-shipments'], 'view'),
    asyncHandler(async (_req: Request, res: Response) => {
      const rows = await query(
        prisma,
        `SELECT p.*, s.shipment_no, c.name AS customer_name FROM pods p JOIN shipments s ON s.id = p.shipment_id LEFT JOIN customers c ON c.id = s.customer_id ORDER BY p.created_at DESC`,
      );
      res.json({ data: rows.map(norm) });
    }),
  );

  router.post(
    '/pods',
    requireAnyPageAction(['log-pod', 'customer-receipts'], 'add'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await logisticsService.recordPod(callerOf(req), req.body);
      res.status(201).json({ data });
    }),
  );

  router.post(
    '/pods/:id/release-billing',
    requireAnyPageAction(['log-pod', 'customer-receipts'], 'approve'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await logisticsService.releasePodBilling(callerOf(req), req.params.id!);
      res.json({ data });
    }),
  );

  router.get(
    '/containers',
    requireAnyPageAction(['container-track'], 'view'),
    asyncHandler(async (_req: Request, res: Response) => {
      const data = await logisticsService.listContainers();
      res.json({ data });
    }),
  );

  router.post(
    '/containers',
    requireAnyPageAction(['container-track'], 'add'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await logisticsService.createContainer(req.body);
      res.status(201).json({ data });
    }),
  );

  router.post(
    '/containers/:id/movements',
    requireAnyPageAction(['container-track'], 'edit'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await logisticsService.recordContainerMovement(callerOf(req), req.params.id!, req.body);
      res.status(201).json({ data });
    }),
  );

  // ========================================================================= GATE
  router.get(
    '/gate-passes',
    requireAnyPageAction(['gate-in', 'gate-out', 'gate-return', 'gate-nonreturn'], 'view'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await gateService.listPasses(callerOf(req), {
        direction: typeof req.query.direction === 'string' ? req.query.direction : undefined,
        passType: typeof req.query.passType === 'string' ? req.query.passType : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
      });
      res.json({ data });
    }),
  );

  router.post(
    '/gate-passes',
    requireAnyPageAction(['gate-in', 'gate-out', 'gate-return', 'gate-nonreturn'], 'add'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await gateService.createPass(callerOf(req), req.body);
      res.status(201).json({ data });
    }),
  );

  router.get(
    '/gate-passes/:id',
    requireAnyPageAction(['gate-in', 'gate-out', 'gate-return', 'gate-nonreturn'], 'view'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await gateService.getPass(req.params.id!);
      res.json({ data });
    }),
  );

  router.post(
    '/gate-passes/:id/approve',
    requireAnyPageAction(['gate-out', 'gate-return', 'gate-nonreturn', 'gate-in'], 'approve'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await gateService.approvePass(callerOf(req), req.params.id!);
      res.json({ data });
    }),
  );

  router.post(
    '/gate-passes/:id/enter',
    requireAnyPageAction(['gate-in', 'gate-out', 'gate-return'], 'edit'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await gateService.enterPass(callerOf(req), req.params.id!, req.body?.weighInKg);
      res.json({ data });
    }),
  );

  router.post(
    '/gate-passes/:id/weigh',
    requireAnyPageAction(['gate-in', 'gate-out'], 'edit'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await gateService.weighPass(req.params.id!, Number(req.body.weighOutKg));
      res.json({ data });
    }),
  );

  router.post(
    '/gate-passes/:id/exit',
    requireAnyPageAction(['gate-out', 'gate-in', 'gate-return', 'gate-nonreturn'], 'edit'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await gateService.exitPass(callerOf(req), req.params.id!);
      res.json({ data });
    }),
  );

  router.post(
    '/gate-passes/:id/returns',
    requireAnyPageAction(['gate-return', 'gate-in'], 'edit'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await gateService.recordReturn(callerOf(req), req.params.id!, req.body.returns);
      res.json({ data });
    }),
  );

  router.get(
    '/gate-passes/:id/print',
    requireAnyPageAction(['gate-in', 'gate-out', 'gate-return', 'gate-nonreturn'], 'view'),
    asyncHandler(async (req: Request, res: Response) => {
      const pdfBuf = await gateService.printChallanPdf(callerOf(req), req.params.id!);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="challan-${req.params.id}.pdf"`);
      res.send(pdfBuf);
    }),
  );

  router.get(
    '/gate/open-pos',
    requireAnyPageAction(['gate-in'], 'view'),
    asyncHandler(async (req: Request, res: Response) => {
      const supplierId = String(req.query.supplier || '');
      if (!/^[0-9a-f-]{36}$/i.test(supplierId)) throw Errors.validation({ supplier: 'Choose a supplier.' });
      const data = await gateService.getOpenPosForSupplier(callerOf(req), supplierId);
      res.json({ data });
    }),
  );

  router.get(
    '/gate/pending-dispatch',
    requireAnyPageAction(['gate-out'], 'view'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await gateService.getPendingDispatchLines(callerOf(req));
      res.json({ data });
    }),
  );

  router.get(
    '/gate/overdue-returnables',
    requireAnyPageAction(['gate-return', 'gate-out'], 'view'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await gateService.getOverdueReturnables(callerOf(req));
      res.json({ data });
    }),
  );

  // ========================================================================= DMS
  router.get(
    '/dms/folders',
    requireAnyPageAction(['dms-folders', 'dms-docs', 'dms-search', 'dms-versions', 'dms-permissions', 'dms-tags'], 'view'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await dmsService.listFolders(callerOf(req));
      res.json({ data });
    }),
  );

  router.post(
    '/dms/folders',
    requireAnyPageAction(['dms-folders', 'dms-docs'], 'add'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await dmsService.createFolder(callerOf(req), req.body);
      res.status(201).json({ data });
    }),
  );

  router.delete(
    '/dms/folders/:id',
    requireAnyPageAction(['dms-folders'], 'delete'),
    asyncHandler(async (req: Request, res: Response) => {
      await dmsService.deleteFolder(callerOf(req), req.params.id!);
      res.json({ data: { deleted: true } });
    }),
  );

  router.post(
    '/dms/folders/:id/acl',
    requireAnyPageAction(['dms-permissions'], 'edit'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await dmsService.grantFolderAcl(callerOf(req), req.params.id!, req.body);
      res.status(201).json({ data });
    }),
  );

  router.get(
    '/dms/search',
    requireAnyPageAction(['dms-search', 'dms-docs', 'dms-folders', 'dms-versions'], 'view'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await dmsService.searchDocuments(callerOf(req), {
        q: typeof req.query.q === 'string' ? req.query.q : '',
        folderId: typeof req.query.folderId === 'string' ? req.query.folderId : undefined,
        tagCode: typeof req.query.tag === 'string' ? req.query.tag : undefined,
        page: req.query.page ? Number(req.query.page) : 1,
        size: req.query.size ? Number(req.query.size) : 25,
      });
      res.json({ data: data.items, meta: { total: data.total } });
    }),
  );

  router.post(
    '/dms/documents',
    requireAnyPageAction(['dms-docs', 'dms-folders'], 'add'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await dmsService.createDocument(callerOf(req), req.body);
      res.status(201).json({ data });
    }),
  );

  router.post(
    '/dms/documents/:id/checkout',
    requireAnyPageAction(['dms-versions', 'dms-docs'], 'edit'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await dmsService.checkoutDocument(callerOf(req), req.params.id!);
      res.json({ data });
    }),
  );

  router.post(
    '/dms/documents/:id/checkin',
    requireAnyPageAction(['dms-versions', 'dms-docs'], 'edit'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await dmsService.checkinDocument(callerOf(req), req.params.id!, req.body);
      res.json({ data });
    }),
  );

  router.post(
    '/dms/documents/:id/rollback',
    requireAnyPageAction(['dms-versions'], 'edit'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await dmsService.rollbackVersion(callerOf(req), req.params.id!, Number(req.body.versionNo));
      res.json({ data });
    }),
  );

  router.post(
    '/dms/documents/:id/hold',
    requireAnyPageAction(['dms-docs'], 'approve'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await dmsService.setLegalHold(callerOf(req), req.params.id!, Boolean(req.body.legalHold), req.body.reason);
      res.json({ data });
    }),
  );

  router.post(
    '/dms/documents/:id/share',
    requireAnyPageAction(['dms-docs', 'dms-permissions'], 'edit'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await dmsService.createShareLink(callerOf(req), req.params.id!, req.body);
      res.status(201).json({ data });
    }),
  );

  router.get(
    '/dms/tags',
    requireAnyPageAction(['dms-tags', 'dms-docs', 'dms-search'], 'view'),
    asyncHandler(async (_req: Request, res: Response) => {
      const rows = await query(prisma, `SELECT * FROM dms_tags ORDER BY name ASC`);
      res.json({ data: rows.map(norm) });
    }),
  );

  router.get(
    '/dms/dispositions',
    requireAnyPageAction(['dms-docs', 'dms-permissions'], 'view'),
    asyncHandler(async (_req: Request, res: Response) => {
      const rows = await query(
        prisma,
        `SELECT disp.*, d.doc_code, d.title FROM dms_dispositions disp JOIN dms_documents d ON d.id = disp.document_id ORDER BY disp.created_at DESC`,
      );
      res.json({ data: rows.map(norm) });
    }),
  );

  router.post(
    '/dms/dispositions/:id/approve',
    requireAnyPageAction(['dms-docs'], 'approve'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await dmsService.approveAndDestroyDocument(callerOf(req), req.params.id!);
      res.json({ data });
    }),
  );

  // V40 tab views of the WMS, Logistics / Fleet / Gate and Assets pages (GET /fam/v40/:pageId)
  mountFamV40(router);

  return router;
}

