import { randomBytes } from "node:crypto";
import type { Express, Request, Response, NextFunction } from "express";
import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { knowledgeOrganizations, knowledgeOrganizationMembers } from "@shared/schema";
import { db } from "../db";
import { activeMembership, hashKnowledgeToken, knowledgeTransportAllowed, readKnowledgeMembership } from "../knowledge-access";
import { requireAdmin } from "./shared";

function secureKnowledgeSession(req: Request, res: Response, next: NextFunction) {
  res.setHeader("Cache-Control", "private, no-store");
  if (!knowledgeTransportAllowed(req)) {
    res.status(426).json({ error: "조직 인증에는 HTTPS 연결이 필요합니다." });
    return;
  }
  next();
}

const organizationInput = z.object({ name: z.string().trim().min(1).max(120) });
const memberInput = z.object({ label: z.string().trim().min(1).max(120), days: z.number().int().min(1).max(90).default(30) });

export function registerKnowledgeOrganizationRoutes(app: Express) {
  const root = "/api/admin/knowledge-organizations";
  app.use(root, requireAdmin, secureKnowledgeSession);
  app.get(root, async (_req, res, next) => {
    try {
      res.json(await db.select().from(knowledgeOrganizations).orderBy(knowledgeOrganizations.name));
    } catch (error) { next(error); }
  });

  app.post(root, async (req, res, next) => {
    const input = organizationInput.safeParse(req.body);
    if (!input.success) return res.status(400).json({ error: "조직 이름을 확인해 주세요." });
    try {
      const [organization] = await db.insert(knowledgeOrganizations).values(input.data).returning();
      res.status(201).json(organization);
    } catch (error) { next(error); }
  });

  app.get(`${root}/:id/members`, async (req, res, next) => {
    try {
      res.json(await db.select({
        id: knowledgeOrganizationMembers.id,
        label: knowledgeOrganizationMembers.label,
        expiresAt: knowledgeOrganizationMembers.expiresAt,
        revokedAt: knowledgeOrganizationMembers.revokedAt,
      }).from(knowledgeOrganizationMembers).where(eq(knowledgeOrganizationMembers.organizationId, req.params.id))
        .orderBy(desc(knowledgeOrganizationMembers.createdAt)));
    } catch (error) { next(error); }
  });

  app.post(`${root}/:id/members`, async (req, res, next) => {
    const input = memberInput.safeParse(req.body);
    if (!input.success) return res.status(400).json({ error: "멤버 이름과 유효 일수를 확인해 주세요." });
    try {
      const [organization] = await db.select({ id: knowledgeOrganizations.id }).from(knowledgeOrganizations)
        .where(eq(knowledgeOrganizations.id, req.params.id));
      if (!organization) return res.status(404).json({ error: "조직을 찾을 수 없습니다." });
      const token = randomBytes(32).toString("base64url");
      const expiresAt = new Date(Date.now() + input.data.days * 86_400_000);
      const [member] = await db.insert(knowledgeOrganizationMembers).values({
        organizationId: organization.id, label: input.data.label, tokenHash: hashKnowledgeToken(token), expiresAt,
      }).returning({ id: knowledgeOrganizationMembers.id });
      res.status(201).json({ id: member.id, token, expiresAt });
    } catch (error) { next(error); }
  });

  app.delete(`${root}/:id/members/:memberId`, async (req, res, next) => {
    try {
      const [member] = await db.update(knowledgeOrganizationMembers).set({ revokedAt: new Date() })
        .where(and(eq(knowledgeOrganizationMembers.organizationId, req.params.id),
          eq(knowledgeOrganizationMembers.id, req.params.memberId), isNull(knowledgeOrganizationMembers.revokedAt)))
        .returning({ id: knowledgeOrganizationMembers.id });
      if (!member) return res.status(404).json({ error: "활성 멤버를 찾을 수 없습니다." });
      res.status(204).end();
    } catch (error) { next(error); }
  });

  const session = "/api/knowledge/session";
  app.get(session, async (req, res, next) => {
    res.setHeader("Cache-Control", "private, no-store");
    try {
      res.json({ membership: knowledgeTransportAllowed(req) ? (await readKnowledgeMembership(req.session.knowledgeMemberId)) ?? null : null });
    } catch (error) { next(error); }
  });

  app.post(session, secureKnowledgeSession, async (req, res, next) => {
    const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/).safeParse(req.body?.token);
    if (!token.success) return res.status(401).json({ error: "유효한 조직 액세스 코드가 필요합니다." });
    try {
      const [member] = await db.select({ id: knowledgeOrganizationMembers.id })
        .from(knowledgeOrganizationMembers).where(and(eq(knowledgeOrganizationMembers.tokenHash, hashKnowledgeToken(token.data)), activeMembership()));
      if (!member) return res.status(401).json({ error: "유효한 조직 액세스 코드가 필요합니다." });
      const membership = await readKnowledgeMembership(member.id);
      if (!membership) return res.status(401).json({ error: "유효한 조직 액세스 코드가 필요합니다." });
      req.session.knowledgeMemberId = member.id;
      if (req.secure) req.session.cookie.secure = true;
      res.json({ membership });
    } catch (error) { next(error); }
  });

  app.delete(session, (req, res) => {
    delete req.session.knowledgeMemberId;
    res.status(204).end();
  });
}
