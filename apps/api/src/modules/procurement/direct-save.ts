// Client flow 1220: Save finalises the document when its module needs no approval. The normal submit and post
// services do the work, so rate checks, the 3-way match, period locks and permissions still apply. What cannot be
// finalised stays a saved draft and the reason is returned, so nothing typed is lost or saved twice.
import { prisma } from '../../core/db/prisma';
import { AppError } from '../../core/http/errors';
import { accessUserOf, can } from '../../core/rbac/access';
import type { Caller } from '../records/service';
import type { DocDef } from './core';

type Doc = Record<string, unknown>;

export async function directSave<T extends object>(
  caller: Caller,
  def: DocDef,
  doc: T,
  steps: { get: (id: string) => Promise<T>; submit: (id: string) => Promise<unknown>; post?: (id: string) => Promise<unknown> },
): Promise<T & { directSaveError?: string }> {
  const control = await prisma.moduleControl.findUnique({ where: { pageId: def.pageId }, select: { approvalRequired: true } });
  if (!control || control.approvalRequired) return doc;
  const id = String((doc as Doc).id);
  const statusOf = (d: T): string => String((d as Doc).status);
  let cur = doc;
  try {
    if (statusOf(cur) === 'Draft' || statusOf(cur) === 'Rejected') {
      await steps.submit(id);
      cur = await steps.get(id);
    }
    if (steps.post && statusOf(cur) === 'Approved') {
      if (!(await can(accessUserOf(caller.auth.user), def.pageId, 'post'))) {
        return { ...cur, directSaveError: 'Saved. Your role cannot post it, so someone with the Post right has to post it.' };
      }
      await steps.post(id);
      cur = await steps.get(id);
    }
    return cur;
  } catch (e) {
    if (!(e instanceof AppError)) throw e;
    const fields = (e as { fields?: Record<string, string> }).fields;
    const why = (fields && Object.values(fields)[0]) || e.message;
    return { ...(await steps.get(id)), directSaveError: `Saved, but not finalised: ${why}` };
  }
}
