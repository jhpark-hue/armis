import { createHash } from "node:crypto";
import { TLSSocket } from "node:tls";
import type { Request } from "express";
import { and, eq, gt, isNull, ne, or } from "drizzle-orm";
import { knowledgeOrganizationMembers, knowledgeOrganizations, sasDocuments } from "@shared/schema";
import { db } from "./db";

export type KnowledgeViewer = boolean | { isAdmin: boolean; allowOrganization: boolean; memberId?: string };

export function knowledgeTransportAllowed(req: Request) {
  const address = req.socket.remoteAddress;
  return (req.socket instanceof TLSSocket && req.socket.encrypted) || address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

export function knowledgeViewer(req: Request): KnowledgeViewer {
  const allowOrganization = knowledgeTransportAllowed(req);
  return { isAdmin: req.session?.isAdmin === true, allowOrganization, memberId: allowOrganization ? req.session?.knowledgeMemberId : undefined };
}

export const hashKnowledgeToken = (value: string) => createHash("sha256").update(value).digest("hex");

export const activeMembership = () => and(
  isNull(knowledgeOrganizationMembers.revokedAt),
  gt(knowledgeOrganizationMembers.expiresAt, new Date()),
);

export async function readKnowledgeMembership(memberId?: string) {
  if (!memberId) return undefined;
  const [membership] = await db.select({
    id: knowledgeOrganizationMembers.id,
    organizationId: knowledgeOrganizations.id,
    organizationName: knowledgeOrganizations.name,
    label: knowledgeOrganizationMembers.label,
    expiresAt: knowledgeOrganizationMembers.expiresAt,
  }).from(knowledgeOrganizationMembers)
    .innerJoin(knowledgeOrganizations, eq(knowledgeOrganizations.id, knowledgeOrganizationMembers.organizationId))
    .where(and(eq(knowledgeOrganizationMembers.id, memberId), activeMembership())).limit(1);
  return membership;
}

export function knowledgeVisibilityFilter(isAdmin: boolean, organizationId?: string) {
  if (isAdmin) return undefined;
  const publiclyVisible = eq(sasDocuments.visibility, "public");
  return organizationId
    ? or(publiclyVisible, and(eq(sasDocuments.visibility, "organization"), eq(sasDocuments.organizationId, organizationId)))
    : publiclyVisible;
}

export async function knowledgeRequestFilter(viewer: KnowledgeViewer) {
  if (typeof viewer === "boolean") return knowledgeVisibilityFilter(viewer);
  if (viewer.isAdmin) return viewer.allowOrganization ? undefined : ne(sasDocuments.visibility, "organization");
  return knowledgeVisibilityFilter(false, (await readKnowledgeMembership(viewer.memberId))?.organizationId);
}

export async function loadKnowledgeScope(viewer: KnowledgeViewer) {
  const documents = await db.select({ id: sasDocuments.id }).from(sasDocuments)
    .where(await knowledgeRequestFilter(viewer));
  const ids = documents.map(({ id }) => id).sort();
  // Include the credential identifier so sessions with different memberships never share cached content.
  const key = hashKnowledgeToken(JSON.stringify([viewer, ids]));
  return { ids, key };
}

export function knowledgeDownloadUrl(documentId: string) {
  return `/api/knowledge/documents/${encodeURIComponent(documentId)}/download`;
}
