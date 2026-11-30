import { z } from "zod";
import { chatHistoryConversation, chatHistoryMessage, conversationIdSchema } from "@shared/chat-history";
export type { BrowserChatMessage } from "@shared/chat-history";

export const browserChatHistoryKey = "armis-browser-chat-history";

const history = z.object({
  version: z.literal(1),
  owner: z.string().optional(),
  conversations: z.array(chatHistoryConversation),
  activeConversationId: conversationIdSchema,
  currentMessages: z.array(chatHistoryMessage),
});

export type BrowserChatHistory = z.infer<typeof history>;

export function readBrowserChatHistory(storage: Pick<Storage, "getItem">): BrowserChatHistory | undefined {
  try {
    const record = storage.getItem(browserChatHistoryKey);
    if (!record) return undefined;
    const parsed = history.safeParse(JSON.parse(record));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

export function saveBrowserChatHistory(storage: Pick<Storage, "setItem">, snapshot: BrowserChatHistory) {
  storage.setItem(browserChatHistoryKey, JSON.stringify(snapshot));
}
