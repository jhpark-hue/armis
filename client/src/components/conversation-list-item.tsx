import { MessageSquare, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";

interface ConversationListItemProps {
  id: string;
  title: string;
  timestamp: string;
  analysisType?: string;
  isActive?: boolean;
  onClick: () => void;
  onDelete?: () => void;
}

export function ConversationListItem({
  id,
  title,
  timestamp,
  analysisType,
  isActive = false,
  onClick,
  onDelete,
}: ConversationListItemProps) {
  return (
    <div className={cn("flex min-w-0 items-center rounded-md", isActive && "bg-sidebar-accent")}>
      <Button
        variant="ghost"
        className="min-w-0 flex-1 justify-start gap-3 h-auto py-3 px-3"
        aria-current={isActive ? "true" : undefined}
        onClick={onClick}
        data-testid={`conversation-${id}`}
      >
        <MessageSquare className="h-4 w-4 shrink-0" />
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
          <span className="max-w-full truncate text-sm font-medium">{title}</span>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">{timestamp}</span>
            {analysisType && (
              <Badge variant="secondary" className="h-5 px-1.5 text-xs">
                {analysisType}
              </Badge>
            )}
          </div>
        </div>
      </Button>
      {onDelete && (
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="mr-1 shrink-0 text-muted-foreground hover:text-destructive"
              aria-label={`${title} 대화 삭제`}
              title="대화 삭제"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>대화를 삭제할까요?</AlertDialogTitle>
              <AlertDialogDescription>‘{title}’ 대화를 브라우저 목록에서 삭제합니다.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>취소</AlertDialogCancel>
              <AlertDialogAction onClick={onDelete}>삭제</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}
