// apps/api/src/modules/bi/routes.ts
// Phase 19 Router: Dashboards, BI, Global Search, AI Copilot & Forecasts, Automation, Webhooks, Comm & Payment Links
import { integrationService } from '../integrations/service';
import { Router } from 'express';
import type { Request, Response } from 'express';
import { authenticate, requirePasswordChanged } from '../../core/auth/authenticate';
import { resolveContext } from '../../core/context/resolve-context';
import { asyncHandler } from '../../core/http/async-handler';
import { registerJobHandler, QUEUES } from '../../core/jobs';
import { callerOf } from '../inventory/routes-shared';
import { canOnAny, requireAnyPageAction } from '../../core/rbac/guards';
import { AppError, Errors } from '../../core/http/errors';
import { prisma } from '../../core/db/prisma';
import { query, norm } from '../procurement/core';
import { biService } from './bi-service';
import { aiService } from './ai-service';
import { automationCommService, AUTOMATION_EVENTS } from './automation-comm-service';
import { getAnalytics, getAiOverview, getLibrary } from './analytics-service';

registerJobHandler(QUEUES.biKpiRefresh, async () => {
  // Periodic snapshot computation handled per unit/dept
});
registerJobHandler(QUEUES.biScheduleRun, async () => {});
registerJobHandler(QUEUES.searchUpsert, async () => {});
registerJobHandler(QUEUES.aiInsightsScan, async () => {});
registerJobHandler(QUEUES.webhooksRetry, async () => {
  await integrationService.deliverDue();
});

/** The provider's shared secret. The built-in value exists only for the test run: a live server without one refuses. */
function webhookSecret(name: string, testValue: string): string {
  const value = process.env[name] || (process.env.NODE_ENV === 'test' ? testValue : '');
  if (!value) throw new AppError(503, 'FEATURE_DISABLED', 'This webhook is not set up on the server.');
  return value;
}

/** A copilot conversation belongs to the person who started it. */
async function assertOwnConversation(userId: string, id: string): Promise<void> {
  const mine = await query(prisma, `SELECT 1 FROM ai_conversations WHERE id = $1::uuid AND user_id = $2::uuid`, id, userId);
  if (!mine[0]) throw Errors.notFound('Conversation not found.');
}

export function createPhase19Router(): Router {
  const router = Router();

  // ------------------------------------------------------------------------- Unauthenticated Signature-Verified Inbound Webhooks
  router.get('/inbound/meta', (req: Request, res: Response) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    if (mode === 'subscribe' && token === webhookSecret('META_VERIFY_TOKEN', 'sawant-meta-verify')) {
      res.status(200).send(challenge);
      return;
    }
    res.status(403).send('Forbidden');
  });

  router.post(
    '/inbound/meta',
    asyncHandler(async (req: Request, res: Response) => {
      const sig = String(req.headers['x-hub-signature-256'] || '');
      const secret = webhookSecret('META_APP_SECRET', 'test-meta-secret');
      const data = await automationCommService.handleInboundMeta(JSON.stringify(req.body), sig, secret);
      res.json({ data });
    }),
  );

  router.post(
    '/inbound/razorpay',
    asyncHandler(async (req: Request, res: Response) => {
      const sig = String(req.headers['x-razorpay-signature'] || '');
      const secret = webhookSecret('RAZORPAY_WEBHOOK_SECRET', 'test-razorpay-secret');
      const data = await automationCommService.handleInboundRazorpay(JSON.stringify(req.body), sig, secret);
      res.json({ data });
    }),
  );

  // Authenticated middleware pipeline scoped to Phase 19 endpoints
  const PHASE19_PREFIXES = [
    '/dashboards',
    '/command-center',
    '/kpis',
    '/bi',
    '/search',
    '/ai',
    '/automation',
    '/webhooks',
    '/comm',
    '/payment-links',
  ];
  router.use(PHASE19_PREFIXES, authenticate, requirePasswordChanged, resolveContext);

  // ========================================================================= DASHBOARDS & KPIs
  router.get(
    '/dashboards/department/:dept',
    asyncHandler(async (req: Request, res: Response) => {
      // your own department's board, or (managers above department level and BI users) any department's
      const caller = callerOf(req);
      const wanted = String(req.params.dept ?? '').toLowerCase();
      const own = caller.auth.departments.some((d) => d.toLowerCase() === wanted);
      if (!own && caller.auth.level < 70 && !(await canOnAny(caller.auth, ['bi-dashboards'], 'view'))) throw Errors.forbidden();
      const data = await biService.getDepartmentDashboard(callerOf(req), req.params.dept!);
      res.json({ data });
    }),
  );

  router.get(
    '/command-center',
    requireAnyPageAction(['command-center', 'bi-dashboards'], 'view'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await biService.getCommandCenter(callerOf(req));
      res.json({ data });
    }),
  );

  router.get(
    '/kpis/:code',
    requireAnyPageAction(['command-center', 'bi-dashboards', 'my-dashboard'], 'view'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await biService.computeKpiValue(callerOf(req), req.params.code!);
      res.json({ data });
    }),
  );

  // ========================================================================= BI REPORTS & DATASETS
  router.get(
    '/bi/datasets',
    asyncHandler(async (_req: Request, res: Response) => {
      const data = await biService.listDatasets();
      res.json({ data });
    }),
  );

  router.post(
    '/bi/query',
    asyncHandler(async (req: Request, res: Response) => {
      const data = await biService.queryDataset(callerOf(req), req.body);
      res.json({ data });
    }),
  );

  router.get(
    '/bi/reports',
    asyncHandler(async (req: Request, res: Response) => {
      const data = await biService.listReports(callerOf(req));
      res.json({ data });
    }),
  );

  router.post(
    '/bi/reports',
    requireAnyPageAction(['bi-builder', 'bi-reports'], 'add'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await biService.createReport(callerOf(req), req.body);
      res.status(201).json({ data });
    }),
  );

  router.post(
    '/bi/reports/:id/run',
    asyncHandler(async (req: Request, res: Response) => {
      const data = await biService.runReport(callerOf(req), req.params.id!);
      res.json({ data });
    }),
  );

  router.get(
    '/bi/schedules',
    requireAnyPageAction(['bi-scheduler'], 'view'),
    asyncHandler(async (_req: Request, res: Response) => {
      const rows = await query(
        prisma,
        `SELECT rs.*, rd.name AS report_name FROM report_schedules rs JOIN report_definitions rd ON rd.id = rs.report_id ORDER BY rs.created_at DESC`,
      );
      res.json({ data: rows.map(norm) });
    }),
  );

  router.post(
    '/bi/schedules',
    requireAnyPageAction(['bi-scheduler'], 'add'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await biService.createSchedule(callerOf(req), req.body);
      res.status(201).json({ data });
    }),
  );

  // Read-only analytics for the BI dashboards (sales, purchase, inventory, finance, branch, profit), the BI library and the AI overview
  router.get(
    '/bi/analytics/:kind',
    asyncHandler(async (req: Request, res: Response) => {
      const data = await getAnalytics(callerOf(req), req.params.kind!);
      res.json({ data });
    }),
  );

  router.get(
    '/bi/library',
    asyncHandler(async (req: Request, res: Response) => {
      const data = await getLibrary(callerOf(req));
      res.json({ data });
    }),
  );

  router.get(
    '/ai/overview',
    asyncHandler(async (req: Request, res: Response) => {
      const data = await getAiOverview(callerOf(req));
      res.json({ data });
    }),
  );

  // ========================================================================= GLOBAL SEARCH
  router.get(
    '/search',
    asyncHandler(async (req: Request, res: Response) => {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const types =
        typeof req.query.types === 'string' && req.query.types.length > 0
          ? req.query.types.split(',')
          : undefined;
      const data = await biService.globalSearch(callerOf(req), q, types);
      res.json({ data });
    }),
  );

  // ========================================================================= AI COPILOT & FORECASTING
  router.get(
    '/ai/settings',
    requireAnyPageAction(['ai-copilot', 'ai-executive'], 'view'),
    asyncHandler(async (_req: Request, res: Response) => {
      const data = await aiService.getSettings();
      res.json({ data });
    }),
  );

  router.put(
    '/ai/settings',
    requireAnyPageAction(['ai-copilot'], 'controls'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await aiService.updateSettings(callerOf(req), req.body);
      res.json({ data });
    }),
  );

  router.get(
    '/ai/usage',
    requireAnyPageAction(['ai-copilot', 'ai-executive'], 'view'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await aiService.getUsageToday(callerOf(req).auth.userId);
      res.json({ data });
    }),
  );

  router.post(
    '/ai/conversations',
    requireAnyPageAction(['ai-copilot'], 'view'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await aiService.createConversation(callerOf(req), req.body?.title, req.body?.modulePageId);
      res.status(201).json({ data });
    }),
  );

  router.get(
    '/ai/conversations/:id',
    requireAnyPageAction(['ai-copilot'], 'view'),
    asyncHandler(async (req: Request, res: Response) => {
      await assertOwnConversation(callerOf(req).auth.userId, String(req.params.id));
      const messages = await query(
        prisma,
        `SELECT * FROM ai_messages WHERE conversation_id = $1::uuid ORDER BY created_at ASC`,
        req.params.id,
      );
      res.json({ data: messages.map(norm) });
    }),
  );

  router.post(
    '/ai/conversations/:id/messages',
    requireAnyPageAction(['ai-copilot'], 'view'),
    asyncHandler(async (req: Request, res: Response) => {
      await assertOwnConversation(callerOf(req).auth.userId, String(req.params.id));
      const data = await aiService.executeCopilotQuestion(
        callerOf(req),
        req.params.id!,
        String(req.body.content || ''),
        { datasetHint: req.body?.datasetHint },
      );
      res.status(201).json({ data });
    }),
  );

  router.get(
    '/ai/insights',
    requireAnyPageAction(['ai-insights', 'ai-executive'], 'view'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await aiService.listInsights(callerOf(req));
      res.json({ data });
    }),
  );

  router.post(
    '/ai/forecasts/run',
    requireAnyPageAction(['ai-demand', 'ai-insights'], 'add'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await aiService.runForecast(callerOf(req), req.body);
      res.json({ data });
    }),
  );

  router.post(
    '/ai/what-if',
    requireAnyPageAction(['ai-executive'], 'view'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = aiService.whatIfSimulation(req.body);
      res.json({ data });
    }),
  );

  // ========================================================================= AUTOMATION & JOBS
  router.get('/automation/events', requireAnyPageAction(['auto-rules', 'auto-workflows'], 'view'), (_req: Request, res: Response) => {
    res.json({ data: AUTOMATION_EVENTS });
  });

  router.get(
    '/automation/rules',
    requireAnyPageAction(['auto-rules', 'auto-workflows'], 'view'),
    asyncHandler(async (_req: Request, res: Response) => {
      const data = await automationCommService.listRules();
      res.json({ data });
    }),
  );

  router.post(
    '/automation/rules',
    requireAnyPageAction(['auto-rules', 'auto-workflows'], 'add'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await automationCommService.createRule(callerOf(req), req.body);
      res.status(201).json({ data });
    }),
  );

  router.post(
    '/automation/rules/:id/activate',
    requireAnyPageAction(['auto-rules', 'auto-workflows'], 'approve'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await automationCommService.activateRule(callerOf(req), req.params.id!, req.body);
      res.json({ data });
    }),
  );

  router.get(
    '/automation/runs',
    requireAnyPageAction(['auto-rules', 'auto-workflows', 'auto-jobs'], 'view'),
    asyncHandler(async (_req: Request, res: Response) => {
      const rows = await query(
        prisma,
        `SELECT ar.*, r.name AS rule_name FROM automation_runs ar JOIN automation_rules r ON r.id = ar.rule_id ORDER BY ar.started_at DESC LIMIT 50`,
      );
      res.json({ data: rows.map(norm) });
    }),
  );

  router.get(
    '/automation/jobs',
    requireAnyPageAction(['auto-jobs'], 'view'),
    asyncHandler(async (_req: Request, res: Response) => {
      const rows = await query(
        prisma,
        `SELECT id, name, state, created_on, completed_on, retry_count FROM pgboss.job ORDER BY created_on DESC LIMIT 50`,
      ).catch(() => []);
      res.json({ data: rows.map(norm) });
    }),
  );

  // ========================================================================= WEBHOOKS & COMM
  router.get(
    '/webhooks/endpoints',
    requireAnyPageAction(['auto-webhooks'], 'view'),
    asyncHandler(async (_req: Request, res: Response) => {
      const data = await automationCommService.listWebhooks();
      res.json({ data });
    }),
  );

  router.post(
    '/webhooks/endpoints',
    requireAnyPageAction(['auto-webhooks'], 'add'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await automationCommService.createWebhookEndpoint(callerOf(req), req.body);
      res.status(201).json({ data });
    }),
  );

  router.post(
    '/webhooks/endpoints/:id/rotate-secret',
    requireAnyPageAction(['auto-webhooks'], 'edit'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await automationCommService.rotateWebhookSecret(callerOf(req), req.params.id!);
      res.json({ data });
    }),
  );

  router.get(
    '/webhooks/deliveries',
    requireAnyPageAction(['auto-webhooks'], 'view'),
    asyncHandler(async (_req: Request, res: Response) => {
      const rows = await query(
        prisma,
        `SELECT wd.*, we.name AS endpoint_name FROM webhook_deliveries wd JOIN webhook_endpoints we ON we.id = wd.endpoint_id ORDER BY wd.created_at DESC LIMIT 50`,
      );
      res.json({ data: rows.map(norm) });
    }),
  );

  router.get(
    '/comm/templates',
    requireAnyPageAction(['comm-templates'], 'view'),
    asyncHandler(async (_req: Request, res: Response) => {
      const rows = await query(prisma, `SELECT * FROM message_templates ORDER BY created_at DESC`);
      res.json({ data: rows.map(norm) });
    }),
  );

  router.post(
    '/comm/templates',
    requireAnyPageAction(['comm-templates'], 'add'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await automationCommService.createTemplate(req.body);
      res.status(201).json({ data });
    }),
  );

  router.get(
    '/comm/consents',
    requireAnyPageAction(['comm-whatsapp', 'comm-sms', 'comm-email'], 'view'),
    asyncHandler(async (_req: Request, res: Response) => {
      const rows = await query(prisma, `SELECT * FROM contact_consents ORDER BY consented_at DESC`);
      res.json({ data: rows.map(norm) });
    }),
  );

  router.post(
    '/comm/consents',
    requireAnyPageAction(['comm-whatsapp', 'comm-sms', 'comm-email'], 'edit'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await automationCommService.upsertConsent(req.body);
      res.status(201).json({ data });
    }),
  );

  router.get(
    '/comm/messages',
    requireAnyPageAction(['comm-logs'], 'view'),
    asyncHandler(async (_req: Request, res: Response) => {
      const rows = await query(prisma, `SELECT * FROM outbound_messages ORDER BY created_at DESC LIMIT 100`);
      res.json({ data: rows.map(norm) });
    }),
  );

  router.post(
    '/comm/send',
    requireAnyPageAction(['comm-whatsapp', 'comm-sms', 'comm-email'], 'add'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await automationCommService.sendMessage(callerOf(req), req.body);
      res.status(201).json({ data });
    }),
  );

  router.get(
    '/payment-links',
    requireAnyPageAction(['comm-payment'], 'view'),
    asyncHandler(async (_req: Request, res: Response) => {
      const rows = await query(prisma, `SELECT * FROM payment_links ORDER BY created_at DESC LIMIT 50`);
      res.json({ data: rows.map(norm) });
    }),
  );

  router.post(
    '/payment-links',
    requireAnyPageAction(['comm-payment'], 'add'),
    asyncHandler(async (req: Request, res: Response) => {
      const data = await automationCommService.createPaymentLink(callerOf(req), req.body);
      res.status(201).json({ data });
    }),
  );

  return router;
}

