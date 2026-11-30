import assert from "node:assert/strict";
import test from "node:test";
import { browserChatHistoryKey, readBrowserChatHistory, saveBrowserChatHistory, type BrowserChatHistory } from "../client/src/lib/browser-chat-history";

test("browser history restores the selected conversation, unsaved messages and evidence", () => {
  const values = new Map<string, string>();
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
  const saved: BrowserChatHistory = {
    version: 1,
    activeConversationId: "conv-1795236533959",
    conversations: [{ id: "conv-1795236533959", title: "기존 대화", timestamp: "방금 전", messages: [] }],
    currentMessages: [{ id: "1", role: "assistant", content: "27개월", pipelineSources: ["제안요청서"], visualization: { type: "bar" } }],
  };
  saveBrowserChatHistory(storage, saved);
  assert.deepEqual(readBrowserChatHistory(storage), saved);
});

test("browser history ignores malformed records and future versions", () => {
  for (const record of ["{", JSON.stringify({ version: 2, conversations: [], activeConversationId: "conv-1795236533959", currentMessages: [] })]) {
    assert.equal(readBrowserChatHistory({ getItem: key => key === browserChatHistoryKey ? record : null }), undefined);
  }
});
