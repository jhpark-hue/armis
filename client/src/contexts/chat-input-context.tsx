import { createContext, useContext, useState, type ReactNode } from "react";

export type RecommendationSelection = { datasetId: string; planId: string; question: string };
type PendingQuestion = string | RecommendationSelection | null;

interface ChatInputContextType {
  pendingQuestion: PendingQuestion;
  setPendingQuestion: (question: PendingQuestion) => void;
}

const ChatInputContext = createContext<ChatInputContextType | null>(null);

export function ChatInputProvider({ children }: { children: ReactNode }) {
  const [pendingQuestion, setPendingQuestion] = useState<PendingQuestion>(null);

  return (
    <ChatInputContext.Provider value={{ pendingQuestion, setPendingQuestion }}>
      {children}
    </ChatInputContext.Provider>
  );
}

export function useChatInput() {
  const context = useContext(ChatInputContext);
  if (!context) {
    throw new Error("useChatInput must be used within a ChatInputProvider");
  }
  return context;
}
