import { useState, useCallback, useEffect, useMemo, lazy, Suspense } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { 
  FileText, 
  Search, 
  Download, 
  Clock,
  Loader2,
  ChevronUp,
  ChevronDown,
  File,
  FileSpreadsheet,
  FileCode,
  FileImage,
  FolderOpen,
  Network,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useDebounce } from "@/hooks/use-debounce";

const KnowledgeGraphViewer = lazy(() => import("@/components/knowledge-graph-viewer"));

interface SearchResult {
  id: string;
  title: string;
  content?: string;
  snippet: string;
  fileType: string;
  category: string;
  similarity: number;
  createdAt: string;
  chunkIndex?: number;
  totalChunks?: number;
}

interface SearchResponse {
  query: string;
  correctedQuery?: string;
  expandedQueries?: string[];
  results: SearchResult[];
  totalCount: number;
  usedFallback?: boolean;
}

interface DocumentPreview {
  id: string;
  title: string;
  content: string;
  fileType: string;
  category: string;
  createdAt: string;
  isIndexed: boolean;
}

type SortOption = "relevance" | "date_desc" | "date_asc" | "title";

const FILE_TYPE_CONFIG: Record<string, { label: string; icon: typeof FileText; color: string }> = {
  pdf: { label: "PDF", icon: FileText, color: "text-red-500" },
  docx: { label: "Word", icon: FileText, color: "text-blue-500" },
  doc: { label: "Word", icon: FileText, color: "text-blue-500" },
  xlsx: { label: "Excel", icon: FileSpreadsheet, color: "text-green-500" },
  xls: { label: "Excel", icon: FileSpreadsheet, color: "text-green-500" },
  csv: { label: "CSV", icon: FileSpreadsheet, color: "text-green-600" },
  txt: { label: "Text", icon: File, color: "text-gray-500" },
  "text/plain": { label: "Text", icon: File, color: "text-gray-500" },
  json: { label: "JSON", icon: FileCode, color: "text-yellow-500" },
  html: { label: "HTML", icon: FileCode, color: "text-orange-500" },
  png: { label: "Image", icon: FileImage, color: "text-purple-500" },
  jpg: { label: "Image", icon: FileImage, color: "text-purple-500" },
  jpeg: { label: "Image", icon: FileImage, color: "text-purple-500" },
};

const CATEGORY_CONFIG: Record<string, { label: string; color: string }> = {
  "매뉴얼": { label: "매뉴얼", color: "bg-blue-500" },
  "법령": { label: "법령", color: "bg-purple-500" },
  "지침": { label: "지침", color: "bg-green-500" },
  "기술자료": { label: "기술자료", color: "bg-orange-500" },
  "논문": { label: "논문", color: "bg-cyan-500" },
  "문서 작성": { label: "문서 작성", color: "bg-indigo-500" },
  "보고서": { label: "보고서", color: "bg-teal-500" },
  "기타": { label: "기타", color: "bg-gray-500" },
};

export default function KnowledgeBasePage() {
  const { toast } = useToast();
  const [accessCode, setAccessCode] = useState("");
  const [accessError, setAccessError] = useState("");
  const { data: knowledgeSession, refetch: refreshKnowledgeSession } = useQuery<{
    membership: { id: string; organizationName: string } | null;
  }>({ queryKey: ["/api/knowledge/session"], refetchInterval: 30_000 });
  const accessMutation = useMutation({
    mutationFn: async (token: string | null) => {
      const response = await fetch("/api/knowledge/session", token ? {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }),
      } : { method: "DELETE" });
      if (!response.ok) throw new Error((await response.json()).error || "조직 인증에 실패했습니다.");
    },
    onSuccess: async () => {
      setAccessCode("");
      setAccessError("");
      setPreviewDoc(null);
      await refreshKnowledgeSession();
    },
    onError: (error) => setAccessError(error instanceof Error ? error.message : "조직 인증에 실패했습니다."),
  });
  const [searchQuery, setSearchQuery] = useState("");
  const [previewDoc, setPreviewDoc] = useState<DocumentPreview | null>(null);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);

  const membershipId = knowledgeSession?.membership?.id ?? null;
  useEffect(() => {
    setPreviewDoc(null);
    setIsPreviewOpen(false);
  }, [membershipId]);
  const [sortBy, setSortBy] = useState<SortOption>("relevance");
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [selectedFileTypes, setSelectedFileTypes] = useState<string[]>([]);
  const [isCategoryOpen, setIsCategoryOpen] = useState(true);
  const [isFileTypeOpen, setIsFileTypeOpen] = useState(true);
  
  const debouncedQuery = useDebounce(searchQuery, 500);

  const hasSearchQuery = debouncedQuery.trim().length > 0;
  
  // 등록된 파일 형식 목록 조회 (필터용)
  const { data: availableFileTypes } = useQuery<{ fileTypes: string[]; categories: string[] }>({
    queryKey: ["/api/knowledge/filters", knowledgeSession?.membership?.id ?? null],
    queryFn: async () => {
      const res = await fetch('/api/knowledge/filters');
      if (!res.ok) throw new Error('Failed to load filters');
      return res.json();
    },
  });

  const { data: searchData, isLoading, isFetching } = useQuery<SearchResponse>({
    queryKey: ["/api/knowledge/search", membershipId, { q: debouncedQuery, fileTypes: selectedFileTypes, categories: selectedCategories }],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set('q', debouncedQuery);
      params.set('limit', '50');
      if (selectedFileTypes.length > 0) {
        params.set('fileTypes', selectedFileTypes.join(','));
      }
      if (selectedCategories.length > 0) {
        params.set('categories', selectedCategories.join(','));
      }
      const res = await fetch(`/api/knowledge/search?${params.toString()}`);
      if (!res.ok) throw new Error('Search failed');
      return res.json();
    },
    enabled: hasSearchQuery,
  });

  const previewMutation = useMutation({
    mutationFn: async (docId: string) => {
      const res = await fetch(`/api/knowledge/documents/${docId}/preview`);
      if (!res.ok) throw new Error('Preview failed');
      return res.json() as Promise<DocumentPreview>;
    },
    onSuccess: (data) => {
      setPreviewDoc(data);
      setIsPreviewOpen(true);
    },
    onError: () => {
      toast({ title: "미리보기 로드 실패", variant: "destructive" });
    },
  });

  const handlePreview = useCallback((docId: string) => {
    previewMutation.mutate(docId);
  }, [previewMutation]);

  const handleDownload = useCallback((docId: string) => {
    window.open(`/api/knowledge/documents/${docId}/download`, '_blank');
  }, []);

  const handleSearch = useCallback(() => {
    // 검색 버튼 클릭 시 즉시 검색 (이미 debounce되어 있음)
  }, []);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleSearch();
    }
  }, [handleSearch]);

  const toggleCategory = useCallback((category: string) => {
    setSelectedCategories(prev => 
      prev.includes(category) 
        ? prev.filter(c => c !== category)
        : [...prev, category]
    );
  }, []);

  const toggleFileType = useCallback((fileType: string) => {
    setSelectedFileTypes(prev => 
      prev.includes(fileType) 
        ? prev.filter(f => f !== fileType)
        : [...prev, fileType]
    );
  }, []);

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString("ko-KR", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  };

  const getFileTypeConfig = (fileType: string) => {
    const type = fileType.toLowerCase();
    return FILE_TYPE_CONFIG[type] || { label: fileType.toUpperCase(), icon: File, color: "text-gray-500" };
  };

  const getCategoryConfig = (category: string) => {
    return CATEGORY_CONFIG[category] || { label: category, color: "bg-gray-500" };
  };

  // 필터링 및 정렬된 결과
  const filteredAndSortedResults = useMemo(() => {
    let results = searchData?.results || [];
    
    // 정렬 (필터링은 서버에서 처리됨)
    const sorted = [...results];
    switch (sortBy) {
      case "date_desc":
        sorted.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        break;
      case "date_asc":
        sorted.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
        break;
      case "title":
        sorted.sort((a, b) => a.title.localeCompare(b.title, 'ko'));
        break;
      case "relevance":
      default:
        sorted.sort((a, b) => b.similarity - a.similarity);
        break;
    }
    
    return sorted;
  }, [searchData?.results, sortBy]);

  const totalResults = searchData?.results?.length || 0;
  const displayedResults = filteredAndSortedResults.length;

  return (
    <Tabs defaultValue="search" className="flex flex-col h-full bg-background">
      <div className="flex items-center border-b px-4 py-1 shrink-0">
        <TabsList>
          <TabsTrigger value="search" data-testid="tab-search">
            <Search className="h-4 w-4 mr-1.5" />
            문서 검색
          </TabsTrigger>
          <TabsTrigger value="graph" data-testid="tab-graph">
            <Network className="h-4 w-4 mr-1.5" />
            Knowledge Graph
          </TabsTrigger>
        </TabsList>
      </div>

      <TabsContent value="graph" className="flex-1 p-4 m-0 overflow-auto">
        <Suspense fallback={
          <div className="flex items-center justify-center h-96 gap-2">
            <Loader2 className="h-6 w-6 animate-spin" />
            <span>Loading graph viewer...</span>
          </div>
        }>
          <KnowledgeGraphViewer />
        </Suspense>
      </TabsContent>

      <TabsContent value="search" className="flex-1 m-0 overflow-hidden">
    <div className="flex h-full">
      <div className="w-64 flex-shrink-0 border-r bg-card/30">
        <ScrollArea className="h-full">
          <div className="p-4 space-y-4">
            {/* Source/Category 필터 */}
            <Collapsible open={isCategoryOpen} onOpenChange={setIsCategoryOpen}>
              <CollapsibleTrigger className="flex items-center justify-between w-full py-2 text-sm font-semibold hover:bg-muted/50 rounded px-2">
                <span>분류</span>
                {isCategoryOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </CollapsibleTrigger>
              <CollapsibleContent className="pt-2 space-y-1">
                {(availableFileTypes?.categories || []).map((category) => {
                  const config = getCategoryConfig(category);
                  return (
                    <label
                      key={category}
                      className="flex items-center gap-2 px-2 py-1.5 rounded cursor-pointer hover:bg-muted/50 text-sm"
                    >
                      <Checkbox
                        checked={selectedCategories.includes(category)}
                        onCheckedChange={() => toggleCategory(category)}
                        data-testid={`filter-category-${category}`}
                      />
                      <span className="flex-1">{config.label}</span>
                    </label>
                  );
                })}
              </CollapsibleContent>
            </Collapsible>

            {/* Filetype 필터 */}
            <Collapsible open={isFileTypeOpen} onOpenChange={setIsFileTypeOpen}>
              <CollapsibleTrigger className="flex items-center justify-between w-full py-2 text-sm font-semibold hover:bg-muted/50 rounded px-2">
                <span>파일 형식</span>
                {isFileTypeOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </CollapsibleTrigger>
              <CollapsibleContent className="pt-2 space-y-1">
                {(availableFileTypes?.fileTypes || []).map((fileType) => {
                  const config = getFileTypeConfig(fileType);
                  return (
                    <label
                      key={fileType}
                      className="flex items-center gap-2 px-2 py-1.5 rounded cursor-pointer hover:bg-muted/50 text-sm"
                    >
                      <Checkbox
                        checked={selectedFileTypes.includes(fileType)}
                        onCheckedChange={() => toggleFileType(fileType)}
                        data-testid={`filter-filetype-${fileType}`}
                      />
                      <span className="flex-1">{config.label}</span>
                    </label>
                  );
                })}
              </CollapsibleContent>
            </Collapsible>
          </div>
        </ScrollArea>
      </div>

      {/* 메인 컨텐츠 영역 */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* 검색창 */}
        <div className="flex-shrink-0 p-4 border-b">
          <div className="flex gap-2">
            <form className="mb-3 flex flex-wrap items-center gap-2" onSubmit={(event) => {
              event.preventDefault();
              if (accessCode.trim()) accessMutation.mutate(accessCode.trim());
            }}>
              {knowledgeSession?.membership ? (
                <>
                  <span className="text-sm">{knowledgeSession.membership.organizationName}</span>
                  <Button type="button" variant="outline" size="sm" disabled={accessMutation.isPending}
                    onClick={() => accessMutation.mutate(null)}>조직 연결 해제</Button>
                </>
              ) : (
                <>
                  <Input className="w-56" type="password" autoComplete="off" aria-label="조직 액세스 코드"
                    placeholder="조직 액세스 코드" value={accessCode} onChange={(event) => setAccessCode(event.target.value)} />
                  <Button type="submit" variant="outline" size="sm" disabled={!accessCode.trim() || accessMutation.isPending}>
                    조직 연결
                  </Button>
                </>
              )}
              {accessError && <span role="alert" className="text-sm text-destructive">{accessError}</span>}
            </form>
            <div className="relative flex-1">
              <Input
                placeholder="Search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={handleKeyDown}
                className="pr-10 h-10"
                data-testid="input-knowledge-search"
              />
              {isFetching && (
                <Loader2 className="absolute right-3 top-1/2 transform -translate-y-1/2 h-4 w-4 animate-spin text-muted-foreground" />
              )}
            </div>
            <Button 
              onClick={handleSearch}
              className="h-10 px-4"
              data-testid="button-search"
            >
              <Search className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* 결과 헤더 */}
        <div className="flex-shrink-0 px-4 py-3 border-b flex items-center justify-between gap-4">
          <div className="text-sm text-muted-foreground">
            {isLoading ? (
              <span>검색 중...</span>
            ) : (
              <span>
                Results <strong>1-{displayedResults}</strong> of <strong>{totalResults}</strong>
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Sort by:</span>
            <Select value={sortBy} onValueChange={(v) => setSortBy(v as SortOption)}>
              <SelectTrigger className="w-32 h-8" data-testid="select-sort">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="relevance">Relevance</SelectItem>
                <SelectItem value="date_desc">최신순</SelectItem>
                <SelectItem value="date_asc">오래된순</SelectItem>
                <SelectItem value="title">제목순</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* 결과 리스트 */}
        <ScrollArea className="flex-1">
          <div className="p-4">
            {isLoading ? (
              <div className="flex items-center justify-center py-20">
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
              </div>
            ) : filteredAndSortedResults.length === 0 ? (
              <div className="text-center py-20 text-muted-foreground">
                {hasSearchQuery ? (
                  <div>
                    <FolderOpen className="h-16 w-16 mx-auto mb-4 opacity-30" />
                    <p className="text-lg">검색 결과가 없습니다.</p>
                    <p className="text-sm mt-2">다른 키워드로 검색하거나 필터를 조정해보세요.</p>
                  </div>
                ) : totalResults === 0 ? (
                  <div>
                    <Search className="h-16 w-16 mx-auto mb-4 opacity-30" />
                    <p className="text-lg">문서를 검색하세요.</p>
                    <p className="text-sm mt-2">키워드, 제목, 내용으로 검색할 수 있습니다.</p>
                  </div>
                ) : (
                  <div>
                    <FolderOpen className="h-16 w-16 mx-auto mb-4 opacity-30" />
                    <p className="text-lg">선택한 필터에 맞는 결과가 없습니다.</p>
                    <Button 
                      variant="ghost" 
                      onClick={() => { setSelectedCategories([]); setSelectedFileTypes([]); }}
                      className="mt-2 text-primary underline"
                    >
                      필터 초기화
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                {filteredAndSortedResults.map((doc) => {
                  const fileConfig = getFileTypeConfig(doc.fileType);
                  const categoryConfig = getCategoryConfig(doc.category);
                  const FileIcon = fileConfig.icon;
                  
                  return (
                    <div
                      key={doc.id}
                      className="group cursor-pointer"
                      onClick={() => handlePreview(doc.id)}
                      data-testid={`search-result-${doc.id}`}
                    >
                      {/* Category 태그 */}
                      <div className="mb-2">
                        <Badge 
                          className={`${categoryConfig.color} text-white text-xs px-2 py-0.5`}
                        >
                          {categoryConfig.label}
                        </Badge>
                      </div>
                      
                      {/* 제목 */}
                      <div className="flex items-start gap-3 mb-2">
                        <FileIcon className={`h-5 w-5 mt-0.5 flex-shrink-0 ${fileConfig.color}`} />
                        <h3 className="text-base font-medium text-primary group-hover:underline">
                          {doc.title}
                        </h3>
                      </div>
                      
                      {/* Snippet */}
                      {doc.snippet && (
                        <p className="text-sm text-muted-foreground mb-2 line-clamp-2 pl-8">
                          {doc.snippet}
                        </p>
                      )}
                      
                      {/* 메타데이터 + 다운로드 */}
                      <div className="flex items-center justify-between pl-8">
                        <div className="flex items-center gap-4 text-xs text-muted-foreground">
                          <span className="flex items-center gap-1">
                            <span className="font-medium">source type:</span> 
                            <span className="text-foreground/70">{categoryConfig.label}</span>
                          </span>
                          <span className="flex items-center gap-1">
                            <span className="font-medium">Filetype:</span> 
                            <span className="text-foreground/70">{fileConfig.label}</span>
                          </span>
                          <span className="flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            <span className="text-foreground/70">{formatDate(doc.createdAt)}</span>
                          </span>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDownload(doc.id);
                          }}
                          className="text-xs"
                          data-testid={`button-download-${doc.id}`}
                        >
                          <Download className="h-3 w-3 mr-1" />
                          다운로드
                        </Button>
                      </div>
                      
                      {/* 구분선 */}
                      <div className="mt-4 border-b" />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </ScrollArea>
      </div>

      {/* 미리보기 모달 */}
      <Dialog open={isPreviewOpen} onOpenChange={setIsPreviewOpen}>
        <DialogContent className="max-w-4xl max-h-[85vh] flex flex-col">
          <DialogHeader className="flex-shrink-0">
            <DialogTitle className="flex items-center gap-2">
              <FileText className="h-5 w-5 text-blue-500" />
              {previewDoc?.title || '문서 미리보기'}
            </DialogTitle>
          </DialogHeader>
          
          {previewDoc && (
            <div className="flex-1 overflow-hidden flex flex-col">
              <div className="flex items-center gap-3 pb-4 border-b flex-shrink-0 flex-wrap">
                <Badge className={`${getCategoryConfig(previewDoc.category).color} text-white`}>
                  {getCategoryConfig(previewDoc.category).label}
                </Badge>
                <Badge variant="secondary">{previewDoc.fileType.toUpperCase()}</Badge>
                <span className="text-sm text-muted-foreground flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  {formatDate(previewDoc.createdAt)}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleDownload(previewDoc.id)}
                  className="ml-auto"
                  data-testid="button-download-preview"
                >
                  <Download className="h-4 w-4 mr-2" />
                  다운로드
                </Button>
              </div>
              
              <ScrollArea className="flex-1 mt-4">
                <div className="prose prose-sm dark:prose-invert max-w-none whitespace-pre-wrap">
                  {previewDoc.content || '내용 없음'}
                </div>
              </ScrollArea>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
      </TabsContent>
    </Tabs>
  );
}
