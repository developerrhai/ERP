// PDF 2 audit (22 Dec), Sales / CRM: Project Creation must reach Engineering AND PPC at the same moment (parallel hand-off).
// Engineering and the PPC Capacity Planning queue are told together; neither waits for the other. The Capacity Planning
// queue itself is computed live (GET /mfg/capacity-queue), so the project is in it the moment it exists.
import { prisma } from '../../core/db/prisma';
import { logger } from '../../core/logger';
import { notificationService } from '../notifications/service';
import { usersOf } from '../work/service';

/** Departments that receive a new project: Engineering works in "Projects" (or "Engineering" where it exists), PPC in Production. */
const ENGINEERING = ['Engineering', 'Projects'];
const PPC = ['Production', 'PPC'];

export async function notifyProjectCreated(project: { id: string; code: string }, orderNo: string, unitId: string): Promise<void> {
  try {
    const departments = await prisma.department.findMany({ where: { name: { in: [...ENGINEERING, ...PPC] } }, select: { id: true, name: true } });
    const targets: { who: string; link: string; ids: string[] }[] = [
      { who: 'Engineering', link: '/m/eng-drawing-control', ids: [] },
      { who: 'PPC', link: '/m/mfg-workcenters', ids: [] },
    ];
    for (const d of departments) {
      const t = ENGINEERING.includes(d.name) ? targets[0] : targets[1];
      if (t) t.ids.push(...(await usersOf(prisma, d.id, unitId)).map((u) => u.id));
    }
    await prisma.$transaction(async (tx) => {
      for (const t of targets) {
        if (t.ids.length === 0) continue;
        await notificationService.notify(tx, t.ids, {
          type: 'work.sent',
          title: `New project ${project.code} for ${t.who}`,
          body: t.who === 'Engineering'
            ? `Customer PO ${orderNo}: review the drawings in Drawing Control and prepare the EBOM / MBOM.`
            : `Customer PO ${orderNo}: it is in the Capacity Planning queue. Plan capacity while Engineering prepares the MBOM.`,
          link: t.link,
          entityType: 'project',
          entityId: project.id,
          dedupeKey: `project:${project.id}:${t.who}`,
        });
      }
    });
  } catch (err) {
    // the project is saved; a notification problem must not undo it
    logger.warn({ err, project: project.code }, 'Project hand-off notification failed');
  }
}
