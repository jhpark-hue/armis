import { useState, useRef, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Send, Sparkles, Heart, Feather } from "lucide-react";
import { cn } from "@/lib/utils";
import { useChatInput, type RecommendationSelection } from "@/contexts/chat-input-context";
import { useAssistantMode } from "@/contexts/assistant-mode-context";

export interface AIModel {
  id: string;
  name: string;
  description: string;
  capability: string;
}

interface ChatInputProps {
  onSend: (message: string, recommendation?: RecommendationSelection) => void;
  disabled?: boolean;
  placeholder?: string;
  modelStatus: "online" | "offline";
}

export function ChatInput({
  onSend,
  disabled = false,
  placeholder = "분석하고자 내용을 입력하세요",
  modelStatus,
}: ChatInputProps) {
  const [message, setMessage] = useState("");
  const [recommendation, setRecommendation] = useState<RecommendationSelection>();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { pendingQuestion, setPendingQuestion } = useChatInput();
  const { currentMode } = useAssistantMode();
  
  const isCounselingMode = currentMode === 'counseling_assistant';

  useEffect(() => {
    if (pendingQuestion) {
      setMessage(typeof pendingQuestion === "string" ? pendingQuestion : pendingQuestion.question);
      setRecommendation(typeof pendingQuestion === "string" ? undefined : pendingQuestion);
      setPendingQuestion(null);
      textareaRef.current?.focus();
    }
  }, [pendingQuestion, setPendingQuestion]);

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height = Math.min(textareaRef.current.scrollHeight, 192) + "px";
    }
  }, [message]);

  const handleSubmit = () => {
    if (message.trim()) {
      onSend(message, recommendation?.question === message ? recommendation : undefined);
      setRecommendation(undefined);
      setMessage("");
      if (textareaRef.current) {
        textareaRef.current.style.height = "auto";
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <div className="px-4 py-6 sm:px-6 md:px-12 lg:px-16 xl:px-20 2xl:px-24">
      <div 
        className={cn(
          "w-full max-w-4xl 2xl:max-w-5xl mx-auto shadow-md rounded-xl p-4 transition-all duration-200 hover:shadow-lg relative",
          isCounselingMode 
            ? "bg-gradient-to-br from-amber-50/95 to-orange-50/95 dark:from-amber-950/80 dark:to-orange-950/80 border-2 border-amber-200/60 dark:border-amber-800/40"
            : "bg-muted/95"
        )} 
        style={{ backdropFilter: 'blur(8px)' }}
      >
        {/* 상담비서 편지지 장식 - 상단 라인 */}
        {isCounselingMode && (
          <div className="absolute top-0 left-0 right-0 h-1 rounded-t-xl bg-gradient-to-r from-amber-300/60 via-orange-300/60 to-amber-300/60 dark:from-amber-600/40 dark:via-orange-600/40 dark:to-amber-600/40" />
        )}
        
        {/* 상담비서 편지지 장식 - 하트 아이콘 */}
        {isCounselingMode && (
          <div className="absolute -top-3 left-6 p-2 rounded-full bg-gradient-to-br from-amber-100 to-orange-100 dark:from-amber-900 dark:to-orange-900 border-2 border-amber-200/60 dark:border-amber-700/40 shadow-md">
            <Heart className="h-4 w-4 text-amber-600 dark:text-amber-400 fill-amber-400/50 dark:fill-amber-600/50" />
          </div>
        )}
        
        {/* 상담비서 편지지 장식 - 깃펜 아이콘 */}
        {isCounselingMode && (
          <div className="absolute -top-3 right-6 p-2 rounded-full bg-gradient-to-br from-teal-100 to-emerald-100 dark:from-teal-900 dark:to-emerald-900 border-2 border-teal-200/60 dark:border-teal-700/40 shadow-md">
            <Feather className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          </div>
        )}
        
        <div className={cn("flex items-center justify-between mb-3 px-2", isCounselingMode && "pt-2")}>
          <div className="flex items-center gap-2">
            <div
              className={cn(
                "h-2 w-2 rounded-full transition-colors",
                modelStatus === "online" ? "bg-status-online" : "bg-status-busy"
              )}
              data-testid="model-status-indicator"
              aria-label={modelStatus === "online" ? "AI 온라인" : "AI 오프라인"}
            />
            {isCounselingMode ? (
              <>
                <Heart className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                <span className="text-sm font-medium text-amber-800 dark:text-amber-200">
                  마음을 담아 전해주세요
                </span>
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4 text-primary" />
                <span className="text-sm font-medium text-foreground">
                  AI 자동 모델 선택
                </span>
                <span className="text-xs text-muted-foreground">
                  (질문에 따라 최적 모델 자동 선택)
                </span>
              </>
            )}
          </div>
          <div className={cn("text-xs", isCounselingMode ? "text-amber-700/70 dark:text-amber-300/70" : "text-muted-foreground")}>
            Enter: 전송 / Shift+Enter: 줄바꿈
          </div>
        </div>

        <div 
          className={cn(
            "relative rounded-lg border transition-all duration-200",
            isCounselingMode 
              ? "bg-white/80 dark:bg-amber-950/60 border-amber-200/80 dark:border-amber-700/50 hover:border-amber-300 dark:hover:border-amber-600 focus-within:border-teal-400 dark:focus-within:border-teal-500 focus-within:shadow-[0_0_0_3px_hsl(165,60%,60%,0.15)]"
              : cn(
                  "bg-background",
                  disabled 
                    ? "border-border bg-muted" 
                    : "border-border hover:border-ring/40 focus-within:border-primary focus-within:shadow-[0_0_0_3px_hsl(var(--primary)/0.1)]"
                )
          )}
        >
          <Textarea
            ref={textareaRef}
            value={message}
            onChange={(e) => { setMessage(e.target.value); setRecommendation(undefined); }}
            onKeyDown={handleKeyDown}
            placeholder={isCounselingMode ? "오늘 하루 어떠셨나요? 마음 편히 이야기해 주세요..." : placeholder}
            disabled={disabled}
            className={cn(
              "min-h-[56px] max-h-48 w-full resize-none border-0 bg-transparent",
              "px-4 py-4 pr-14 text-base leading-6",
              "focus:outline-none focus-visible:ring-0",
              "disabled:cursor-not-allowed disabled:text-muted-foreground",
              isCounselingMode 
                ? "placeholder:text-amber-600/50 dark:placeholder:text-amber-400/50 text-amber-900 dark:text-amber-100"
                : "placeholder:text-muted-foreground"
            )}
            data-testid="input-chat-message"
            aria-label="메시지 입력"
          />
          <div className="absolute right-2 top-1/2 -translate-y-1/2">
            <Button
              size="icon"
              onClick={handleSubmit}
              disabled={disabled || !message.trim()}
              data-testid="button-send-message"
              aria-label="메시지 전송"
              className={cn(
                "h-10 w-10",
                isCounselingMode && "bg-gradient-to-br from-teal-500 to-emerald-500 text-white shadow-md"
              )}
            >
              {isCounselingMode ? <Heart className="h-4 w-4" /> : <Send className="h-4 w-4" />}
            </Button>
          </div>
        </div>
        
        <div className="mt-2 px-2">
          <p className={cn("text-xs", isCounselingMode ? "text-amber-700/70 dark:text-amber-300/70" : "text-muted-foreground")}>
            {isCounselingMode 
              ? "상담비서가 따뜻하게 경청하겠습니다. 편안한 마음으로 말씀해 주세요."
              : "질문을 입력하고 전송 버튼을 누르거나 Enter 키를 눌러주세요."
            }
          </p>
        </div>
      </div>
    </div>
  );
}
