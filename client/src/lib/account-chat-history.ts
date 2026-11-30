import type { ChatHistoryConversation, ChatHistoryEntry, ChatHistoryList } from "@shared/chat-history";
import { chatHistoryConversation } from "@shared/chat-history";

export type ChatHistoryAccess = "visitor" | "admin";
const endpoint = "/api/chat-history";
type PendingSave = { conversation: ChatHistoryConversation; revision: number; priorWrite?: string };

function fingerprint(conversation: ChatHistoryConversation) {
  return JSON.stringify(conversation, (_key, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
      : value);
}

export async function openAccountChatHistory(
  access: ChatHistoryAccess,
  token: string,
  onConflict: (id: string, conversation?: ChatHistoryConversation) => void,
  onError: () => void,
) {
  const headers = { "X-Chat-History-Access": access, "X-Visitor-Token": token, "Content-Type": "application/json" };
  const response = await fetch(endpoint, { headers, cache: "no-store" });
  if (!response.ok) throw new Error("Chat history lookup failed");
  const { owner, entries }: ChatHistoryList = await response.json();
  return new AccountChatHistory(owner, headers, entries, onConflict, onError);
}

export class AccountChatHistory {
  private entries = new Map<string, ChatHistoryEntry>();
  private pending = new Map<string, ChatHistoryConversation>();
  private sending = new Set<string>();
  private inFlight = new Map<string, PendingSave>();
  private deleted = new Set<string>();
  private open = true;
  private channel?: BroadcastChannel;

  constructor(
    readonly owner: string,
    readonly headers: Record<string, string>,
    entries: ChatHistoryEntry[],
    private readonly onConflict: (id: string, conversation?: ChatHistoryConversation) => void,
    private readonly onError: () => void,
  ) {
    for (const entry of entries) this.entries.set(entry.conversation.id, entry);
    if (typeof BroadcastChannel !== "undefined") {
      this.channel = new BroadcastChannel(`armis-chat-history:${owner}`);
      this.channel.onmessage = (event) => {
        if (event.data?.type === "delete" && typeof event.data.id === "string") {
          this.markDeleted(event.data.id);
          this.onConflict(event.data.id);
        }
      };
    }
  }

  get conversations() {
    return [...this.entries.values()].map(entry => entry.conversation);
  }

  private outboxKey(id: string) {
    return `armis-chat-outbox:${this.owner}:${id}`;
  }

  private clearOutbox(id: string, body?: string) {
    try {
      const key = this.outboxKey(id);
      if (body === undefined || localStorage.getItem(key) === body) localStorage.removeItem(key);
    } catch { /* The server record remains authoritative. */ }
  }

  private writeOutbox(update: PendingSave) {
    const body = JSON.stringify(update);
    try { localStorage.setItem(this.outboxKey(update.conversation.id), body); } catch { /* Continue with the server save. */ }
    return body;
  }

  private markDeleted(id: string) {
    this.deleted.add(id);
    this.entries.delete(id);
    this.pending.delete(id);
    this.clearOutbox(id);
  }

  private async requestSave(conversation: ChatHistoryConversation, revision: number) {
    const id = conversation.id;
    const operation = { conversation, revision };
    const body = this.writeOutbox(operation);
    this.inFlight.set(id, operation);
    let response;
    try {
      response = await fetch(`${endpoint}/${id}`, {
        method: "PUT", headers: this.headers, body, keepalive: new Blob([body]).size < 60_000,
      });
    } finally { this.inFlight.delete(id); }
    if (response.ok || response.status === 409) {
      const entry: ChatHistoryEntry = await response.json();
      this.clearOutbox(id, body);
      if (this.deleted.has(id)) return;
      this.entries.set(id, entry);
      if (response.status === 409 && fingerprint(entry.conversation) !== fingerprint(conversation)) {
        this.pending.delete(id);
        this.onConflict(id, entry.conversation);
      }
      return;
    }
    if (response.status === 410) {
      this.markDeleted(id);
      this.onConflict(id);
      return;
    }
    throw new Error("Chat history save failed");
  }

  private async flush(id: string) {
    if (this.sending.has(id)) return;
    this.sending.add(id);
    try {
      while (this.open && this.pending.has(id) && !this.deleted.has(id)) {
        const conversation = this.pending.get(id)!;
        const known = this.entries.get(id);
        if (!known || fingerprint(known.conversation) !== fingerprint(conversation)) {
          await this.requestSave(conversation, known?.revision ?? 0);
        }
        if (this.pending.get(id) === conversation) this.pending.delete(id);
      }
    } catch {
      this.onError();
    } finally {
      this.sending.delete(id);
    }
  }

  save(conversations: ChatHistoryConversation[]) {
    for (const conversation of conversations) {
      const id = conversation.id;
      if (this.deleted.has(id) || conversation.messages.some(message => message.privateConversation)) continue;
      const known = this.entries.get(id);
      if (!this.sending.has(id) && known && fingerprint(known.conversation) === fingerprint(conversation)) continue;
      this.pending.set(id, conversation);
      const writing = this.inFlight.get(id);
      if (writing && fingerprint(writing.conversation) !== fingerprint(conversation)) {
        this.writeOutbox({ conversation, revision: writing.revision, priorWrite: fingerprint(writing.conversation) });
      }
      void this.flush(id);
    }
  }

  async restore(legacy: ChatHistoryConversation[]) {
    const recovered = new Set<string>();
    const outbox: Array<{ update: PendingSave; body: string }> = [];
    try {
      const prefix = this.outboxKey("");
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key?.startsWith(prefix)) {
          const record = localStorage.getItem(key);
          if (!record) continue;
          try {
            const update = JSON.parse(record) as PendingSave;
            if (chatHistoryConversation.safeParse(update.conversation).success && Number.isInteger(update.revision)) {
              outbox.push({ update, body: record });
            }
          } catch { /* Ignore malformed local data. */ }
        }
      }
    } catch { /* Keep the history available if local storage is blocked. */ }
    await Promise.all(outbox.map(async ({ update: { conversation, revision, priorWrite }, body }) => {
      const latest = this.entries.get(conversation.id);
      const serverVersion = latest && fingerprint(latest.conversation);
      if (serverVersion === fingerprint(conversation)) {
        this.clearOutbox(conversation.id, body);
      } else {
        const replayRevision = latest && latest.revision === revision + 1 && serverVersion === priorWrite
          ? latest.revision : revision;
        await this.requestSave(conversation, replayRevision);
      }
      recovered.add(conversation.id);
    }));
    await Promise.all(legacy.filter(c => !recovered.has(c.id) && !this.entries.has(c.id) && !c.messages.some(message => message.privateConversation))
      .map(conversation => this.requestSave(conversation, 0)));
  }

  async remove(id: string) {
    const response = await fetch(`${endpoint}/${id}`, { method: "DELETE", headers: this.headers, keepalive: true });
    if (!response.ok) throw new Error("Chat history deletion failed");
    this.markDeleted(id);
    this.channel?.postMessage({ type: "delete", id });
  }

  close() {
    this.open = false;
    this.channel?.close();
  }
}
