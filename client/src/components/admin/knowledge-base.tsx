import { useState, useEffect, useRef, useCallback } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { BookOpen, CheckCircle, ChevronDown, ChevronRight, FileText, FolderOpen, Loader2, Plus, RefreshCw, Trash2, Upload, X, XCircle } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { SasDocument } from "@shared/schema";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";

interface UploadProgress {
  jobId: string;
  stage: string;
  percent: number;
  detail: string;
  completed: boolean;
  error?: string;
}

const STAGE_LABELS: Record<string, string> = {
  indexing_start: "인덱싱 준비",
  embedding: "벡터 임베딩",
  graph_rag: "그래프 RAG",
  file_done: "파일 완료",
  file_error: "오류 발생",
  completed: "완료",
};

function useUploadProgress(jobId: string | null) {
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);

  useEffect(() => {
    if (!jobId) {
      setProgress(null);
      return;
    }

    const es = new EventSource(`/api/sas/documents/upload-progress/${jobId}`);
    eventSourceRef.current = es;

    es.onmessage = (event) => {
      try {
        const data: UploadProgress = JSON.parse(event.data);
        setProgress(data);
        if (data.completed) {
          es.close();
        }
      } catch {}
    };

    es.onerror = () => {
      es.close();
    };

    return () => {
      es.close();
      eventSourceRef.current = null;
    };
  }, [jobId]);

  const clear = useCallback(() => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
    setProgress(null);
  }, []);

  return { progress, clear };
}

export function KnowledgeBase() {
  const { toast } = useToast();
  const [showForm, setShowForm] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [expandedCategories, setExpandedCategories] = useState<string[]>(["매뉴얼", "법령", "지침", "기술자료", "논문"]);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [uploadMode, setUploadMode] = useState<"file" | "text">("file");
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const { progress, clear: clearProgress } = useUploadProgress(activeJobId);
  const [newDocument, setNewDocument] = useState({
    visibility: "admin" as SasDocument["visibility"],
    title: "",
    category: "매뉴얼",
    content: "",
    fileType: "PDF",
    size: "0 KB",
    isIndexed: true,
  });

  const { data: documents = [], isLoading } = useQuery<SasDocument[]>({
    queryKey: ["/api/sas/documents"],
  });

  useEffect(() => {
    if (progress?.completed) {
      queryClient.invalidateQueries({ queryKey: ["/api/sas/documents"] });
      queryClient.invalidateQueries({ queryKey: ["/api/knowledge/documents"] });
    }
  }, [progress?.completed]);


  const createMutation = useMutation({
    mutationFn: async (data: typeof newDocument) => {
      return apiRequest("/api/sas/documents", {
        method: "POST",
        body: JSON.stringify(data),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sas/documents"] });
      queryClient.invalidateQueries({ queryKey: ["/api/knowledge/documents"] });
      resetForm();
      toast({
        title: "문서 추가 완료",
        description: "지식 문서가 성공적으로 추가되었습니다.",
      });
    },
    onError: () => {
      toast({
        title: "오류",
        description: "문서 추가 중 오류가 발생했습니다.",
        variant: "destructive",
      });
    },
  });

  const uploadFileMutation = useMutation({
    mutationFn: async (formData: FormData) => {
      const response = await fetch("/api/sas/documents/upload", {
        method: "POST",
        body: formData,
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "파일 업로드 실패");
      }
      return response.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/sas/documents"] });
      queryClient.invalidateQueries({ queryKey: ["/api/knowledge/documents"] });
      
      if (data.jobId) {
        setActiveJobId(data.jobId);
        setShowForm(false);
      } else {
        resetForm();
      }
      
      let description = data.message || "파일이 성공적으로 업로드되었습니다.";
      
      if (data.ocrCorrected && data.ocrCorrections > 0) {
        toast({
          title: "OCR 자동 교정 완료",
          description: `${description}`,
        });
      } else {
        toast({
          title: "파일 업로드 완료",
          description: description,
        });
      }
    },
    onError: (error: Error) => {
      toast({
        title: "업로드 실패",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      return apiRequest(`/api/sas/documents/${id}`, {
        method: "DELETE",
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sas/documents"] });
      queryClient.invalidateQueries({ queryKey: ["/api/knowledge/documents"] });
      toast({
        title: "문서 삭제 완료",
        description: "문서가 성공적으로 삭제되었습니다.",
      });
    },
  });

  const orgApi = "/api/admin/knowledge-organizations";
  const secureAccess = globalThis.isSecureContext;
  const [orgName, setOrgName] = useState("");
  const [orgId, setOrgId] = useState("");
  const [memberLabel, setMemberLabel] = useState("");
  const [issuedToken, setIssuedToken] = useState("");
  const { data: organizations = [] } = useQuery<{ id: string; name: string }[]>({
    queryKey: [orgApi], enabled: secureAccess,
  });
  const { data: members = [] } = useQuery<{ id: string; label: string; revokedAt: string | null; expiresAt: string }[]>({
    queryKey: [`${orgApi}/${orgId}/members`], enabled: secureAccess && !!orgId,
  });
  const createOrganization = useMutation({
    mutationFn: async () => {
      const response = await apiRequest(orgApi, { method: "POST", body: JSON.stringify({ name: orgName.trim() }) });
      return response.json();
    },
    onSuccess: (org) => {
      setOrgId(org.id);
      setOrgName("");
      void queryClient.invalidateQueries({ queryKey: [orgApi] });
    },
    onError: () => toast({ title: "조직을 등록하지 못했습니다.", variant: "destructive" }),
  });
  const issueMembership = useMutation({
    mutationFn: async () => {
      const response = await apiRequest(`${orgApi}/${orgId}/members`, {
        method: "POST", body: JSON.stringify({ label: memberLabel.trim(), days: 30 }),
      });
      return response.json();
    },
    onSuccess: ({ token }) => {
      setIssuedToken(token);
      setMemberLabel("");
      void queryClient.invalidateQueries({ queryKey: [`${orgApi}/${orgId}/members`] });
    },
    onError: () => toast({ title: "조직 코드를 발급하지 못했습니다.", variant: "destructive" }),
  });
  const revokeMembership = useMutation({
    mutationFn: (id: string) => apiRequest(`${orgApi}/${orgId}/members/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setIssuedToken("");
      void queryClient.invalidateQueries({ queryKey: [`${orgApi}/${orgId}/members`] });
    },
    onError: () => toast({ title: "조직 코드를 회수하지 못했습니다.", variant: "destructive" }),
  });

  const visibilityMutation = useMutation({
    mutationFn: ({ id, visibility, organizationId }: Pick<SasDocument, "id" | "visibility"> & { organizationId?: string }) =>
      apiRequest(`/api/knowledge/documents/${encodeURIComponent(id)}/visibility`, {
        method: "PATCH", body: JSON.stringify({ visibility, organizationId }),
      }),
    onSuccess: () => {
      for (const key of ["/api/sas/documents", "/api/knowledge/documents", "/api/knowledge/search"]) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
    onError: () => toast({ title: "문서 공개 범위를 변경하지 못했습니다.", variant: "destructive" }),
  });

  const toggleIndexMutation = useMutation({
    mutationFn: async ({ id, isIndexed }: { id: string; isIndexed: boolean }) => {
      return apiRequest(`/api/sas/documents/${id}/index`, {
        method: "PUT",
        body: JSON.stringify({ isIndexed }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sas/documents"] });
      queryClient.invalidateQueries({ queryKey: ["/api/knowledge/documents"] });
    },
  });

  const resetForm = () => {
    setShowForm(false);
    setSelectedFiles([]);
    setUploadMode("file");
    setNewDocument({
      visibility: "admin",
      title: "",
      category: "매뉴얼",
      content: "",
      fileType: "PDF",
      size: "0 KB",
      isIndexed: true,
    });
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    
    // 최대 10개 제한
    if (files.length > 10) {
      toast({
        title: "파일 개수 초과",
        description: "한 번에 최대 10개 파일까지 업로드 가능합니다.",
        variant: "destructive",
      });
      e.target.value = "";
      return;
    }
    
    const maxSize = 500 * 1024 * 1024; // 500MB
    const allowedExtensions = ['.pdf', '.txt', '.doc', '.docx', '.ppt', '.pptx', '.png', '.jpg', '.jpeg', '.gif', '.bmp', '.xlsx', '.xls', '.csv'];
    const imageExtensions = ['.png', '.jpg', '.jpeg', '.gif', '.bmp'];
    let hasImageFile = false;
    
    for (const file of files) {
      if (file.size > maxSize) {
        toast({
          title: "파일 크기 초과",
          description: `${file.name}: 파일 크기는 500MB 이하여야 합니다.`,
          variant: "destructive",
        });
        e.target.value = "";
        return;
      }

      const fileExtension = '.' + file.name.split('.').pop()?.toLowerCase();
      
      if (!allowedExtensions.includes(fileExtension)) {
        toast({
          title: "지원되지 않는 파일 형식",
          description: `${file.name}: PDF, TXT, DOC, DOCX, PPT, PPTX, Excel, 이미지 파일만 업로드 가능합니다.`,
          variant: "destructive",
        });
        e.target.value = "";
        return;
      }

      if (imageExtensions.includes(fileExtension)) {
        hasImageFile = true;
      }
    }

    if (hasImageFile) {
      toast({
        title: "이미지 파일 포함",
        description: "이미지는 OCR(광학 문자 인식)을 통해 텍스트를 추출합니다. 처리 시간이 다소 소요될 수 있습니다.",
      });
    }

    setSelectedFiles(files);
  };

  const handleSubmit = () => {
    if (uploadMode === "file") {
      if (selectedFiles.length === 0) {
        toast({
          title: "입력 오류",
          description: "업로드할 파일을 선택해주세요.",
          variant: "destructive",
        });
        return;
      }

      // 단일 파일인 경우에만 제목 필수
      if (selectedFiles.length === 1 && !newDocument.title) {
        toast({
          title: "입력 오류",
          description: "문서 제목은 필수 입력 항목입니다.",
          variant: "destructive",
        });
        return;
      }

      const formData = new FormData();
      for (const file of selectedFiles) {
        formData.append("files", file);
      }
      if (newDocument.title) {
        formData.append("title", newDocument.title);
      }
      formData.append("category", newDocument.category);
      formData.append("visibility", newDocument.visibility);
      formData.append("isIndexed", "true");
      
      uploadFileMutation.mutate(formData);
    } else {
      if (!newDocument.content) {
        toast({
          title: "입력 오류",
          description: "문서 내용은 필수 입력 항목입니다.",
          variant: "destructive",
        });
        return;
      }

      const size = new Blob([newDocument.content]).size;
      const sizeKB = (size / 1024).toFixed(2);
      
      createMutation.mutate({
        ...newDocument,
        size: `${sizeKB} KB`,
      });
    }
  };

  const CATEGORIES = ["매뉴얼", "법령", "지침", "기술자료", "논문"];
  
  const filteredDocuments = documents.filter(doc => {
    const matchesCategory = categoryFilter === "all" || doc.category === categoryFilter;
    return matchesCategory;
  });

  const documentsByCategory = CATEGORIES.reduce((acc, category) => {
    acc[category] = filteredDocuments.filter(doc => doc.category === category);
    return acc;
  }, {} as Record<string, typeof documents>);

  const toggleCategory = (category: string) => {
    setExpandedCategories(prev => 
      prev.includes(category) 
        ? prev.filter(c => c !== category)
        : [...prev, category]
    );
  };

  const totalSize = documents.reduce((acc, doc) => {
    const match = doc.size.match(/(\d+\.?\d*)\s*(KB|MB)/);
    if (match) {
      const value = parseFloat(match[1]);
      const unit = match[2];
      return acc + (unit === "MB" ? value * 1024 : value);
    }
    return acc;
  }, 0);

  const indexedCount = documents.filter(doc => doc.isIndexed).length;

  if (isLoading) {
    return <div className="text-center py-8">로딩 중...</div>;
  }

  return (
    <div className="space-y-6">
      {!showForm && (
        <>
          <div className="flex items-center justify-between gap-4">
            {secureAccess && (
            <details className="rounded border p-3">
              <summary className="cursor-pointer font-medium">조직 및 액세스 코드</summary>
              <div className="mt-3 space-y-2">
                <div className="flex gap-2">
                  <Input aria-label="새 조직 이름" placeholder="새 조직 이름" value={orgName} onChange={(e) => setOrgName(e.target.value)} />
                  <Button type="button" variant="outline" disabled={!orgName.trim() || createOrganization.isPending} onClick={() => createOrganization.mutate()}>조직 등록</Button>
                </div>
                <Select value={orgId} onValueChange={(value) => { setOrgId(value); setIssuedToken(""); }}>
                  <SelectTrigger aria-label="코드를 발급할 조직"><SelectValue placeholder="조직 선택" /></SelectTrigger>
                  <SelectContent>{organizations.map((org) => <SelectItem key={org.id} value={org.id}>{org.name}</SelectItem>)}</SelectContent>
                </Select>
                {orgId && <>
                  <div className="flex gap-2">
                    <Input aria-label="멤버 이름" placeholder="멤버 이름" value={memberLabel} onChange={(e) => setMemberLabel(e.target.value)} />
                    <Button type="button" variant="outline" disabled={!memberLabel.trim() || issueMembership.isPending} onClick={() => issueMembership.mutate()}>30일 코드 발급</Button>
                  </div>
                  {issuedToken && <Input aria-label="이번에 발급한 코드" value={issuedToken} readOnly onFocus={(e) => e.currentTarget.select()} />}
                  {members.map((member) => <div key={member.id} className="flex items-center justify-between text-sm">
                    <span>{member.label}</span>
                    <Button type="button" size="sm" variant="ghost" disabled={!!member.revokedAt || revokeMembership.isPending} onClick={() => revokeMembership.mutate(member.id)}>{member.revokedAt ? "회수됨" : "코드 회수"}</Button>
                  </div>)}
                </>}
              </div>
            </details>
          )}
          <div>
              <h2 className="text-xl font-semibold mb-2" data-testid="text-knowledge-title">
                지식베이스 관리
              </h2>
              <p className="text-sm text-muted-foreground">
                AI 학습을 위한 SAS 문서 및 지식 관리
              </p>
            </div>
            <Button onClick={() => setShowForm(true)} data-testid="button-upload-document">
              <Upload className="mr-2 h-4 w-4" />
              지식 문서 추가
            </Button>
          </div>

          {progress && (
            <Card data-testid="card-upload-progress">
              <CardContent className="p-4 space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    {progress.completed ? (
                      progress.error ? (
                        <XCircle className="h-5 w-5 text-destructive shrink-0" />
                      ) : (
                        <CheckCircle className="h-5 w-5 text-green-600 shrink-0" />
                      )
                    ) : (
                      <Loader2 className="h-5 w-5 animate-spin text-primary shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-sm">
                          {progress.completed ? "인덱싱 완료" : "인덱싱 진행 중"}
                        </span>
                        <Badge variant="secondary" className="text-xs">
                          {STAGE_LABELS[progress.stage] || progress.stage}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground truncate mt-0.5" data-testid="text-progress-detail">
                        {progress.detail}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-sm font-bold tabular-nums" data-testid="text-progress-percent">
                      {progress.percent}%
                    </span>
                    {progress.completed && (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => {
                          clearProgress();
                          setActiveJobId(null);
                          queryClient.invalidateQueries({ queryKey: ["/api/sas/documents"] });
                        }}
                        data-testid="button-dismiss-progress"
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>
                <Progress
                  value={progress.percent}
                  className="h-2"
                  data-testid="progress-bar-upload"
                />
              </CardContent>
            </Card>
          )}

          <Card data-testid="card-filter">
            <CardContent className="pt-6">
              <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                <SelectTrigger className="w-48" data-testid="select-category-filter">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">전체 카테고리</SelectItem>
                  <SelectItem value="매뉴얼">매뉴얼</SelectItem>
                  <SelectItem value="법령">법령</SelectItem>
                  <SelectItem value="지침">지침</SelectItem>
                  <SelectItem value="기술자료">기술자료</SelectItem>
                  <SelectItem value="논문">논문</SelectItem>
                </SelectContent>
              </Select>
            </CardContent>
          </Card>

          <Card data-testid="card-document-tree">
            <CardContent className="pt-6">
              <div className="space-y-2">
                {CATEGORIES.map((category) => {
                  const categoryDocs = documentsByCategory[category] || [];
                  const isExpanded = expandedCategories.includes(category);
                  
                  if (categoryFilter !== "all" && categoryFilter !== category) {
                    return null;
                  }

                  return (
                    <Collapsible
                      key={category}
                      open={isExpanded}
                      onOpenChange={() => toggleCategory(category)}
                    >
                      <CollapsibleTrigger
                        className="flex items-center gap-2 w-full p-2 rounded-lg hover-elevate text-left"
                        data-testid={`trigger-category-${category}`}
                      >
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4 text-muted-foreground" />
                        ) : (
                          <ChevronRight className="h-4 w-4 text-muted-foreground" />
                        )}
                        <FolderOpen className="h-4 w-4 text-primary" />
                        <span className="font-medium">{category}</span>
                        <Badge variant="secondary" className="ml-auto">
                          {categoryDocs.length}
                        </Badge>
                      </CollapsibleTrigger>
                      <CollapsibleContent>
                        <div className="ml-6 mt-1 space-y-1 border-l-2 border-muted pl-4">
                          {categoryDocs.length === 0 ? (
                            <p className="text-sm text-muted-foreground py-2">
                              등록된 문서가 없습니다.
                            </p>
                          ) : (
                            categoryDocs.map((doc) => (
                                <div
                                  key={doc.id}
                                  className="p-2 rounded-lg hover-elevate group"
                                  data-testid={`tree-doc-${doc.id}`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 flex-1 min-w-0">
                                      <FileText className="h-4 w-4 text-muted-foreground shrink-0" />
                                      <div className="flex-1 min-w-0">
                                        <p className="font-medium truncate" data-testid={`text-tree-doc-title-${doc.id}`}>
                                          {doc.title}
                                        </p>
                                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                          <span>{format(new Date(doc.createdAt), "yyyy-MM-dd")}</span>
                                          <span>·</span>
                                          <span>{doc.fileType}</span>
                                          <span>·</span>
                                          <span>{doc.size}</span>
                                        </div>
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-1">
                                      <Select value={doc.visibility === "organization" ? `org:${doc.organizationId}` : doc.visibility} onValueChange={(value) => {
                                        if (value.startsWith("org:")) visibilityMutation.mutate({ id: doc.id, visibility: "organization", organizationId: value.slice(4) });
                                        else if (value === "public" || value === "admin") visibilityMutation.mutate({ id: doc.id, visibility: value });
                                      }} disabled={visibilityMutation.isPending}>
                                        <SelectTrigger className="h-7 w-28" aria-label="문서 공개 범위"><SelectValue /></SelectTrigger>
                                        <SelectContent>
                                          <SelectItem value="public">공개</SelectItem>
                                          <SelectItem value="admin">관리자만</SelectItem>
                                          {organizations.map((organization) => <SelectItem key={organization.id} value={`org:${organization.id}`}>{organization.name}</SelectItem>)}
                                        </SelectContent>
                                      </Select>
                                      <Badge
                                        variant={doc.isIndexed ? "default" : "secondary"}
                                        className="cursor-pointer text-xs"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          toggleIndexMutation.mutate({ id: doc.id, isIndexed: !doc.isIndexed });
                                        }}
                                        data-testid={`badge-tree-status-${doc.id}`}
                                      >
                                        {doc.isIndexed ? "인덱싱됨" : "대기"}
                                      </Badge>
                                      <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-7 w-7 opacity-0 group-hover:opacity-100 transition-opacity"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          deleteMutation.mutate(doc.id);
                                        }}
                                        data-testid={`button-tree-delete-${doc.id}`}
                                      >
                                        <Trash2 className="h-3 w-3" />
                                      </Button>
                                    </div>
                                  </div>
                                </div>
                              ))
                          )}
                        </div>
                      </CollapsibleContent>
                    </Collapsible>
                  );
                })}
              </div>

              {filteredDocuments.length === 0 && categoryFilter === "all" && (
                <div className="text-center py-8">
                  <p className="text-muted-foreground">등록된 문서가 없습니다.</p>
                </div>
              )}
            </CardContent>
          </Card>

          <Card data-testid="card-stats">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <BookOpen className="h-5 w-5" />
                지식베이스 통계
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid gap-4 md:grid-cols-3">
                <div>
                  <div className="text-2xl font-bold" data-testid="text-total-docs">
                    {documents.length}
                  </div>
                  <p className="text-sm text-muted-foreground">총 문서 수</p>
                </div>
                <div>
                  <div className="text-2xl font-bold" data-testid="text-total-size">
                    {(totalSize / 1024).toFixed(2)} MB
                  </div>
                  <p className="text-sm text-muted-foreground">총 용량</p>
                </div>
                <div>
                  <div className="text-2xl font-bold" data-testid="text-indexed-docs">
                    {indexedCount}
                  </div>
                  <p className="text-sm text-muted-foreground">인덱싱 완료</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </>
      )}

      {showForm && (
        <Card>
          <CardContent className="p-6">
            <div className="flex items-center justify-between gap-4 mb-6 border-b pb-4">
              <h2 className="text-xl font-semibold">새 지식 문서 추가</h2>
              <Button
                variant="ghost"
                size="sm"
                onClick={resetForm}
                data-testid="button-cancel-document"
              >
                <X className="mr-2 h-4 w-4" />
                추가 취소
              </Button>
            </div>

            <div className="space-y-6">
              <div className="space-y-2">
                <Label htmlFor="doc-title">문서 제목</Label>
                <Input
                  id="doc-title"
                  value={newDocument.title}
                  onChange={(e) => setNewDocument({ ...newDocument, title: e.target.value })}
                  placeholder="예: SAS PROC SQL 가이드"
                  autoComplete="off"
                  data-testid="input-doc-title"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="doc-category">카테고리</Label>
                <Select
                  value={newDocument.category}
                  onValueChange={(value) => setNewDocument({ ...newDocument, category: value })}
                >
                  <SelectTrigger id="doc-category" data-testid="select-doc-category">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="매뉴얼">매뉴얼</SelectItem>
                    <SelectItem value="법령">법령</SelectItem>
                    <SelectItem value="지침">지침</SelectItem>
                    <SelectItem value="기술자료">기술자료</SelectItem>
                    <SelectItem value="논문">논문</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>입력 방식</Label>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant={uploadMode === "file" ? "default" : "outline"}
                    className="flex-1"
                    onClick={() => {
                      setUploadMode("file");
                      setNewDocument({ ...newDocument, content: "" });
                    }}
                    data-testid="button-mode-file"
                  >
                    <Upload className="mr-2 h-4 w-4" />
                    파일 업로드
                  </Button>
                  <Button
                    type="button"
                    variant={uploadMode === "text" ? "default" : "outline"}
                    className="flex-1"
                    onClick={() => {
                      setUploadMode("text");
                      setSelectedFiles([]);
                    }}
                    data-testid="button-mode-text"
                  >
                    <FileText className="mr-2 h-4 w-4" />
                    텍스트 입력
                  </Button>
                </div>
              </div>

              {uploadMode === "file" ? (
                <div className="space-y-2">
                  <Label htmlFor="doc-file">파일 선택 (최대 10개, 500MB/파일)</Label>
                  <Input
                    id="doc-file"
                    type="file"
                    accept=".pdf,.txt,.doc,.docx,.ppt,.pptx,.png,.jpg,.jpeg,.gif,.bmp,.xlsx,.xls,.csv"
                    onChange={handleFileSelect}
                    multiple
                    data-testid="input-doc-file"
                  />
                  {selectedFiles.length > 0 && (
                    <div className="text-sm text-muted-foreground space-y-1">
                      <p>선택된 파일: {selectedFiles.length}개</p>
                      {selectedFiles.map((file, idx) => (
                        <div key={idx} className="text-xs pl-2">
                          - {file.name} ({(file.size / 1024 / 1024).toFixed(2)} MB)
                        </div>
                      ))}
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">
                    지원 형식: PDF, TXT, DOC, DOCX, PPT, PPTX, Excel, 이미지 (PNG, JPG, GIF, BMP) (최대 500MB/파일, 10개)
                  </p>
                  <p className="text-xs text-muted-foreground">
                    참고: 여러 파일 선택 시 제목은 파일명에서 자동 추출됩니다.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  <Label htmlFor="doc-content">문서 내용</Label>
                  <Textarea
                    id="doc-content"
                    value={newDocument.content}
                    onChange={(e) => setNewDocument({ ...newDocument, content: e.target.value })}
                    placeholder="지식 문서의 내용을 입력하세요..."
                    rows={10}
                    data-testid="input-doc-content"
                  />
                </div>
              )}

              <div className="space-y-2">
                <Label htmlFor="document-visibility">문서 공개 범위</Label>
                <Select value={newDocument.visibility} onValueChange={(visibility: SasDocument["visibility"]) => setNewDocument({ ...newDocument, visibility })}>
                  <SelectTrigger id="document-visibility"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="admin">관리자만</SelectItem>
                    <SelectItem value="public">공개</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <Button
                className="w-full"
                size="lg"
                onClick={handleSubmit}
                disabled={createMutation.isPending || uploadFileMutation.isPending}
                data-testid="button-submit-document"
              >
                <Plus className="mr-2 h-4 w-4" />
                {(createMutation.isPending || uploadFileMutation.isPending) ? "처리 중..." : "지식 문서 추가"}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
