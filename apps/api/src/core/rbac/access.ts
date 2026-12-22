// THE access decision (docs/phases/PHASE-02.md §5): can(user, pageId, action),
// scopeFor(user, pageId) and explain(user, pageId).
// Pure decide() function, 12 actions, 4 scopes, explicit-deny-wins.
// Cached for 60 s per user profile; cache invalidated on any permission-related write.
import type { RequestHandler } from 'express';
import { prisma } from '../db/prisma';
import type { Db } from '../db/prisma';
import { asyncHandler } from '../http/async-handler';
import { onAccessCacheInvalidated } from './cache-bus';
import { Errors } from '../http/errors';
import { ADMIN_FAMILY, pageInfo, registry } from '../registry';
import { TYPED_PAGES } from '../../engine/kinds';
import {
  ACTIONS,
  ALLOW_FLAG_FOR,
  DEFAULT_RESOURCE,
  familyResource,
  isQualityAdmin,
  noActions,
  pageResource,
  QUALITY_FAMILY,
} from './permission-model';
import type { Action, ActionFlags, Scope } from './permission-model';
import { ADMIN_LEVEL, LEGACY_LEVELS, SUPER_USER_LEVEL } from './role-rules';

export interface AccessUser {
  id: string;
  roleId: string;
  roleCode: string;
  level: number;
  allUnits: boolean;
  departments: string[]; // [home, ...extra]
}

export interface ControlFlags {
  enabled: boolean;
  allowAdd: boolean;
  allowEdit: boolean;
  allowDelete: boolean;
  allowExport: boolean;
}

/** A stored row. On family/page rows null means "inherit from the next less specific row". */
export type PermissionRow = { [A in Action]: boolean | null } & { scope: Scope | null };

/** The resolved cells for one page: each action and the scope resolved independently. */
export interface ResolvedPermission {
  actions: ActionFlags;
  scope: Scope;
  hasRow: boolean;
  denySources: Partial<Record<Action, string>>;
  allowSources: Partial<Record<Action, string>>;
  scopeSource?: string;
}

export interface AccessData {
  controls: ReadonlyMap<string, ControlFlags>;
  rows: ReadonlyMap<string, PermissionRow>;
  departmentFamilies: ReadonlySet<string>;
  roleVersion: number;
  unitIds: string;
}

export interface PageAccess {
  actions: ActionFlags;
  scope: Scope;
  reasons: string[];
}

/** Pages whose Delete is granted only by the page's own permission cell, never by a role default or family row. */
export const PAGE_ROW_ONLY_DELETE: ReadonlySet<string> = new Set(['sales-drawings']);

/** Assets and Logistics have their own Inbox / Work Center pages; their staff belong to the Maintenance and Warehouse departments. */
const DEPT_PAGE_ALIAS: Readonly<Record<string, string>> = { assets: 'maintenance', logistics: 'warehouse', hrms: 'hr', accounts: 'finance' };

/** Pages every department works with although their family is not one of the department's: the role's own rights still apply. */
const EVERY_DEPARTMENT_PAGES: ReadonlySet<string> = new Set(['dept-mail']);

/**
 * Page -> family -> "*", per cell.
 * Explicit deny wins: if page row OR family row has false, false wins.
 * Otherwise, if either has true, true wins.
 * Otherwise use the "*" row value.
 */
export function resolvePermission(
  pageId: string,
  family: string,
  rows: ReadonlyMap<string, PermissionRow>,
): ResolvedPermission {
  const pageRow = rows.get(pageResource(pageId));
  const familyRow = rows.get(familyResource(family));
  const defaultRow = rows.get(DEFAULT_RESOURCE);

  const actions = noActions();
  const denySources: Partial<Record<Action, string>> = {};
  const allowSources: Partial<Record<Action, string>> = {};

  for (const action of ACTIONS) {
    // Customer Drawing Master: Delete is a separate permission ("CDM - Can Delete Drawing Record"). A role default or a whole
    // family row never grants it; only the page's own Delete cell in Administration > Roles & Permissions does.
    if (action === 'delete' && PAGE_ROW_ONLY_DELETE.has(pageId)) {
      actions[action] = pageRow?.[action] === true;
      if (actions[action]) allowSources[action] = `Allowed by page row '${pageId}'`;
      else denySources[action] = `Delete on '${pageId}' needs its own permission (Roles & Permissions)`;
      continue;
    }
    if (pageRow && pageRow[action] === false) {
      actions[action] = false;
      denySources[action] = `Denied by page row '${pageId}'`;
    } else if (familyRow && familyRow[action] === false) {
      actions[action] = false;
      denySources[action] = `Denied by family row '${family}'`;
    } else if (pageRow && pageRow[action] === true) {
      actions[action] = true;
      allowSources[action] = `Allowed by page row '${pageId}'`;
    } else if (familyRow && familyRow[action] === true) {
      actions[action] = true;
      allowSources[action] = `Allowed by family row '${family}'`;
    } else if (defaultRow && defaultRow[action] !== null) {
      actions[action] = defaultRow[action] ?? false;
      if (defaultRow[action]) {
        allowSources[action] = 'Allowed by role default (*)';
      } else {
        denySources[action] = 'Denied by role default (*)';
      }
    } else {
      actions[action] = false;
      denySources[action] = 'No permission row defined';
    }
  }

  let scope: Scope = 'OWN';
  let scopeSource = 'Default scope (OWN)';
  if (pageRow && pageRow.scope !== null) {
    scope = pageRow.scope;
    scopeSource = `Scope from page row '${pageId}'`;
  } else if (familyRow && familyRow.scope !== null) {
    scope = familyRow.scope;
    scopeSource = `Scope from family row '${family}'`;
  } else if (defaultRow && defaultRow.scope !== null) {
    scope = defaultRow.scope;
    scopeSource = 'Scope from role default (*)';
  }

  const hasRow = Boolean(pageRow || familyRow || defaultRow);
  return { actions, scope, hasRow, denySources, allowSources, scopeSource };
}

function normalizeUser(u: any): AccessUser {
  if (u && typeof u.level === 'number' && Array.isArray(u.departments)) {
    return u as AccessUser;
  }
  const roleCode = u?.roleCode || u?.role || 'EMPLOYEE';
  const level = typeof u?.level === 'number' ? u.level : (LEGACY_LEVELS[roleCode] ?? 10);
  const departments = Array.isArray(u?.departments)
    ? u.departments
    : u?.department
      ? [u.department]
      : [];
  return {
    id: u?.id ?? 'unknown',
    roleId: u?.roleId ?? '',
    roleCode,
    level,
    allUnits: u?.allUnits ?? (level >= ADMIN_LEVEL),
    departments,
  };
}

export function decideScope(user: AccessUser, pageId: string, data: AccessData): Scope {
  const u = normalizeUser(user);
  if (u.level >= SUPER_USER_LEVEL) return 'ALL';
  const page = pageInfo(pageId);
  if (!page) return 'OWN';
  if (page.family === QUALITY_FAMILY && isQualityAdmin(u)) return 'ALL';
  return resolvePermission(pageId, page.family, data.rows).scope;
}

/**
 * §5.2 Access decision, step by step:
 * 1. Unknown page -> false.
 * 2. Module control missing or disabled -> false. Only SUPER_USER keeps controls.
 * 3. allow_* switches veto everyone, Super User included.
 * 4. SUPER_USER -> true.
 * 5. Administration family and role level below 95 -> false (hard rule).
 * 6. Resolve cell: explicit deny wins.
 * 7. Scope = most specific non-null scope (page -> family -> *).
 * 8. Department gate: if scope is OWN or DEPARTMENT, family must be in combined department_families.
 *    UNIT and ALL skip this gate.
 * 9. controls action needs level >= 95.
 */
export function decide(
  user: AccessUser,
  pageId: string,
  action: Action,
  data: AccessData,
): boolean {
  const u = normalizeUser(user);
  // 1. Unknown page.
  const page = pageInfo(pageId);
  if (!page) return false;

  const isKitTestPage = process.env.KIT_ALLOW_TEST_PAGES === 'true' && pageId.startsWith('kit-');

  // 2. Disabled module: hidden from everyone; SUPER_USER keeps only controls.
  const isInboxPage = page.family === 'Department Inboxes' || pageId.startsWith('dept-inbox-') || pageId.startsWith('dept-work-') || pageId === 'dms-movement-center';
  const control =
    data.controls.get(pageId) ??
    (isKitTestPage || isInboxPage
      ? { enabled: true, allowAdd: true, allowEdit: true, allowDelete: true, allowExport: true }
      : undefined);
  if (!control || !control.enabled) {
    return u.level >= SUPER_USER_LEVEL && action === 'controls';
  }

  // 3. allow_* switches veto everyone, Super User included.
  const flag = ALLOW_FLAG_FOR[action];
  if (flag && !control[flag]) return false;

  // 4. SUPER_USER (level 99) -> true.
  if (u.level >= SUPER_USER_LEVEL) return true;

  // 4b. Management Representative and Quality Head: every action on every Quality / QMS page (switches above still apply).
  if (page.family === QUALITY_FAMILY && isQualityAdmin(u)) return true;

  // 5. Administration family hard rule: role level below 95 -> false.
  if (page.family === ADMIN_FAMILY && u.level < ADMIN_LEVEL) return false;

  // 5b. Cross-department movements: only for Administrator and Super User
  if ((pageId === 'dept-movement-inbox' || pageId === 'dept-work') && u.level < ADMIN_LEVEL) {
    return false;
  }

  // 5c. Specific department mailbox and work center: only for members of that department or Administrator
  const deptPageMatch = pageId.match(/^dept-(?:inbox|work)-([a-z0-9_-]+)$/);
  if (deptPageMatch && u.level < ADMIN_LEVEL) {
    const rawSlug = deptPageMatch[1]!.toLowerCase().replace(/[^a-z0-9]/g, '');
    const pageDeptSlug = DEPT_PAGE_ALIAS[rawSlug] ?? rawSlug;
    const userDepts = user.departments.map((d) => d.toLowerCase().replace(/[^a-z0-9]/g, ''));
    const matches = userDepts.some((d) => d.includes(pageDeptSlug) || pageDeptSlug.includes(d));
    if (!matches) return false;
  }

  // 5d. Department Inboxes: allowed for administrator and matching department members
  if (isInboxPage) {
    return action === 'view' || action === 'add' || action === 'edit';
  }

  // 6 & 7. Resolve permission cells and scope.
  const row = resolvePermission(pageId, page.family, data.rows);
  if (!row.hasRow) return false;

  // 8. Department gate: skipped for UNIT, ALL, and kit test pages.
  if (row.scope === 'OWN' || row.scope === 'DEPARTMENT') {
    if (!isKitTestPage && !EVERY_DEPARTMENT_PAGES.has(pageId) && !data.departmentFamilies.has(page.family)) {
      return false;
    }
  }

  // 9. Role cell must be true.
  if (!row.actions[action]) return false;

  // 10. controls action needs level >= 95.
  if (action === 'controls' && user.level < ADMIN_LEVEL) return false;

  return true;
}

/**
 * §5.7 Effective access explanation for a page.
 * Returns { actions, scope, reasons[] }.
 */
export function explain(
  user: AccessUser,
  pageId: string,
  data: AccessData,
): { actions: ActionFlags; scope: Scope; reasons: string[] } {
  const page = pageInfo(pageId);
  if (!page) {
    return { actions: noActions(), scope: 'OWN', reasons: ['Unknown page.'] };
  }

  const isKitTestPage = process.env.KIT_ALLOW_TEST_PAGES === 'true' && pageId.startsWith('kit-');
  const isInboxPage = page.family === 'Department Inboxes' || pageId.startsWith('dept-inbox-') || pageId.startsWith('dept-work-') || pageId === 'dms-movement-center';
  const control =
    data.controls.get(pageId) ??
    (isKitTestPage || isInboxPage
      ? { enabled: true, allowAdd: true, allowEdit: true, allowDelete: true, allowExport: true }
      : undefined);

  const actions = noActions();
  const reasons: string[] = [];

  const resolved = resolvePermission(pageId, page.family, data.rows);
  const u = normalizeUser(user);
  const qualityAdmin = page.family === QUALITY_FAMILY && isQualityAdmin(u);
  const effectiveScope = u.level >= SUPER_USER_LEVEL || qualityAdmin ? 'ALL' : resolved.scope;

  for (const action of ACTIONS) {
    if (!control || !control.enabled) {
      if (u.level >= SUPER_USER_LEVEL && action === 'controls') {
        actions[action] = true;
        reasons.push(`${action}: Allowed because Super User can re-enable disabled module`);
      } else {
        actions[action] = false;
        reasons.push(`${action}: Module disabled in System Control Center`);
      }
      continue;
    }

    const flag = ALLOW_FLAG_FOR[action];
    if (flag && !control[flag]) {
      actions[action] = false;
      reasons.push(`${action}: Switch ${flag} is disabled in System Control Center`);
      continue;
    }

    if (u.level >= SUPER_USER_LEVEL) {
      actions[action] = true;
      reasons.push(`${action}: Super User full access`);
      continue;
    }

    if (qualityAdmin) {
      actions[action] = true;
      reasons.push(`${action}: Management Representative / Quality Head full access to Quality`);
      continue;
    }

    if (page.family === ADMIN_FAMILY && u.level < ADMIN_LEVEL) {
      actions[action] = false;
      reasons.push(`${action}: Administration pages are only for Administrator and Super User`);
      continue;
    }

    // Cross-department movements and generic department inbox: only for Administrator and Super User
    if ((pageId === 'dept-movement-inbox' || pageId === 'dept-inbox' || pageId === 'dept-work') && u.level < ADMIN_LEVEL) {
      actions[action] = false;
      reasons.push(`${action}: Cross-department movement inbox is restricted to Administrator and Super User`);
      continue;
    }

    // Specific department mailbox and work center: only for members of that department or Administrator
    const deptPageMatch = pageId.match(/^dept-(?:inbox|work)-([a-z0-9_-]+)$/);
    if (deptPageMatch && u.level < ADMIN_LEVEL) {
      const rawSlug = deptPageMatch[1]!.toLowerCase().replace(/[^a-z0-9]/g, '');
    const pageDeptSlug = DEPT_PAGE_ALIAS[rawSlug] ?? rawSlug;
      const userDepts = user.departments.map((d) => d.toLowerCase().replace(/[^a-z0-9]/g, ''));
      const isMember = userDepts.includes(pageDeptSlug);
      if (!isMember) {
        actions[action] = false;
        reasons.push(`${action}: Department page is restricted to members of ${deptPageMatch[1]}`);
        continue;
      }
    }

    if (isInboxPage) {
      actions[action] = action === 'view' || action === 'add' || action === 'edit';
      reasons.push(`${action}: Department Inbox default access`);
      continue;
    }

    if (!resolved.hasRow) {
      actions[action] = false;
      reasons.push(`${action}: No permission row found for role`);
      continue;
    }

    if (effectiveScope === 'OWN' || effectiveScope === 'DEPARTMENT') {
      if (!isKitTestPage && !EVERY_DEPARTMENT_PAGES.has(pageId) && !data.departmentFamilies.has(page.family)) {
        actions[action] = false;
        const deptList = user.departments.length > 0 ? user.departments.join(', ') : 'None';
        reasons.push(`${action}: Family not in departments ${deptList}`);
        continue;
      }
    }

    if (!resolved.actions[action]) {
      actions[action] = false;
      reasons.push(`${action}: ${resolved.denySources[action] ?? 'Denied by role permissions'}`);
      continue;
    }

    if (action === 'controls' && user.level < ADMIN_LEVEL) {
      actions[action] = false;
      reasons.push(`${action}: Controls action requires role level >= 95`);
      continue;
    }

    actions[action] = true;
    reasons.push(`${action}: ${resolved.allowSources[action] ?? 'Allowed'}`);
  }

  return { actions, scope: effectiveScope, reasons };
}

export function buildProfile(user: AccessUser, data: AccessData): Map<string, PageAccess> {
  const profile = new Map<string, PageAccess>();
  const pageIds = new Set<string>([...registry.pages.keys(), ...TYPED_PAGES]);
  for (const pageId of pageIds) {
    const explained = explain(user, pageId, data);
    profile.set(pageId, {
      actions: explained.actions,
      scope: explained.scope,
      reasons: explained.reasons,
    });
  }
  return profile;
}

export async function loadAccessData(user: AccessUser): Promise<AccessData> {
  const depts = user.departments ?? [];
  const [controls, rows, families, roleRow, userUnits] = await Promise.all([
    prisma.moduleControl.findMany({
      select: {
        pageId: true,
        enabled: true,
        allowAdd: true,
        allowEdit: true,
        allowDelete: true,
        allowExport: true,
      },
    }),
    user.level >= SUPER_USER_LEVEL
      ? Promise.resolve([])
      : prisma.rolePermission.findMany({ where: { roleId: user.roleId } }),
    depts.length > 0
      ? prisma.departmentFamily.findMany({
          where: { departmentName: { in: depts } },
          select: { family: true },
        })
      : Promise.resolve([]),
    prisma.role.findUnique({
      where: { id: user.roleId },
      select: { version: true },
    }),
    prisma.userUnit.findMany({
      where: { userId: user.id },
      select: { unitId: true },
    }),
  ]);

  const unitIds = userUnits
    .map((u) => u.unitId)
    .sort()
    .join(',');

  return {
    controls: new Map(controls.map((c) => [c.pageId, c])),
    rows: new Map(rows.map((r) => [r.resource, r as PermissionRow])),
    departmentFamilies: new Set([...families.map((f) => f.family), 'Department Inboxes']),
    roleVersion: roleRow?.version ?? 1,
    unitIds,
  };
}

// ---------------------------------------------------------------------------------------------
// Cache: 60 s per user profile, cleared globally on writes (§5.6).
// Key: userId | roleId | roleVersion | departments | unitIds
// ---------------------------------------------------------------------------------------------
export const ACCESS_CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 10_000;
const cache = new Map<string, { expiresAt: number; profile: Map<string, PageAccess> }>();
let generation = 0;

export function cacheKey(user: AccessUser, roleVersion: number, unitIds: string): string {
  const depts = [...user.departments].sort().join(',');
  return `${user.id}|${user.roleId}|${roleVersion}|${depts}|${unitIds}`;
}

export function clearLocalAccessCache(): void {
  generation += 1;
  cache.clear();
  dataMemo.clear();
}

// One request asks "can" many times in a row (the screens list asks 7 times plus the route guard). Each ask used
// to reload the 4 access tables just to build the cache key, which showed up as 30-50 queries per request in the
// N+1 warnings. The loaded data is now shared for 1.5 s per user; any access write clears it at once.
const DATA_MEMO_TTL_MS = 1_500;
const dataMemo = new Map<string, { expiresAt: number; data: Promise<AccessData> }>();
function loadAccessDataShared(user: AccessUser): Promise<AccessData> {
  const k = `${user.id}|${user.roleId}|${[...(user.departments ?? [])].sort().join(',')}`;
  const hit = dataMemo.get(k);
  if (hit && hit.expiresAt > Date.now()) return hit.data;
  if (dataMemo.size >= 1_000) dataMemo.clear();
  const data = loadAccessData(user);
  dataMemo.set(k, { expiresAt: Date.now() + DATA_MEMO_TTL_MS, data });
  data.catch(() => dataMemo.delete(k));
  return data;
}

onAccessCacheInvalidated(clearLocalAccessCache);

/**
 * Clears local cache immediately AND emits `pg_notify('erp_cache', '{"scope":"access"}')`.
 * Pass the writing `tx` when inside `prisma.$transaction(...)` so notification is delivered only on commit.
 */
export async function invalidateAccessCache(tx?: Db): Promise<void> {
  clearLocalAccessCache();
  const db = tx ?? prisma;
  try {
    await db.$executeRaw`SELECT pg_notify('erp_cache', '{"scope":"access"}')`;
  } catch {
    // Best-effort in disconnected unit tests; production readiness checks LISTEN health via /health/ready.
  }
}

export function accessCacheSize(): number {
  return cache.size;
}

export async function accessProfile(user: AccessUser): Promise<Map<string, PageAccess>> {
  const data = await loadAccessDataShared(user);
  const key = cacheKey(user, data.roleVersion, data.unitIds);
  const hit = cache.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.profile;

  const startedAt = generation;
  const profile = buildProfile(user, data);
  if (startedAt === generation) {
    if (cache.size >= MAX_CACHE_ENTRIES) cache.clear();
    cache.set(key, { expiresAt: Date.now() + ACCESS_CACHE_TTL_MS, profile });
  }
  return profile;
}

export async function can(user: AccessUser, pageId: string, action: Action): Promise<boolean> {
  const u = user?.departments ? user : accessUserOf(user);
  const prof = await accessProfile(u);
  const entry = prof.get(pageId);
  if (entry) return entry.actions[action];
  return decide(u, pageId, action, await loadAccessDataShared(u));
}

export async function scopeFor(user: AccessUser, pageId: string): Promise<Scope> {
  const u = user?.departments ? user : accessUserOf(user);
  const prof = await accessProfile(u);
  const entry = prof.get(pageId);
  if (entry) return entry.scope;
  return decideScope(u, pageId, await loadAccessDataShared(u));
}

/** Phase 31: a module switched off for the caller's plant answers 403 MODULE_OFF (registered by the control module at start-up). */
let moduleGate: ((pageId: string, req: Parameters<RequestHandler>[0]) => Promise<void>) | null = null;
export function setModuleGate(fn: (pageId: string, req: Parameters<RequestHandler>[0]) => Promise<void>): void {
  moduleGate = fn;
}
/** The same plant switch-off check for guards that live outside this file. */
export async function runModuleGate(pageId: string, req: Parameters<RequestHandler>[0]): Promise<void> {
  if (moduleGate) await moduleGate(pageId, req);
}

/** Route guard for page-level permissions. */
export function requirePageAction(pageId: string, action: Action): RequestHandler {
  if (!pageInfo(pageId)) throw new Error(`requirePageAction: unknown page id ${pageId}`);
  return asyncHandler(async (req, _res, next) => {
    if (!req.auth) throw Errors.unauthenticated();
    const user = accessUserOf(req.auth);
    if (!(await can(user, pageId, action))) {
      throw Errors.forbidden();
    }
    if (moduleGate) await moduleGate(pageId, req);
    next();
  });
}

/** Like requirePageAction, but the page id comes from :pageId param. */
export function requireParamPageAction(action: Action): RequestHandler {
  return asyncHandler(async (req, _res, next) => {
    if (!req.auth) throw Errors.unauthenticated();
    const pageId = req.params.pageId ?? '';
    if (!pageInfo(pageId)) throw Errors.notFound('Unknown page.');
    const user = accessUserOf(req.auth);
    if (!(await can(user, pageId, action))) {
      throw Errors.forbidden();
    }
    if (moduleGate) await moduleGate(pageId, req);
    next();
  });
}

export function accessUserOf(source: {
  userId?: string;
  id?: string;
  roleId?: string;
  roleCode?: string;
  level?: number;
  allUnits?: boolean;
  departments?: string[];
  role?: any;
  department?: string | null;
  extraDepartments?: any[];
}): AccessUser {
  const id = source.userId ?? source.id ?? '';
  let roleId = source.roleId ?? '';
  let roleCode = source.roleCode ?? '';
  let level = source.level;
  let allUnits = source.allUnits;

  if (source.role && typeof source.role === 'object') {
    roleId = roleId || source.role.id;
    roleCode = roleCode || source.role.code;
    if (level === undefined) level = source.role.level;
    if (allUnits === undefined) allUnits = source.role.allUnits;
  } else if (typeof source.role === 'string') {
    roleCode = roleCode || source.role;
    if (level === undefined) level = LEGACY_LEVELS[source.role];
  }

  level = level ?? 10;
  allUnits = allUnits ?? false;

  let departments = source.departments ? [...source.departments] : [];
  if (departments.length === 0) {
    if (source.department) departments.push(source.department);
    if (Array.isArray(source.extraDepartments)) {
      for (const d of source.extraDepartments) {
        const name = typeof d === 'string' ? d : d.departmentName;
        if (name && !departments.includes(name)) departments.push(name);
      }
    }
  }

  return { id, roleId, roleCode, level, allUnits, departments };
}
