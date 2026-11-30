import { Plus, BarChart2, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ConversationListItem } from "@/components/conversation-list-item";
import { FileUploadSection, UploadedFileInfo } from "@/components/file-upload-section";
import { AnalysisHelpSection } from "@/components/analysis-help-section";

interface Conversation {
  id: string;
  title: string;
  timestamp: string;
  analysisType?: string;
}

interface ResizableAppSidebarProps {
  conversations: Conversation[];
  activeConversationId?: string;
  onNewConversation: () => void;
  onSelectConversation: (id: string) => void;
  onDeleteConversation: (id: string) => void;
  uploadedFiles: UploadedFileInfo[];
  onFileUpload: (file: File) => Promise<void>;
  onFileRemove: (fileId: string) => void;
}

export function ResizableAppSidebar({
  conversations,
  activeConversationId,
  onNewConversation,
  onSelectConversation,
  onDeleteConversation,
  uploadedFiles,
  onFileUpload,
  onFileRemove,
}: ResizableAppSidebarProps) {
  return (
    <nav id="sidebar-panel" className="flex flex-col h-full bg-sidebar border-r" role="navigation" aria-label="사이드바 메뉴">
      {/* KRDS 준수 앱 브랜딩 헤더 */}
      <div className="flex items-center gap-2.5 px-3 py-3 border-b border-sidebar-border shrink-0">
        <div className="flex items-center justify-center w-8 h-8 rounded-md bg-primary shrink-0" aria-hidden="true">
          <BarChart2 className="h-4 w-4 text-primary-foreground" />
        </div>
        <div className="flex flex-col min-w-0">
          <span className="text-[13px] font-semibold leading-tight text-sidebar-foreground truncate">
            AI 빅데이터 분석
          </span>
          <span className="text-[10px] text-muted-foreground leading-tight truncate">
            지능형 데이터 분석 플랫폼
          </span>
        </div>
      </div>

      <ScrollArea className="flex-1">
        <div className="flex flex-col">
          {/* 새 대화 버튼 */}
          <div className="px-3 pt-3 pb-2">
            <Button
              className="w-full gap-2"
              onClick={onNewConversation}
              data-testid="button-new-conversation"
              aria-label="새 대화 시작"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              새 대화
            </Button>
          </div>

          {/* 파일 첨부 섹션 */}
          <FileUploadSection
            files={uploadedFiles}
            onUpload={onFileUpload}
            onRemove={onFileRemove}
            conversationId={activeConversationId}
          />

          {/* 대화 기록 섹션 */}
          <section className="px-3 py-2" aria-labelledby="conversation-history-title">
            <div className="flex items-center gap-1.5 mb-2">
              <MessageSquare className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              <h3
                id="conversation-history-title"
                className="text-xs font-semibold text-muted-foreground uppercase tracking-wide"
              >
                대화 기록
              </h3>
            </div>
            {conversations.length === 0 ? (
              <p className="text-[11px] text-muted-foreground text-center py-3 px-2">
                아직 대화 기록이 없습니다.
              </p>
            ) : (
              <ul className="space-y-0.5" role="list" aria-label="대화 목록">
                {conversations.map((conversation) => (
                  <li key={conversation.id}>
                    <ConversationListItem
                      id={conversation.id}
                      title={conversation.title}
                      timestamp={conversation.timestamp}
                      analysisType={conversation.analysisType}
                      isActive={activeConversationId === conversation.id}
                      onClick={() => onSelectConversation(conversation.id)}
                      onDelete={() => onDeleteConversation(conversation.id)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* 분석 도움말 */}
          <AnalysisHelpSection />
        </div>
      </ScrollArea>
    </nav>
  );
}
