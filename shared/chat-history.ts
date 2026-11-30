import { z } from "zod";

export const conversationIdSchema = z.string().regex(/^conv-(?:\d{13}|[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i);

const messageFields = z.object({
  id: z.string().min(1),
  role: z.enum(["user", "assistant"]),
  content: z.string(),
  pipelineName: z.string().optional(),
  pipelineSources: z.array(z.string()).optional(),
  privateConversation: z.literal(true).optional(),
  visualization: z.unknown().optional(),
});

export type BrowserChatMessage = z.infer<typeof messageFields>;
export const chatHistoryMessage: z.ZodType<BrowserChatMessage> = messageFields.passthrough();

export const chatHistoryConversation = z.object({
  id: conversationIdSchema,
  title: z.string(),
  timestamp: z.string(),
  analysisType: z.string().optional(),
  messages: z.array(chatHistoryMessage),
});

export type ChatHistoryConversation = z.infer<typeof chatHistoryConversation>;
export type ChatHistoryEntry = { conversation: ChatHistoryConversation; revision: number };
export type ChatHistoryList = { owner: string; entries: ChatHistoryEntry[] };
