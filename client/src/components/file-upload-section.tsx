import { useState, useRef } from "react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Progress } from "@/components/ui/progress";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { 
  FileText, 
  File as FileIcon, 
  Image as ImageIcon,
  Upload, 
  X, 
  CheckCircle2,
  AlertCircle,
  Loader2,
  ChevronRight,
  ChevronDown,
  BookOpen
} from "lucide-react";
import { cn } from "@/lib/utils";

const KNOWLEDGE_CATEGORIES = [
  { id: "manual", label: "매뉴얼" },
  { id: "law", label: "법률/규정" },
  { id: "guideline", label: "가이드라인" },
  { id: "technical", label: "기술 문서" },
  { id: "paper", label: "논문/보고서" },
];

export interface UploadedFileInfo {
  id: string;
  name: string;
  status: "uploading" | "processing" | "completed" | "error";
  progress: number;
  chunks?: number;
  error?: string;
}

export interface FileUploadOptions {
  registerToKnowledgeBase: boolean;
  category?: string;
  title?: string;
}

interface FileUploadSectionProps {
  files: UploadedFileInfo[];
  onUpload: (file: File, options?: FileUploadOptions) => Promise<void>;
  onRemove: (fileId: string) => void;
  conversationId?: string;
}

export function FileUploadSection({
  files,
  onUpload,
  onRemove,
  conversationId,
}: FileUploadSectionProps) {
  const [isExpanded, setIsExpanded] = useState(true);
  const [showOptionsDialog, setShowOptionsDialog] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [registerToKnowledgeBase, setRegisterToKnowledgeBase] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState("manual");
  const [documentTitle, setDocumentTitle] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const getFileIcon = (filename: string) => {
    const ext = filename.split('.').pop()?.toLowerCase();
    if (['pdf', 'doc', 'docx'].includes(ext || '')) {
      return <FileText className="h-4 w-4 text-blue-500" />;
    }
    if (['png', 'jpg', 'jpeg', 'gif', 'bmp'].includes(ext || '')) {
      return <ImageIcon className="h-4 w-4 text-green-500" />;
    }
    if (['ppt', 'pptx'].includes(ext || '')) {
      return <FileIcon className="h-4 w-4 text-orange-500" />;
    }
    return <FileIcon className="h-4 w-4 text-muted-foreground" />;
  };

  const getStatusIcon = (status: UploadedFileInfo['status']) => {
    switch (status) {
      case "uploading":
      case "processing":
        return <Loader2 className="h-3 w-3 animate-spin text-blue-500" />;
      case "completed":
        return <CheckCircle2 className="h-3 w-3 text-green-500" />;
      case "error":
        return <AlertCircle className="h-3 w-3 text-red-500" />;
    }
  };

  const getStatusText = (file: UploadedFileInfo) => {
    switch (file.status) {
      case "uploading":
        return "업로드 중...";
      case "processing":
        return "처리 중...";
      case "completed":
        return file.chunks ? `${file.chunks}개 청크` : "완료";
      case "error":
        return file.error || "오류 발생";
    }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 5 * 1024 * 1024) {
        alert("파일 크기는 5MB 이하여야 합니다.");
        return;
      }

      const validExtensions = ['pdf', 'doc', 'docx', 'ppt', 'pptx', 'png', 'jpg', 'jpeg', 'gif', 'bmp'];
      const ext = file.name.split('.').pop()?.toLowerCase();
      if (!ext || !validExtensions.includes(ext)) {
        alert("지원하지 않는 파일 형식입니다.");
        return;
      }

      setPendingFile(file);
      const filenameWithoutExt = file.name.replace(/\.[^/.]+$/, "");
      setDocumentTitle(filenameWithoutExt);
      setShowOptionsDialog(true);
    }
  };

  const handleConfirmUpload = async () => {
    if (pendingFile && onUpload) {
      const options: FileUploadOptions = {
        registerToKnowledgeBase,
        category: registerToKnowledgeBase ? selectedCategory : undefined,
        title: registerToKnowledgeBase ? documentTitle : undefined,
      };
      await onUpload(pendingFile, options);
      setShowOptionsDialog(false);
      setPendingFile(null);
      setRegisterToKnowledgeBase(false);
      setDocumentTitle("");
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleCancelUpload = () => {
    setShowOptionsDialog(false);
    setPendingFile(null);
    setRegisterToKnowledgeBase(false);
    setDocumentTitle("");
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  return (
    <div className="border-t">
      <button
        onClick={() => setIsExpanded(!isExpanded)}
        className="w-full flex items-center justify-between px-3 py-2 hover-elevate text-sm font-medium"
        data-testid="button-toggle-files"
      >
        <div className="flex items-center gap-2">
          {isExpanded ? (
            <ChevronDown className="h-4 w-4" />
          ) : (
            <ChevronRight className="h-4 w-4" />
          )}
          <span>첨부 파일</span>
          {files.length > 0 && (
            <span className="text-xs text-muted-foreground">({files.length})</span>
          )}
        </div>
      </button>

      {isExpanded && (
        <div className="px-3 pb-3">
          <input
            ref={fileInputRef}
            type="file"
            onChange={handleFileSelect}
            className="hidden"
            accept=".pdf,.doc,.docx,.txt,.png,.jpg,.jpeg,.gif,.bmp"
            disabled={!conversationId}
          />
          <Button
            variant="outline"
            size="sm"
            className="w-full gap-2"
            onClick={() => fileInputRef.current?.click()}
            disabled={!conversationId}
            data-testid="button-upload-file"
          >
            <Upload className="h-4 w-4" />
            파일 첨부
          </Button>

          {files.length > 0 && (
            <ScrollArea className="mt-2 max-h-[200px]">
              <div className="space-y-1">
                {files.map((file) => (
                  <div
                    key={file.id}
                    className="group rounded-md border p-2 bg-card"
                    data-testid={`file-item-${file.id}`}
                  >
                    <div className="flex items-start gap-2">
                      {getFileIcon(file.name)}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-xs font-medium truncate" title={file.name}>
                            {file.name}
                          </p>
                          {getStatusIcon(file.status)}
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {getStatusText(file)}
                        </p>
                        {(file.status === "uploading" || file.status === "processing") && (
                          <Progress value={file.progress} className="h-1 mt-1" />
                        )}
                      </div>
                      {file.status === "completed" && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6 opacity-0 group-hover:opacity-100"
                          onClick={() => onRemove(file.id)}
                          data-testid={`button-remove-file-${file.id}`}
                        >
                          <X className="h-3 w-3" />
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </ScrollArea>
          )}
        </div>
      )}

      <Dialog open={showOptionsDialog} onOpenChange={setShowOptionsDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Upload className="h-5 w-5" />
              파일 업로드 옵션
            </DialogTitle>
            <DialogDescription>
              {pendingFile?.name}
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4 py-4">
            <div className="flex items-center space-x-3">
              <Checkbox
                id="register-kb"
                checked={registerToKnowledgeBase}
                onCheckedChange={(checked) => setRegisterToKnowledgeBase(checked === true)}
                data-testid="checkbox-register-kb"
              />
              <Label htmlFor="register-kb" className="flex items-center gap-2 cursor-pointer">
                <BookOpen className="h-4 w-4 text-primary" />
                지식베이스에 등록
              </Label>
            </div>

            {registerToKnowledgeBase && (
              <div className="space-y-3 pl-6 border-l-2 border-primary/20">
                <div className="space-y-2">
                  <Label htmlFor="doc-title">문서 제목</Label>
                  <Input
                    id="doc-title"
                    value={documentTitle}
                    onChange={(e) => setDocumentTitle(e.target.value)}
                    placeholder="문서 제목을 입력하세요"
                    data-testid="input-doc-title"
                  />
                </div>
                
                <div className="space-y-2">
                  <Label htmlFor="category">카테고리</Label>
                  <Select value={selectedCategory} onValueChange={setSelectedCategory}>
                    <SelectTrigger id="category" data-testid="select-kb-category">
                      <SelectValue placeholder="카테고리 선택" />
                    </SelectTrigger>
                    <SelectContent>
                      {KNOWLEDGE_CATEGORIES.map((cat) => (
                        <SelectItem key={cat.id} value={cat.id}>
                          {cat.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={handleCancelUpload} data-testid="button-cancel-upload">
              취소
            </Button>
            <Button onClick={handleConfirmUpload} data-testid="button-confirm-upload">
              업로드
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
