import { Plus } from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ConversationListItem } from "@/components/conversation-list-item";
import { FileUploadSection, UploadedFileInfo } from "@/components/file-upload-section";
import { AnalysisHelpSection } from "@/components/analysis-help-section";
import logoPath from "@assets/로고_logo_1782516376270.png";

interface Conversation {
  id: string;
  title: string;
  timestamp: string;
  analysisType?: string;
}

interface AppSidebarProps {
  conversations: Conversation[];
  activeConversationId?: string;
  onNewConversation: () => void;
  onSelectConversation: (id: string) => void;
  uploadedFiles: UploadedFileInfo[];
  onFileUpload: (file: File) => Promise<void>;
  onFileRemove: (fileId: string) => void;
}

export function AppSidebar({
  conversations,
  activeConversationId,
  onNewConversation,
  onSelectConversation,
  uploadedFiles,
  onFileUpload,
  onFileRemove,
}: AppSidebarProps) {
  return (
    <Sidebar>
      <SidebarHeader className="px-4 py-3 border-b border-sidebar-border">
        <div className="flex items-center gap-3">
          <img
            src={logoPath}
            alt="A²T 로고"
            className="h-8 w-auto object-contain"
            data-testid="img-logo"
          />
          <div className="flex flex-col leading-tight">
            <span className="text-sidebar-foreground font-semibold text-sm tracking-tight">
              AI 빅데이터
            </span>
            <span className="text-sidebar-foreground/60 text-xs">
              분석 플랫폼
            </span>
          </div>
        </div>
      </SidebarHeader>
      <SidebarContent className="flex flex-col h-full">
        <ScrollArea className="flex-1">
          <div className="flex flex-col">
            <SidebarGroup>
              <div className="px-3 py-2">
                <Button
                  className="w-full gap-2"
                  onClick={onNewConversation}
                  data-testid="button-new-conversation"
                >
                  <Plus className="h-4 w-4" />
                  새 대화
                </Button>
              </div>
            </SidebarGroup>

            <FileUploadSection
              files={uploadedFiles}
              onUpload={onFileUpload}
              onRemove={onFileRemove}
              conversationId={activeConversationId}
            />

            <SidebarGroup>
              <SidebarGroupLabel>대화 기록</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {conversations.map((conversation) => (
                    <SidebarMenuItem key={conversation.id}>
                      <ConversationListItem
                        id={conversation.id}
                        title={conversation.title}
                        timestamp={conversation.timestamp}
                        analysisType={conversation.analysisType}
                        isActive={activeConversationId === conversation.id}
                        onClick={() => onSelectConversation(conversation.id)}
                      />
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>

            <AnalysisHelpSection />
          </div>
        </ScrollArea>
      </SidebarContent>
    </Sidebar>
  );
}
