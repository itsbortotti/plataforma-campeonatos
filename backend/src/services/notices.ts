import { prisma } from "../core/prisma.js";
import { writeAudit } from "./audit.js";

export class NoticeError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = "NoticeError";
    this.statusCode = statusCode;
  }
}

function clean(value: string, max: number): string {
  return value.trim().replace(/\s+/g, " ").slice(0, max);
}

export async function listActiveNotices(now = new Date()) {
  const rows = await prisma.siteNotice.findMany({
    where: { active: true, expiresAt: { gt: now } },
    orderBy: { createdAt: "desc" },
    take: 5,
    select: { id: true, title: true, body: true, expiresAt: true },
  });
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    body: row.body,
    expiresAt: row.expiresAt.toISOString(),
  }));
}

export async function listNoticesForAdmin() {
  const rows = await prisma.siteNotice.findMany({ orderBy: { createdAt: "desc" }, take: 50 });
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    body: row.body,
    active: row.active,
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function createNotice(
  actor: { id: string; email: string },
  input: { title: string; body: string; expiresAt: string },
) {
  const title = clean(input.title, 120);
  const body = input.body.trim().slice(0, 500);
  const expiresAt = new Date(input.expiresAt);
  if (title.length < 3) throw new NoticeError(400, "Informe o título do aviso.");
  if (body.length < 3) throw new NoticeError(400, "Informe o texto do aviso.");
  if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() < Date.now() - 60_000) {
    throw new NoticeError(400, "A validade precisa ser uma data futura.");
  }
  const notice = await prisma.siteNotice.create({
    data: { title, body, expiresAt, createdById: actor.id, active: true },
  });
  await writeAudit({
    userId: actor.id,
    userEmail: actor.email,
    action: "create",
    entityType: "site_notice",
    entityId: notice.id,
    description: `Publicou o aviso “${title}”`,
  });
  return { id: notice.id };
}

export async function archiveNotice(actor: { id: string; email: string }, id: string) {
  const notice = await prisma.siteNotice.findUnique({ where: { id } });
  if (!notice) throw new NoticeError(404, "Aviso não encontrado.");
  await prisma.siteNotice.update({ where: { id }, data: { active: false } });
  await writeAudit({
    userId: actor.id,
    userEmail: actor.email,
    action: "update",
    entityType: "site_notice",
    entityId: id,
    description: `Tirou do ar o aviso “${notice.title}”`,
  });
  return { id };
}
