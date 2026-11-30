import { createHash } from "node:crypto";
import type { Express, Request } from "express";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { chatHistoryConversation, conversationIdSchema } from "@shared/chat-history";
import { accountChatHistory, visitors } from "@shared/schema";
import { db } from "../db";
import { storage } from "../storage";

const browserToken = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const saveRequest = z.object({ conversation: chatHistoryConversation, revision: z.number().int().nonnegative() });

export async function chatHistoryOwner(req: Request) {
  const token = req.get("X-Visitor-Token");
  if (!token || !browserToken.test(token)) return undefined;
  const access = req.get("X-Chat-History-Access");
  if (access === "admin" && req.session?.isAdmin === true) {
    return `admin:${createHash("sha256").update(token).digest("hex")}`;
  }
  if (access !== "visitor") return undefined;
  const [visitor] = await db.select({ id: visitors.id }).from(visitors).where(eq(visitors.token, token)).limit(1);
  return visitor ? `visitor:${visitor.id}` : undefined;
}

export const accountChatMemoryPrefix = "account-chat:";
export const accountChatMemoryId = (owner: string, id: string) =>
  accountChatMemoryPrefix + createHash("sha256").update(`${owner}:${id}`).digest("hex");

export async function readAccountConversation(owner: string, id: string) {
  const [record] = await db.select({ conversation: accountChatHistory.conversation, deletedAt: accountChatHistory.deletedAt })
    .from(accountChatHistory).where(and(eq(accountChatHistory.owner, owner), eq(accountChatHistory.conversationId, id))).limit(1);
  return record;
}

export function registerChatHistoryRoutes(app: Express) {
  const path = "/api/chat-history";
  const entry = { conversation: accountChatHistory.conversation, revision: accountChatHistory.revision };

  app.use(path, (_req, res, next) => {
    res.setHeader("Cache-Control", "private, no-store");
    next();
  });

  app.get(path, async (req, res, next) => {
    try {
      const owner = await chatHistoryOwner(req);
      if (!owner) return res.status(401).end();
      const entries = await db.select(entry).from(accountChatHistory)
        .where(and(eq(accountChatHistory.owner, owner), isNull(accountChatHistory.deletedAt)))
        .orderBy(desc(accountChatHistory.updatedAt));
      res.json({ owner, entries });
    } catch (error) { next(error); }
  });

  app.put(path + "/:id", async (req, res, next) => {
    try {
      const owner = await chatHistoryOwner(req);
      if (!owner) return res.status(401).end();
      const parsed = saveRequest.safeParse(req.body);
      if (!parsed.success || parsed.data.conversation.id !== req.params.id ||
          parsed.data.conversation.messages.some(message => message.privateConversation)) return res.status(400).end();
      const { conversation, revision } = parsed.data;
      const where = and(eq(accountChatHistory.owner, owner), eq(accountChatHistory.conversationId, conversation.id));
      const [saved] = revision === 0
        ? await db.insert(accountChatHistory).values({ owner, conversationId: conversation.id, conversation }).onConflictDoNothing().returning(entry)
        : await db.update(accountChatHistory).set({ conversation, revision: revision + 1, updatedAt: new Date() })
          .where(and(where, isNull(accountChatHistory.deletedAt), eq(accountChatHistory.revision, revision))).returning(entry);
      if (saved) return res.json(saved);
      const [current] = await db.select(entry).from(accountChatHistory).where(where).limit(1);
      if (!current?.conversation) return res.status(410).end();
      res.status(409).json(current);
    } catch (error) { next(error); }
  });

  app.delete(path + "/:id", async (req, res, next) => {
    try {
      const owner = await chatHistoryOwner(req);
      if (!owner) return res.status(401).end();
      const id = conversationIdSchema.safeParse(req.params.id);
      if (!id.success) return res.status(400).end();
      const deletedAt = new Date();
      await db.insert(accountChatHistory).values({ owner, conversationId: id.data, deletedAt })
        .onConflictDoUpdate({
          target: [accountChatHistory.owner, accountChatHistory.conversationId],
          set: { conversation: null, deletedAt, updatedAt: deletedAt, revision: sql`${accountChatHistory.revision} + 1` },
          setWhere: isNull(accountChatHistory.deletedAt),
        });
      await storage.deleteConversation(accountChatMemoryId(owner, id.data));
      res.status(204).end();
    } catch (error) { next(error); }
  });
}
