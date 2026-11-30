import { useState, useEffect } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FileText, FolderPlus, Plus, RefreshCw, Trash2, Upload, Calendar, Hash, User, Building, TrendingUp, Search, GitCompare, AlertTriangle, Files, LayoutGrid, BarChart3, CheckSquare, Square } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";
import { ko } from "date-fns/locale";
import type { TrackedDocument, TrackedDocumentCategory } from "@shared/schema";
import { DocumentTrackingVisualization, GraphVisualization } from "../document-tracking-visualization";
import { CytoscapeGraph } from "../cytoscape-graph";
import { DocumentChangeTimeline } from "../document-change-timeline";
import { WeeklyInfographic, generateInfographicFromReport, type InfographicSection } from "../weekly-infographic";
import { QuarterlyInfographic, aggregateWeeklyToQuarterly } from "../quarterly-infographic";
import { AnalysisInfographic, transformToAnalysisData } from "../analysis-infographic";

// 주기별 라벨 헬퍼 함수
function getPeriodLabel(period: string): { numberLabel: string; placeholder: string } {
  switch (period) {
    case "weekly":
      return { numberLabel: "주차 번호", placeholder: "예: 40" };
    case "monthly":
      return { numberLabel: "월", placeholder: "예: 1 (1월)" };
    case "quarterly":
      return { numberLabel: "분기", placeholder: "예: 1 (1분기)" };
    case "yearly":
      return { numberLabel: "연도", placeholder: "예: 2024" };
    case "custom":
      return { numberLabel: "회차 번호", placeholder: "예: 1" };
    default:
      return { numberLabel: "번호", placeholder: "예: 1" };
  }
}

// 주기 한글 표시
function getPeriodDisplayName(period: string): string {
  switch (period) {
    case "weekly": return "주간";
    case "monthly": return "월간";
    case "quarterly": return "분기";
    case "yearly": return "연간";
    case "custom": return "기타";
    default: return period;
  }
}

export function DocumentTracking() {
  const { toast } = useToast();
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [showUploadDialog, setShowUploadDialog] = useState(false);
  const [showCategoryDialog, setShowCategoryDialog] = useState(false);
  const [showBulkUploadDialog, setShowBulkUploadDialog] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadCategoryId, setUploadCategoryId] = useState<string>("");
  const [uploadWeekNumber, setUploadWeekNumber] = useState<string>("");
  const [uploadYear, setUploadYear] = useState<string>("");
  const [uploadProjectName, setUploadProjectName] = useState<string>("");

  // 파일명에서 년도와 월/주차 자동 추출
  const extractDateFromFilename = (filename: string, period: string) => {
    // 패턴들: "25년 12월", "2025년 12월", "25년 40주차", "2025년 40주", "(25년 12월)", "[25-12]" 등
    let year = "";
    let number = "";

    // 년도 추출 패턴
    const yearPatterns = [
      /(\d{2,4})년/,           // 25년, 2025년
      /20(\d{2})/,             // 2025
      /\[(\d{2})-/,            // [25-12]
      /\((\d{2})년/,           // (25년
    ];

    for (const pattern of yearPatterns) {
      const match = filename.match(pattern);
      if (match) {
        let yearNum = match[1];
        // 2자리 년도를 4자리로 변환
        if (yearNum.length === 2) {
          yearNum = "20" + yearNum;
        }
        year = yearNum;
        break;
      }
    }

    // 월/주차/분기 추출 패턴 (period에 따라 다름)
    if (period === "weekly") {
      const weekPatterns = [
        /(\d{1,2})주차/,       // 40주차
        /(\d{1,2})주/,         // 40주
        /[Ww](\d{1,2})/,       // W40, w40
      ];
      for (const pattern of weekPatterns) {
        const match = filename.match(pattern);
        if (match) {
          number = match[1];
          break;
        }
      }
    } else if (period === "monthly") {
      const monthPatterns = [
        /(\d{1,2})월/,         // 12월
        /-(\d{1,2})\]/,        // [25-12]
        /[Mm](\d{1,2})/,       // M12, m12
      ];
      for (const pattern of monthPatterns) {
        const match = filename.match(pattern);
        if (match) {
          number = match[1];
          break;
        }
      }
    } else if (period === "quarterly") {
      const quarterPatterns = [
        /(\d)분기/,            // 1분기
        /[Qq](\d)/,            // Q1, q1
      ];
      for (const pattern of quarterPatterns) {
        const match = filename.match(pattern);
        if (match) {
          number = match[1];
          break;
        }
      }
    } else if (period === "yearly") {
      // 연간의 경우 년도만 사용
      number = year;
    }

    return { year, number };
  };

  // 파일 선택 핸들러
  const handleFileSelect = (file: File | null) => {
    setUploadFile(file);

    if (file && uploadCategoryId) {
      const category = categories.find(c => c.id === uploadCategoryId);
      const period = category?.period || "weekly";
      const extracted = extractDateFromFilename(file.name, period);

      if (extracted.year) {
        setUploadYear(extracted.year);
      }
      if (extracted.number) {
        setUploadWeekNumber(extracted.number);
      }
    }
  };

  // 카테고리 변경 시 파일명에서 다시 추출
  const handleUploadCategoryChange = (categoryId: string) => {
    setUploadCategoryId(categoryId);

    if (uploadFile && categoryId) {
      const category = categories.find(c => c.id === categoryId);
      const period = category?.period || "weekly";
      const extracted = extractDateFromFilename(uploadFile.name, period);

      if (extracted.year) {
        setUploadYear(extracted.year);
      }
      if (extracted.number) {
        setUploadWeekNumber(extracted.number);
      }
    }
  };
  const [uploadAuthor, setUploadAuthor] = useState<string>("");
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newCategoryDescription, setNewCategoryDescription] = useState("");
  const [newCategoryPeriod, setNewCategoryPeriod] = useState<string>("weekly");
  const [analysisFromWeek, setAnalysisFromWeek] = useState<string>("");
  const [analysisToWeek, setAnalysisToWeek] = useState<string>("");

  // 일괄 업로드 상태
  const [bulkFiles, setBulkFiles] = useState<File[]>([]);
  const [bulkProjectName, setBulkProjectName] = useState<string>("");
  const [bulkCategoryId, setBulkCategoryId] = useState<string>("");
  const [uploadProgress, setUploadProgress] = useState<{ loaded: number; total: number; percent: number } | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  // 문서 선택 상태
  const [selectedDocIds, setSelectedDocIds] = useState<Set<string>>(new Set());

  // 카테고리 변경 시 선택 초기화
  useEffect(() => {
    setSelectedDocIds(new Set());
  }, [selectedCategory]);

  const { data: categories = [], isLoading: loadingCategories } = useQuery<TrackedDocumentCategory[]>({
    queryKey: ["/api/document-tracking/categories"],
  });

  const { data: documentsData, isLoading: loadingDocuments } = useQuery<TrackedDocument[]>({
    queryKey: ["/api/document-tracking/documents", selectedCategory],
    queryFn: async () => {
      const url = selectedCategory === "all"
        ? "/api/document-tracking/documents"
        : `/api/document-tracking/documents?categoryId=${selectedCategory}`;
      const response = await apiRequest(url);
      return response.json();
    },
  });

  const documents = Array.isArray(documentsData) ? documentsData : [];

  const uploadMutation = useMutation({
    mutationFn: async (formData: FormData) => {
      const response = await fetch("/api/document-tracking/documents/upload", {
        method: "POST",
        body: formData,
        credentials: "include",
      });
      if (!response.ok) {
        const error = await response.json().catch(() => ({ error: "업로드 실패" }));
        throw new Error(error.error || "업로드 실패");
      }
      return response.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/document-tracking/documents"] });
      setShowUploadDialog(false);
      resetUploadForm();
      toast({
        title: "문서 등록 완료",
        description: data.message || "문서가 성공적으로 등록되었습니다.",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "업로드 실패",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const createCategoryMutation = useMutation({
    mutationFn: async (data: { name: string; description: string; period?: string }) => {
      return apiRequest("/api/document-tracking/categories", {
        method: "POST",
        body: JSON.stringify(data),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/document-tracking/categories"] });
      setShowCategoryDialog(false);
      setNewCategoryName("");
      setNewCategoryDescription("");
      setNewCategoryPeriod("weekly");
      toast({
        title: "카테고리 생성 완료",
        description: "새 카테고리가 추가되었습니다.",
      });
    },
    onError: () => {
      toast({
        title: "생성 실패",
        description: "카테고리 생성 중 오류가 발생했습니다.",
        variant: "destructive",
      });
    },
  });

  const deleteCategoryMutation = useMutation({
    mutationFn: async (id: string) => {
      return apiRequest(`/api/document-tracking/categories/${id}`, {
        method: "DELETE",
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/document-tracking/categories"] });
      toast({
        title: "카테고리 삭제 완료",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "삭제 실패",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const deleteDocumentMutation = useMutation({
    mutationFn: async (id: string) => {
      return apiRequest(`/api/document-tracking/documents/${id}`, {
        method: "DELETE",
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/document-tracking/documents"] });
      toast({
        title: "문서 삭제 완료",
      });
    },
    onError: () => {
      toast({
        title: "삭제 실패",
        variant: "destructive",
      });
    },
  });

  // 일괄 삭제 mutation
  const bulkDeleteMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      const results = await Promise.allSettled(
        ids.map(id => apiRequest(`/api/document-tracking/documents/${id}`, { method: "DELETE" }))
      );
      const succeeded = results.filter(r => r.status === "fulfilled").length;
      const failed = results.filter(r => r.status === "rejected").length;
      return { succeeded, failed, total: ids.length };
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/document-tracking/documents"] });
      setSelectedDocIds(new Set());
      toast({
        title: "일괄 삭제 완료",
        description: `${data.succeeded}개 삭제 완료${data.failed > 0 ? `, ${data.failed}개 실패` : ""}`,
      });
    },
    onError: () => {
      toast({
        title: "일괄 삭제 실패",
        variant: "destructive",
      });
    },
  });

  // 전체 선택/해제 핸들러
  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedDocIds(new Set(documents.map(doc => doc.id)));
    } else {
      setSelectedDocIds(new Set());
    }
  };

  // 개별 선택 핸들러
  const handleSelectDoc = (docId: string, checked: boolean) => {
    const newSet = new Set(selectedDocIds);
    if (checked) {
      newSet.add(docId);
    } else {
      newSet.delete(docId);
    }
    setSelectedDocIds(newSet);
  };

  // 선택된 문서 삭제 핸들러
  const handleBulkDelete = () => {
    if (selectedDocIds.size === 0) return;
    bulkDeleteMutation.mutate(Array.from(selectedDocIds));
  };

  const reindexAllMutation = useMutation({
    mutationFn: async () => {
      return apiRequest("/api/document-tracking/reindex-all", {
        method: "POST",
      });
    },
    onSuccess: async (response) => {
      const data = await response.json();
      queryClient.invalidateQueries({ queryKey: ["/api/document-tracking/documents"] });
      queryClient.invalidateQueries({ queryKey: ["/api/document-tracking/graph/nodes"] });
      queryClient.invalidateQueries({ queryKey: ["/api/document-tracking/graph/edges"] });
      toast({
        title: "그래프 재인덱싱 완료",
        description: data.message,
      });
    },
    onError: () => {
      toast({
        title: "재인덱싱 실패",
        variant: "destructive",
      });
    },
  });

  const resetUploadForm = () => {
    setUploadFile(null);
    setUploadCategoryId("");
    setUploadWeekNumber("");
    setUploadYear("");
    setUploadProjectName("");
    setUploadAuthor("");
  };

  const handleUpload = () => {
    if (!uploadFile) return;

    const formData = new FormData();
    formData.append("file", uploadFile);
    if (uploadCategoryId) formData.append("categoryId", uploadCategoryId);
    if (uploadWeekNumber) formData.append("weekNumber", uploadWeekNumber);
    if (uploadYear) formData.append("year", uploadYear);
    if (uploadProjectName) formData.append("projectName", uploadProjectName);
    if (uploadAuthor) formData.append("author", uploadAuthor);

    uploadMutation.mutate(formData);
  };

  // 파일명에서 주차 및 보고서 유형 파싱
  const parseFilename = (filename: string): { weekNumber: number | null; reportType: string | null; isRange: boolean } => {
    // "(1주차~2주차)" 형태 감지 - 범위 파일은 제외
    const rangePattern = /\(?\d+주차\s*[~\-]\s*\d+주차\)?/;
    if (rangePattern.test(filename)) {
      return { weekNumber: null, reportType: null, isRange: true };
    }

    // 주간보고/월간보고 구분
    let reportType: string | null = null;
    if (filename.includes("주간보고") || filename.includes("주간업무보고")) {
      reportType = "weekly";
    } else if (filename.includes("월간보고") || filename.includes("월간업무보고")) {
      reportType = "monthly";
    }

    // 주차 추출: "(1주차)", "1주차", "(1 주차)" 등
    const weekPattern = /\(?(\d+)\s*주차\)?/;
    const weekMatch = filename.match(weekPattern);
    const weekNumber = weekMatch ? parseInt(weekMatch[1]) : null;

    return { weekNumber, reportType, isRange: false };
  };

  // 중복 파일 패턴 감지 (파일명 끝에 (1), (2) 등)
  const isDuplicateFile = (filename: string): boolean => {
    // "파일명 (1).pdf", "파일명(1).pdf" 등의 패턴
    const duplicatePattern = /\s*\(\d+\)\s*\.[^.]+$/;
    return duplicatePattern.test(filename);
  };

  // 일괄 파일 선택 핸들러
  const handleBulkFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);

    // PDF만 허용
    const pdfFiles = files.filter(f => f.name.toLowerCase().endsWith('.pdf'));

    // 중복 파일 제외 (1), (2) 등
    const nonDuplicateFiles = pdfFiles.filter(f => !isDuplicateFile(f.name));

    // 범위 파일 제외 (1주차~2주차 형태)
    const validFiles = nonDuplicateFiles.filter(f => !parseFilename(f.name).isRange);

    // 150개 제한
    const limitedFiles = validFiles.slice(0, 150);

    // 총 용량 100MB 제한
    let totalSize = 0;
    const sizeFilteredFiles: File[] = [];
    for (const file of limitedFiles) {
      if (totalSize + file.size <= 100 * 1024 * 1024) {
        sizeFilteredFiles.push(file);
        totalSize += file.size;
      }
    }

    setBulkFiles(sizeFilteredFiles);

    // 필터링된 파일 수 알림
    const excludedCount = files.length - sizeFilteredFiles.length;
    if (excludedCount > 0) {
      toast({
        title: "일부 파일 제외됨",
        description: `${excludedCount}개 파일이 제외되었습니다 (PDF 아님, 중복 파일, 범위 파일, 제한 초과).`,
        variant: "default",
      });
    }
  };

  // 일괄 업로드 핸들러 (XMLHttpRequest로 진행률 추적)
  const handleBulkUpload = async () => {
    if (bulkFiles.length === 0 || !bulkProjectName.trim()) return;

    const formData = new FormData();
    formData.append("projectName", bulkProjectName.trim());
    if (bulkCategoryId) formData.append("categoryId", bulkCategoryId);

    // 각 파일에 파싱된 정보 추가
    const fileInfos: { filename: string; weekNumber: number | null; reportType: string | null }[] = [];
    bulkFiles.forEach((file) => {
      formData.append("files", file);
      const parsed = parseFilename(file.name);
      fileInfos.push({
        filename: file.name,
        weekNumber: parsed.weekNumber,
        reportType: parsed.reportType,
      });
    });
    formData.append("fileInfos", JSON.stringify(fileInfos));

    setIsUploading(true);
    setUploadProgress({ loaded: 0, total: 0, percent: 0 });

    const xhr = new XMLHttpRequest();

    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) {
        const percent = Math.round((event.loaded / event.total) * 100);
        setUploadProgress({ loaded: event.loaded, total: event.total, percent });
      }
    });

    xhr.addEventListener("load", () => {
      setIsUploading(false);
      setUploadProgress(null);

      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const data = JSON.parse(xhr.responseText);
          queryClient.invalidateQueries({ queryKey: ["/api/document-tracking/documents"] });
          setShowBulkUploadDialog(false);
          setBulkFiles([]);
          setBulkProjectName("");
          setBulkCategoryId("");
          toast({
            title: "일괄 등록 완료",
            description: data.message || `${data.uploadedCount}개 문서가 등록되었습니다.`,
          });
        } catch {
          toast({
            title: "일괄 업로드 실패",
            description: "응답 파싱 오류",
            variant: "destructive",
          });
        }
      } else {
        try {
          const error = JSON.parse(xhr.responseText);
          toast({
            title: "일괄 업로드 실패",
            description: error.error || "업로드 실패",
            variant: "destructive",
          });
        } catch {
          toast({
            title: "일괄 업로드 실패",
            description: `HTTP ${xhr.status} 오류`,
            variant: "destructive",
          });
        }
      }
    });

    xhr.addEventListener("error", () => {
      setIsUploading(false);
      setUploadProgress(null);
      toast({
        title: "일괄 업로드 실패",
        description: "네트워크 오류가 발생했습니다.",
        variant: "destructive",
      });
    });

    xhr.open("POST", "/api/document-tracking/documents/bulk-upload");
    xhr.withCredentials = true;
    xhr.send(formData);
  };

  const getCategoryName = (categoryId: string | null) => {
    if (!categoryId) return "-";
    const category = categories.find(c => c.id === categoryId);
    return category?.name || "-";
  };

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <FileText className="h-5 w-5" />
                문서 추적관리
              </CardTitle>
              <CardDescription>
                주간보고, 월간보고 등 문서의 변경사항을 추적하고 분석합니다
              </CardDescription>
            </div>
            <div className="flex gap-2">
              <Dialog open={showCategoryDialog} onOpenChange={setShowCategoryDialog}>
                <DialogTrigger asChild>
                  <Button variant="outline" size="sm" data-testid="button-add-category">
                    <FolderPlus className="h-4 w-4 mr-2" />
                    카테고리 추가
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>새 카테고리 추가</DialogTitle>
                    <DialogDescription>
                      문서를 분류할 새 카테고리를 생성합니다.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <Label>카테고리명</Label>
                      <Input
                        value={newCategoryName}
                        onChange={(e) => setNewCategoryName(e.target.value)}
                        placeholder="예: 분기보고"
                        data-testid="input-category-name"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>설명 (선택)</Label>
                      <Input
                        value={newCategoryDescription}
                        onChange={(e) => setNewCategoryDescription(e.target.value)}
                        placeholder="카테고리 설명"
                        data-testid="input-category-description"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>주기</Label>
                      <Select value={newCategoryPeriod} onValueChange={setNewCategoryPeriod}>
                        <SelectTrigger data-testid="select-category-period">
                          <SelectValue placeholder="주기 선택" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="weekly">주간</SelectItem>
                          <SelectItem value="monthly">월간</SelectItem>
                          <SelectItem value="quarterly">분기</SelectItem>
                          <SelectItem value="yearly">연간</SelectItem>
                          <SelectItem value="custom">기타</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <DialogFooter>
                    <Button
                      onClick={() => createCategoryMutation.mutate({
                        name: newCategoryName,
                        description: newCategoryDescription,
                        period: newCategoryPeriod,
                      })}
                      disabled={!newCategoryName || createCategoryMutation.isPending}
                      data-testid="button-create-category"
                    >
                      생성
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>

              <Dialog open={showUploadDialog} onOpenChange={setShowUploadDialog}>
                <DialogTrigger asChild>
                  <Button size="sm" data-testid="button-upload-document">
                    <Upload className="h-4 w-4 mr-2" />
                    문서 등록
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-w-md">
                  <DialogHeader>
                    <DialogTitle>문서 등록</DialogTitle>
                    <DialogDescription>
                      PDF 또는 PPT 파일을 업로드하여 추적할 문서를 등록합니다.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <Label>파일 선택</Label>
                      <Input
                        type="file"
                        accept=".pdf,.ppt,.pptx"
                        onChange={(e) => handleFileSelect(e.target.files?.[0] || null)}
                        data-testid="input-upload-file"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>카테고리</Label>
                      <Select value={uploadCategoryId} onValueChange={handleUploadCategoryChange}>
                        <SelectTrigger data-testid="select-upload-category">
                          <SelectValue placeholder="카테고리 선택" />
                        </SelectTrigger>
                        <SelectContent>
                          {categories.map((cat) => (
                            <SelectItem key={cat.id} value={cat.id}>
                              {cat.name} <span className="text-muted-foreground">({getPeriodDisplayName(cat.period || "weekly")})</span>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="grid grid-cols-3 gap-4">
                      <div className="space-y-2">
                        <Label className="flex items-center gap-1">
                          <Calendar className="h-3 w-3" />
                          년도
                        </Label>
                        <Input
                          type="number"
                          value={uploadYear}
                          onChange={(e) => setUploadYear(e.target.value)}
                          placeholder="예: 2025"
                          data-testid="input-year"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label className="flex items-center gap-1">
                          <Hash className="h-3 w-3" />
                          {getPeriodLabel(categories.find(c => c.id === uploadCategoryId)?.period || "weekly").numberLabel}
                        </Label>
                        <Input
                          type="number"
                          value={uploadWeekNumber}
                          onChange={(e) => setUploadWeekNumber(e.target.value)}
                          placeholder={getPeriodLabel(categories.find(c => c.id === uploadCategoryId)?.period || "weekly").placeholder}
                          data-testid="input-week-number"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label className="flex items-center gap-1">
                          <User className="h-3 w-3" />
                          작성자
                        </Label>
                        <Input
                          value={uploadAuthor}
                          onChange={(e) => setUploadAuthor(e.target.value)}
                          placeholder="이름"
                          data-testid="input-author"
                        />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label className="flex items-center gap-1">
                        <Building className="h-3 w-3" />
                        프로젝트명
                      </Label>
                      <Input
                        value={uploadProjectName}
                        onChange={(e) => setUploadProjectName(e.target.value)}
                        placeholder="예: AI 분석 통합정보시스템"
                        data-testid="input-project-name"
                      />
                    </div>
                  </div>
                  <DialogFooter>
                    <Button
                      onClick={handleUpload}
                      disabled={!uploadFile || uploadMutation.isPending}
                      data-testid="button-submit-upload"
                    >
                      {uploadMutation.isPending ? (
                        <>
                          <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                          업로드 중...
                        </>
                      ) : (
                        "등록"
                      )}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>

              {/* 일괄 등록 다이얼로그 */}
              <Dialog open={showBulkUploadDialog} onOpenChange={setShowBulkUploadDialog}>
                <DialogTrigger asChild>
                  <Button size="sm" variant="outline" data-testid="button-bulk-upload">
                    <Files className="h-4 w-4 mr-2" />
                    일괄 등록
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-w-2xl">
                  <DialogHeader>
                    <DialogTitle>문서 일괄 등록</DialogTitle>
                    <DialogDescription>
                      여러 PDF 파일을 한 번에 업로드합니다. 파일명에서 주차 정보가 자동 추출됩니다.
                      <br />
                      <span className="text-xs text-muted-foreground">
                        최대 150개 파일, 총 100MB까지 업로드 가능합니다. "(1주차~2주차)" 형태의 범위 파일은 자동 제외됩니다.
                      </span>
                    </DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <Label className="flex items-center gap-1">
                        <Building className="h-3 w-3" />
                        프로젝트명 <span className="text-red-500">*</span>
                      </Label>
                      <Input
                        value={bulkProjectName}
                        onChange={(e) => setBulkProjectName(e.target.value)}
                        placeholder="예: AI 분석 통합정보시스템"
                        data-testid="input-bulk-project-name"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>카테고리 (선택)</Label>
                      <Select value={bulkCategoryId} onValueChange={setBulkCategoryId}>
                        <SelectTrigger data-testid="select-bulk-category">
                          <SelectValue placeholder="카테고리 선택" />
                        </SelectTrigger>
                        <SelectContent>
                          {categories.map((cat) => (
                            <SelectItem key={cat.id} value={cat.id}>
                              {cat.name} <span className="text-muted-foreground">({getPeriodDisplayName(cat.period || "weekly")})</span>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label>PDF 파일 선택</Label>
                      <Input
                        type="file"
                        accept=".pdf"
                        multiple
                        onChange={handleBulkFileSelect}
                        data-testid="input-bulk-files"
                      />
                    </div>

                    {/* 선택된 파일 목록 */}
                    {bulkFiles.length > 0 && (
                      <div className="space-y-2">
                        <Label>선택된 파일 ({bulkFiles.length}개)</Label>
                        <div className="max-h-48 overflow-y-auto border rounded-md p-2 space-y-1">
                          {bulkFiles.map((file, idx) => {
                            const parsed = parseFilename(file.name);
                            return (
                              <div
                                key={idx}
                                className="flex items-center justify-between text-sm py-1 px-2 bg-muted/50 rounded"
                                data-testid={`bulk-file-item-${idx}`}
                              >
                                <span className="truncate flex-1 mr-2">{file.name}</span>
                                <div className="flex items-center gap-2 flex-shrink-0">
                                  {parsed.weekNumber && (
                                    <Badge variant="outline" className="text-xs">
                                      {parsed.weekNumber}주차
                                    </Badge>
                                  )}
                                  {parsed.reportType && (
                                    <Badge variant="secondary" className="text-xs">
                                      {parsed.reportType === 'weekly' ? '주간' : '월간'}
                                    </Badge>
                                  )}
                                  <span className="text-xs text-muted-foreground">
                                    {formatFileSize(file.size)}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          총 용량: {formatFileSize(bulkFiles.reduce((acc, f) => acc + f.size, 0))}
                        </div>
                      </div>
                    )}

                    {/* 업로드 진행률 표시 */}
                    {isUploading && uploadProgress && (
                      <div className="space-y-2 p-3 bg-muted rounded-md">
                        <div className="flex items-center justify-between text-sm">
                          <span className="flex items-center gap-2">
                            <RefreshCw className="h-4 w-4 animate-spin" />
                            업로드 중...
                          </span>
                          <span className="font-medium">{uploadProgress.percent}%</span>
                        </div>
                        <Progress value={uploadProgress.percent} className="h-2" />
                        <div className="text-xs text-muted-foreground text-right">
                          {formatFileSize(uploadProgress.loaded)} / {formatFileSize(uploadProgress.total)}
                        </div>
                      </div>
                    )}
                  </div>
                  <DialogFooter>
                    <Button
                      variant="outline"
                      onClick={() => {
                        if (!isUploading) {
                          setShowBulkUploadDialog(false);
                          setBulkFiles([]);
                          setBulkProjectName("");
                          setBulkCategoryId("");
                        }
                      }}
                      disabled={isUploading}
                    >
                      취소
                    </Button>
                    <Button
                      onClick={handleBulkUpload}
                      disabled={bulkFiles.length === 0 || !bulkProjectName.trim() || isUploading}
                      data-testid="button-submit-bulk-upload"
                    >
                      {isUploading ? (
                        <>
                          <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                          업로드 중...
                        </>
                      ) : (
                        `${bulkFiles.length}개 파일 등록`
                      )}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <Tabs defaultValue="documents" className="w-full">
            <TabsList className="mb-4">
              <TabsTrigger value="documents" data-testid="tab-documents">문서 목록</TabsTrigger>
              <TabsTrigger value="analysis" data-testid="tab-analysis">변경사항 분석</TabsTrigger>
              <TabsTrigger value="categories" data-testid="tab-categories">카테고리 관리</TabsTrigger>
              <TabsTrigger value="infographic" data-testid="tab-infographic">인포그래픽</TabsTrigger>
            </TabsList>

            <TabsContent value="documents" className="space-y-4">
              <div className="flex items-center gap-4">
                <Label>카테고리 필터:</Label>
                <Select value={selectedCategory} onValueChange={setSelectedCategory}>
                  <SelectTrigger className="w-48" data-testid="select-category-filter">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">전체</SelectItem>
                    {categories.map((cat) => (
                      <SelectItem key={cat.id} value={cat.id}>
                        {cat.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Badge variant="secondary">
                  {documents.length}개 문서
                </Badge>
              </div>

              {loadingDocuments ? (
                <div className="flex items-center justify-center py-8">
                  <RefreshCw className="h-6 w-6 animate-spin text-muted-foreground" />
                </div>
              ) : documents.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  등록된 문서가 없습니다. 문서를 등록해 주세요.
                </div>
              ) : (
                <div className="space-y-2">
                  {selectedDocIds.size > 0 && (
                    <div className="flex items-center gap-2 p-2 bg-muted/50 rounded-md">
                      <Badge variant="secondary" data-testid="badge-selected-count">
                        {selectedDocIds.size}개 선택됨
                      </Badge>
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={handleBulkDelete}
                        disabled={bulkDeleteMutation.isPending}
                        data-testid="button-bulk-delete"
                      >
                        <Trash2 className="h-4 w-4 mr-1" />
                        {bulkDeleteMutation.isPending ? "삭제 중..." : "선택 삭제"}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setSelectedDocIds(new Set())}
                        data-testid="button-clear-selection"
                      >
                        선택 해제
                      </Button>
                    </div>
                  )}
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-10">
                          <Checkbox
                            checked={documents.length > 0 && selectedDocIds.size === documents.length}
                            onCheckedChange={(checked) => handleSelectAll(checked === true)}
                            data-testid="checkbox-select-all"
                          />
                        </TableHead>
                        <TableHead>제목</TableHead>
                        <TableHead>카테고리</TableHead>
                        <TableHead>주차</TableHead>
                        <TableHead>년월</TableHead>
                        <TableHead>보고일</TableHead>
                        <TableHead>크기</TableHead>
                        <TableHead>상태</TableHead>
                        <TableHead className="text-right">작업</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {documents.map((doc) => (
                        <TableRow key={doc.id} data-testid={`row-document-${doc.id}`}>
                          <TableCell>
                            <Checkbox
                              checked={selectedDocIds.has(doc.id)}
                              onCheckedChange={(checked) => handleSelectDoc(doc.id, checked === true)}
                              data-testid={`checkbox-document-${doc.id}`}
                            />
                          </TableCell>
                          <TableCell className="font-medium">
                            <div className="flex items-center gap-2">
                              <FileText className="h-4 w-4 text-muted-foreground" />
                              <span className="max-w-xs truncate">{doc.title}</span>
                            </div>
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline">
                              {getCategoryName(doc.categoryId)}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            {(() => {
                              const category = categories.find(c => c.id === doc.categoryId);
                              const period = category?.period || "weekly";
                              if (period === "weekly" && doc.weekNumber) {
                                return <Badge>{doc.weekNumber}주차</Badge>;
                              }
                              return <span className="text-muted-foreground">-</span>;
                            })()}
                          </TableCell>
                          <TableCell>
                            {(() => {
                              const category = categories.find(c => c.id === doc.categoryId);
                              const period = category?.period || "weekly";
                              if (period === "monthly") {
                                // yearMonth가 있으면 YYMM 형식으로 표시 (예: 2507 → 25년 7월)
                                const ym = (doc as any).yearMonth;
                                if (ym) {
                                  const yy = Math.floor(ym / 100);
                                  const mm = ym % 100;
                                  return <Badge variant="secondary">{yy}년 {mm}월</Badge>;
                                }
                                // yearMonth가 없으면 year와 weekNumber(월)로 표시
                                if (doc.year && doc.weekNumber) {
                                  const yy = doc.year % 100;
                                  return <Badge variant="secondary">{yy}년 {doc.weekNumber}월</Badge>;
                                }
                              }
                              return <span className="text-muted-foreground">-</span>;
                            })()}
                          </TableCell>
                          <TableCell>
                            {doc.reportDate ? (
                              format(new Date(doc.reportDate), "yyyy.MM.dd", { locale: ko })
                            ) : (
                              <span className="text-muted-foreground">-</span>
                            )}
                          </TableCell>
                          <TableCell>{formatFileSize(doc.fileSize)}</TableCell>
                          <TableCell>
                            <div className="flex gap-1">
                              {doc.isIndexed ? (
                                <Badge variant="default" className="text-xs">RAG</Badge>
                              ) : (
                                <Badge variant="secondary" className="text-xs">미인덱싱</Badge>
                              )}
                              {doc.isGraphIndexed && (
                                <Badge variant="default" className="text-xs">Graph</Badge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => deleteDocumentMutation.mutate(doc.id)}
                              disabled={deleteDocumentMutation.isPending}
                              data-testid={`button-delete-document-${doc.id}`}
                            >
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </TabsContent>

            <TabsContent value="analysis" className="space-y-4">
              <AnalysisTab
                documents={documents}
                categories={categories}
                fromWeek={analysisFromWeek}
                toWeek={analysisToWeek}
                setFromWeek={setAnalysisFromWeek}
                setToWeek={setAnalysisToWeek}
              />
            </TabsContent>

            <TabsContent value="categories">
              {loadingCategories ? (
                <div className="flex items-center justify-center py-8">
                  <RefreshCw className="h-6 w-6 animate-spin text-muted-foreground" />
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>카테고리명</TableHead>
                      <TableHead>설명</TableHead>
                      <TableHead>유형</TableHead>
                      <TableHead>생성일</TableHead>
                      <TableHead className="text-right">작업</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {categories.map((cat) => (
                      <TableRow key={cat.id} data-testid={`row-category-${cat.id}`}>
                        <TableCell className="font-medium">{cat.name}</TableCell>
                        <TableCell className="text-muted-foreground">
                          {cat.description || "-"}
                        </TableCell>
                        <TableCell>
                          {cat.isSystem ? (
                            <Badge variant="secondary">시스템</Badge>
                          ) : (
                            <Badge variant="outline">사용자</Badge>
                          )}
                        </TableCell>
                        <TableCell>
                          {format(new Date(cat.createdAt), "yyyy.MM.dd", { locale: ko })}
                        </TableCell>
                        <TableCell className="text-right">
                          {!cat.isSystem && (
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => deleteCategoryMutation.mutate(cat.id)}
                              disabled={deleteCategoryMutation.isPending}
                              data-testid={`button-delete-category-${cat.id}`}
                            >
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </TabsContent>

            <TabsContent value="infographic" className="space-y-4">
              <InfographicTab documents={documents} categories={categories} />
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </div>
  );
}

interface InfographicTabProps {
  documents: TrackedDocument[];
  categories: TrackedDocumentCategory[];
}

function InfographicTab({ documents, categories }: InfographicTabProps) {
  const [selectedWeekRange, setSelectedWeekRange] = useState<number>(4);
  const [selectedInfographicCategory, setSelectedInfographicCategory] = useState<string>("all");
  const [infographicStyle, setInfographicStyle] = useState<"analysis" | "quarterly">("analysis");

  const safeDocuments = Array.isArray(documents) ? documents : [];

  // 카테고리별 문서 필터링
  const filteredDocuments = selectedInfographicCategory === "all"
    ? safeDocuments
    : safeDocuments.filter(d => d.categoryId === selectedInfographicCategory);

  // 선택된 카테고리명 표시용
  const selectedCategoryName = selectedInfographicCategory === "all"
    ? "전체"
    : categories.find(c => c.id === selectedInfographicCategory)?.name || "전체";

  // 선택된 카테고리가 주간보고인지 확인
  // 전체 선택 시 문서 중 주차 번호가 있는 비율로 판단
  const hasWeekNumbers = filteredDocuments.filter(d => d.weekNumber).length > 0;
  const selectedCategoryInfo = categories.find(c => c.id === selectedInfographicCategory);
  const isWeeklyCategory = selectedInfographicCategory === "all"
    ? hasWeekNumbers  // 전체 선택 시 주차 번호가 있는 문서가 있으면 주간보고로 간주
    : (selectedCategoryInfo?.name?.includes("주간") || selectedCategoryInfo?.period === "weekly" || false);

  // 월간보고 카테고리인지 확인
  const isMonthlyCategory = selectedInfographicCategory !== "all" &&
    (selectedCategoryInfo?.period === "monthly" || selectedCategoryInfo?.name?.includes("월간") || false);

  // 필터링된 문서에서 주차 번호 추출
  const availableWeekNumbers = filteredDocuments
    .filter(d => d.weekNumber)
    .map(d => d.weekNumber!)
    .filter((v, i, a) => a.indexOf(v) === i)
    .sort((a, b) => a - b);

  // 최근 N주 데이터 가져오기
  const sortedDocs = [...filteredDocuments]
    .filter(d => d.weekNumber && d.structuredData)
    .sort((a, b) => (b.weekNumber || 0) - (a.weekNumber || 0))
    .slice(0, selectedWeekRange);

  const latestDoc = sortedDocs[0];
  const latestData = latestDoc?.structuredData as any;

  // 시스템별 진척률 추출
  const systemProgress = latestData?.systemProgress || [];

  // 이슈 및 리스크 추출
  const issues = latestData?.issues || [];
  const risks = latestData?.risks || [];

  // 전체 공정률
  const overallProgress = latestData?.overallProgress || { planned: 0, actual: 0 };

  // 4주 추이 데이터 (주차별 중복 제거 - 같은 주차는 최신 문서만 사용)
  const weeklyTrendMap = new Map<number, { weekNumber: number; actual: number; planned: number }>();
  sortedDocs.forEach(doc => {
    const data = doc.structuredData as any;
    const weekNum = doc.weekNumber || 0;
    // 같은 주차가 없으면 추가 (sortedDocs가 최신순이므로 첫 번째가 최신)
    if (!weeklyTrendMap.has(weekNum)) {
      weeklyTrendMap.set(weekNum, {
        weekNumber: weekNum,
        actual: data?.overallProgress?.actual || 0,
        planned: data?.overallProgress?.planned || 0,
      });
    }
  });
  const weeklyTrend = Array.from(weeklyTrendMap.values()).sort((a, b) => a.weekNumber - b.weekNumber);

  // 그래프 타입 상태
  const [chartType, setChartType] = useState<'cards' | 'bar' | 'line'>('cards');

  // 진척률 값 클램핑 헬퍼
  const clampProgress = (value: number | undefined) => Math.min(100, Math.max(0, value || 0));

  // 클램핑된 진척률 값
  const clampedActual = clampProgress(overallProgress.actual);
  const clampedPlanned = clampProgress(overallProgress.planned);

  // 카테고리 선택 UI를 항상 렌더링
  const renderCategorySelector = () => (
    <Card className="mb-4">
      <CardContent className="pt-4">
        <div className="flex items-center gap-4 flex-wrap">
          <div className="space-y-2">
            <Label>구분 (카테고리)</Label>
            <Select value={selectedInfographicCategory} onValueChange={setSelectedInfographicCategory}>
              <SelectTrigger className="w-48" data-testid="select-infographic-category">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">전체</SelectItem>
                {categories.map((cat) => (
                  <SelectItem key={cat.id} value={cat.id}>
                    {cat.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>인포그래픽 스타일</Label>
            <Select value={infographicStyle} onValueChange={(v) => setInfographicStyle(v as typeof infographicStyle)}>
              <SelectTrigger className="w-48" data-testid="select-infographic-style">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="analysis">분석 요약 스타일</SelectItem>
                <SelectItem value="quarterly">기본 분기별 스타일</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </CardContent>
    </Card>
  );

  if (safeDocuments.length === 0) {
    return (
      <div>
        {renderCategorySelector()}
        <div className="text-center py-8 text-muted-foreground">
          인포그래픽 생성을 위해 문서를 먼저 업로드해 주세요.
        </div>
      </div>
    );
  }

  if (filteredDocuments.length === 0) {
    return (
      <div>
        {renderCategorySelector()}
        <div className="text-center py-8 text-muted-foreground">
          선택한 카테고리에 등록된 문서가 없습니다.
        </div>
      </div>
    );
  }

  // 주간보고 외 카테고리: 구조화 데이터가 있는 문서들 (주차 번호 없어도 됨)
  const nonWeeklyDocs = [...filteredDocuments]
    .filter(d => d.structuredData)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  // 주간보고 카테고리이고 sortedDocs가 없으면 오류 메시지
  if (isWeeklyCategory && sortedDocs.length === 0) {
    return (
      <div>
        {renderCategorySelector()}
        <div className="text-center py-8">
          <p className="text-muted-foreground">문서가 있지만 구조화된 데이터가 없습니다.</p>
          <p className="text-sm text-muted-foreground mt-2">문서를 업로드하면 자동으로 데이터가 추출됩니다.</p>
        </div>
      </div>
    );
  }

  // 주간보고 외 카테고리이고 nonWeeklyDocs가 없으면 오류 메시지
  if (!isWeeklyCategory && nonWeeklyDocs.length === 0) {
    return (
      <div>
        {renderCategorySelector()}
        <div className="text-center py-8">
          <p className="text-muted-foreground">문서가 있지만 구조화된 데이터가 없습니다.</p>
          <p className="text-sm text-muted-foreground mt-2">문서를 업로드하면 자동으로 데이터가 추출됩니다.</p>
        </div>
      </div>
    );
  }

  // 주간보고 외 카테고리: 파일별 개별 인포그래픽 표시
  if (!isWeeklyCategory) {
    return (
      <div className="space-y-6">
        {renderCategorySelector()}

        <div className="bg-gradient-to-r from-purple-600 to-purple-800 text-white rounded-lg p-6">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h2 className="text-2xl font-bold" data-testid="infographic-title">
                {selectedCategoryName} 인포그래픽
              </h2>
              <p className="text-purple-100 mt-1" data-testid="text-infographic-desc">
                개별 문서별 현황을 보여줍니다 (주간보고 외 카테고리)
              </p>
            </div>
            <Badge variant="secondary" className="bg-white/20 text-white border-0" data-testid="badge-total-docs">
              {nonWeeklyDocs.length}개 문서
            </Badge>
          </div>
        </div>

        <div className="space-y-6">
          {nonWeeklyDocs.map((doc, idx) => {
            const data = doc.structuredData as any;
            const sections = generateFlexibleInfographic(doc, data, isMonthlyCategory);
            // 월간 모드에서는 yearMonth 값 사용, 아니면 weekNumber 사용
            const periodValue = isMonthlyCategory
              ? ((doc as any).yearMonth || doc.weekNumber || idx + 1)
              : (doc.weekNumber || idx + 1);

            return (
              <div key={doc.id} data-testid={`individual-infographic-${idx}`}>
                <WeeklyInfographic
                  weekNumber={periodValue}
                  projectName={doc.projectName || doc.filename}
                  sections={sections}
                  isMonthlyMode={isMonthlyCategory}
                />
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 카테고리 선택 */}
      {renderCategorySelector()}

      {/* 헤더 */}
      <div className="bg-gradient-to-r from-blue-600 to-blue-800 text-white rounded-lg p-6">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h2 className="text-2xl font-bold" data-testid="infographic-title">
              {selectedCategoryName} 인포그래픽
            </h2>
            <p className="text-blue-100 mt-1" data-testid="text-infographic-desc">
              {availableWeekNumbers.length > 0
                ? `${availableWeekNumbers[0]}~${availableWeekNumbers[availableWeekNumbers.length - 1]}주차 프로젝트 현황`
                : "프로젝트 현황을 보여줍니다."}
            </p>
          </div>
          <Badge variant="secondary" className="bg-white/20 text-white border-0" data-testid="badge-total-docs">
            {filteredDocuments.length}개 문서
          </Badge>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* 종합 공정률 */}
        <Card className="lg:col-span-1" data-testid="card-overall-progress">
          <CardHeader className="pb-2">
            <CardTitle className="text-lg">종합 공정률</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col items-center">
              <div className="relative w-40 h-40">
                <svg className="w-40 h-40 transform -rotate-90" viewBox="0 0 100 100">
                  <circle
                    cx="50" cy="50" r="40"
                    fill="none" stroke="currentColor"
                    className="text-muted/20"
                    strokeWidth="12"
                  />
                  <circle
                    cx="50" cy="50" r="40"
                    fill="none"
                    className="text-blue-500"
                    strokeWidth="12"
                    strokeLinecap="round"
                    strokeDasharray={`${clampedActual * 2.51} 251`}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-3xl font-bold text-blue-600" data-testid="text-overall-actual">
                    {clampedActual.toFixed(1)}%
                  </span>
                  <span className="text-xs text-muted-foreground">달성</span>
                </div>
              </div>
              <div className="mt-4 text-center">
                <p className="text-sm text-muted-foreground">
                  계획: <span className="font-medium">{clampedPlanned.toFixed(1)}%</span>
                </p>
                <Badge
                  variant={clampedActual >= clampedPlanned ? "default" : "destructive"}
                  className="mt-2"
                >
                  {clampedActual >= clampedPlanned ? "정상 진행" : "지연"}
                </Badge>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* 시스템별 진척률 */}
        <Card className="lg:col-span-2" data-testid="card-system-progress">
          <CardHeader className="pb-2">
            <CardTitle className="text-lg">시스템별 진척률</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
              {systemProgress.slice(0, 6).map((sys: any, idx: number) => {
                const clampedRate = clampProgress(sys.rate);
                return (
                  <div key={idx} className="bg-muted/50 rounded-lg p-3 text-center" data-testid={`system-${idx}`}>
                    <div className="text-sm font-medium truncate">{sys.name}</div>
                    <div className="text-2xl font-bold text-blue-600 mt-1">
                      {clampedRate.toFixed(1)}%
                    </div>
                    <Progress value={clampedRate} className="h-2 mt-2" />
                  </div>
                );
              })}
              {systemProgress.length === 0 && (
                <div className="col-span-3 text-center text-muted-foreground py-4">
                  시스템 데이터가 없습니다.
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 주차별 추이 */}
      <Card data-testid="card-weekly-trend">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <CardTitle className="text-lg">주차별 공정률 추이</CardTitle>
            <div className="flex gap-1">
              <Button
                size="sm"
                variant={chartType === 'cards' ? 'default' : 'outline'}
                onClick={() => setChartType('cards')}
                data-testid="chart-type-cards"
              >
                <LayoutGrid className="h-4 w-4 mr-1" />
                카드
              </Button>
              <Button
                size="sm"
                variant={chartType === 'bar' ? 'default' : 'outline'}
                onClick={() => setChartType('bar')}
                data-testid="chart-type-bar"
              >
                <BarChart3 className="h-4 w-4 mr-1" />
                막대
              </Button>
              <Button
                size="sm"
                variant={chartType === 'line' ? 'default' : 'outline'}
                onClick={() => setChartType('line')}
                data-testid="chart-type-line"
              >
                <TrendingUp className="h-4 w-4 mr-1" />
                추세선
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {weeklyTrend.length === 0 ? (
            <div className="text-center text-muted-foreground py-4">
              추이 데이터가 없습니다.
            </div>
          ) : chartType === 'cards' ? (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {weeklyTrend.map((week, idx) => {
                const clampedWeekActual = clampProgress(week.actual);
                const clampedWeekPlanned = clampProgress(week.planned);
                return (
                  <div
                    key={idx}
                    className="border rounded-lg p-4 text-center hover-elevate"
                    data-testid={`trend-week-${week.weekNumber}`}
                  >
                    <Badge variant="outline" className="mb-2">{week.weekNumber}주차</Badge>
                    <div className="text-2xl font-bold">{clampedWeekActual.toFixed(1)}%</div>
                    <div className="text-xs text-muted-foreground mt-1">
                      계획: {clampedWeekPlanned.toFixed(1)}%
                    </div>
                    <div className={`text-xs mt-1 ${clampedWeekActual >= clampedWeekPlanned ? 'text-green-600' : 'text-red-600'}`}>
                      {clampedWeekActual >= clampedWeekPlanned ? '+' : ''}{(clampedWeekActual - clampedWeekPlanned).toFixed(1)}%p
                    </div>
                  </div>
                );
              })}
            </div>
          ) : chartType === 'bar' ? (
            <div className="space-y-4">
              {weeklyTrend.map((week, idx) => {
                const clampedWeekActual = clampProgress(week.actual);
                const clampedWeekPlanned = clampProgress(week.planned);
                return (
                  <div key={idx} className="space-y-1" data-testid={`bar-week-${week.weekNumber}`}>
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium">{week.weekNumber}주차</span>
                      <span className="text-muted-foreground">
                        실적: {clampedWeekActual.toFixed(1)}% / 계획: {clampedWeekPlanned.toFixed(1)}%
                      </span>
                    </div>
                    <div className="relative h-6 bg-muted rounded-md overflow-hidden">
                      <div
                        className="absolute top-0 left-0 h-full bg-blue-200 dark:bg-blue-900 rounded-md"
                        style={{ width: `${clampedWeekPlanned}%` }}
                      />
                      <div
                        className={`absolute top-0 left-0 h-full rounded-md ${
                          clampedWeekActual >= clampedWeekPlanned
                            ? 'bg-green-500 dark:bg-green-600'
                            : 'bg-orange-500 dark:bg-orange-600'
                        }`}
                        style={{ width: `${clampedWeekActual}%` }}
                      />
                      <div className="absolute inset-0 flex items-center justify-center text-xs font-medium text-foreground">
                        {clampedWeekActual.toFixed(1)}%
                      </div>
                    </div>
                  </div>
                );
              })}
              <div className="flex items-center gap-4 text-xs text-muted-foreground mt-2 pt-2 border-t">
                <div className="flex items-center gap-1">
                  <div className="w-3 h-3 rounded bg-blue-200 dark:bg-blue-900" />
                  계획
                </div>
                <div className="flex items-center gap-1">
                  <div className="w-3 h-3 rounded bg-green-500 dark:bg-green-600" />
                  실적 (계획 이상)
                </div>
                <div className="flex items-center gap-1">
                  <div className="w-3 h-3 rounded bg-orange-500 dark:bg-orange-600" />
                  실적 (계획 미달)
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* 라인 차트 시각화 */}
              <div className="relative h-48 border rounded-lg p-4">
                <svg className="w-full h-full" viewBox="0 0 400 160" preserveAspectRatio="xMidYMid meet">
                  {/* 그리드 라인 */}
                  {[0, 25, 50, 75, 100].map((val) => (
                    <g key={val}>
                      <line
                        x1="40" y1={140 - val * 1.3}
                        x2="390" y2={140 - val * 1.3}
                        stroke="currentColor"
                        strokeOpacity="0.1"
                        strokeDasharray="2,2"
                      />
                      <text
                        x="35" y={144 - val * 1.3}
                        fontSize="10"
                        textAnchor="end"
                        fill="currentColor"
                        opacity="0.5"
                      >
                        {val}%
                      </text>
                    </g>
                  ))}

                  {/* 계획 라인 */}
                  <polyline
                    fill="none"
                    stroke="#3b82f6"
                    strokeWidth="2"
                    strokeDasharray="4,4"
                    points={weeklyTrend.map((w, i) => {
                      const x = 60 + (i * (320 / Math.max(weeklyTrend.length - 1, 1)));
                      const y = 140 - clampProgress(w.planned) * 1.3;
                      return `${x},${y}`;
                    }).join(' ')}
                  />

                  {/* 실적 라인 */}
                  <polyline
                    fill="none"
                    stroke="#22c55e"
                    strokeWidth="2.5"
                    points={weeklyTrend.map((w, i) => {
                      const x = 60 + (i * (320 / Math.max(weeklyTrend.length - 1, 1)));
                      const y = 140 - clampProgress(w.actual) * 1.3;
                      return `${x},${y}`;
                    }).join(' ')}
                  />

                  {/* 데이터 포인트 */}
                  {weeklyTrend.map((w, i) => {
                    const x = 60 + (i * (320 / Math.max(weeklyTrend.length - 1, 1)));
                    const yActual = 140 - clampProgress(w.actual) * 1.3;
                    const yPlanned = 140 - clampProgress(w.planned) * 1.3;
                    return (
                      <g key={i}>
                        <circle cx={x} cy={yPlanned} r="4" fill="#3b82f6" />
                        <circle cx={x} cy={yActual} r="5" fill="#22c55e" />
                        <text x={x} y="155" fontSize="10" textAnchor="middle" fill="currentColor" opacity="0.7">
                          {w.weekNumber}주차
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
              <div className="flex items-center justify-center gap-6 text-sm">
                <div className="flex items-center gap-2">
                  <div className="w-4 h-0.5 bg-blue-500" style={{ borderStyle: 'dashed' }} />
                  <span className="text-muted-foreground">계획</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-4 h-0.5 bg-green-500" />
                  <span className="text-muted-foreground">실적</span>
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 이슈 및 리스크 */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card data-testid="card-issues">
          <CardHeader className="pb-2 bg-orange-50 dark:bg-orange-950 rounded-t-lg">
            <CardTitle className="text-lg text-orange-700 dark:text-orange-300 flex items-center gap-2">
              <AlertTriangle className="h-5 w-5" />
              주요 이슈
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            {issues.length > 0 ? (
              <ul className="space-y-2">
                {issues.slice(0, 5).map((issue: string, idx: number) => (
                  <li key={idx} className="flex items-start gap-2 text-sm" data-testid={`issue-${idx}`}>
                    <span className="text-orange-500 font-bold">•</span>
                    <span className="text-muted-foreground">{issue}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground text-sm italic">등록된 이슈가 없습니다.</p>
            )}
          </CardContent>
        </Card>

        <Card data-testid="card-risks">
          <CardHeader className="pb-2 bg-red-50 dark:bg-red-950 rounded-t-lg">
            <CardTitle className="text-lg text-red-700 dark:text-red-300 flex items-center gap-2">
              <AlertTriangle className="h-5 w-5" />
              핵심 리스크
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            {risks.length > 0 ? (
              <ul className="space-y-2">
                {risks.slice(0, 5).map((risk: string, idx: number) => (
                  <li key={idx} className="flex items-start gap-2 text-sm" data-testid={`risk-${idx}`}>
                    <span className="text-red-500 font-bold">•</span>
                    <span className="text-muted-foreground">{risk}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground text-sm italic">등록된 리스크가 없습니다.</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* 팀별 현황 요약 */}
      {latestData?.teamReports && latestData.teamReports.length > 0 && (
        <Card data-testid="card-team-summary">
          <CardHeader className="pb-2 bg-blue-50 dark:bg-blue-950 rounded-t-lg">
            <CardTitle className="text-lg text-blue-700 dark:text-blue-300">
              팀별 업무 현황 ({latestDoc?.weekNumber}주차)
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="space-y-4">
              {latestData.teamReports.map((team: any, idx: number) => (
                <div
                  key={idx}
                  className="border rounded-lg p-4"
                  data-testid={`team-summary-${idx}`}
                >
                  <div className="flex items-center justify-between mb-3">
                    <div className="font-semibold text-base">{team.teamName}</div>
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary">{team.tasks?.length || 0} 업무</Badge>
                      {team.subParts?.length > 0 && (
                        <Badge variant="outline">{team.subParts.length} 파트</Badge>
                      )}
                    </div>
                  </div>

                  {/* 하위 파트 목록 */}
                  {team.subParts && team.subParts.length > 0 && (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 mt-2">
                      {team.subParts.map((part: any, pIdx: number) => (
                        <div
                          key={pIdx}
                          className="bg-muted/50 rounded-md p-2 text-sm"
                          data-testid={`subpart-${idx}-${pIdx}`}
                        >
                          <div className="font-medium text-foreground truncate">{part.partName}</div>
                          <div className="flex gap-2 mt-1 text-xs text-muted-foreground">
                            <span>{part.tasks?.length || 0} 업무</span>
                            {part.issues?.length > 0 && (
                              <span className="text-orange-600">{part.issues.length} 이슈</span>
                            )}
                          </div>
                          {part.tasks?.length > 0 && (
                            <div className="mt-1 text-xs text-muted-foreground truncate">
                              {part.tasks[0]?.substring(0, 40)}...
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* 팀 전체 업무 요약 (하위 파트가 없는 경우) */}
                  {(!team.subParts || team.subParts.length === 0) && team.tasks?.length > 0 && (
                    <div className="text-sm text-muted-foreground mt-2">
                      <ul className="list-disc list-inside space-y-1">
                        {team.tasks.slice(0, 3).map((task: string, tIdx: number) => (
                          <li key={tIdx} className="truncate">{task}</li>
                        ))}
                        {team.tasks.length > 3 && (
                          <li className="text-xs">...외 {team.tasks.length - 3}건</li>
                        )}
                      </ul>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* 4주 단위 종합 인포그래픽 - 4주차, 8주차 */}
      <div data-testid="section-quarterly-infographic" className="space-y-4">
        <div className="flex items-center gap-2 px-1">
          <LayoutGrid className="h-5 w-5 text-muted-foreground" data-testid="icon-infographic-section" />
          <h3 className="text-lg font-semibold" data-testid="text-infographic-section-title">4주 단위 종합 인포그래픽</h3>
          <span className="text-sm text-muted-foreground" data-testid="text-infographic-section-desc">- 4주 단위로 집계된 현황을 시각화합니다</span>
        </div>
        <div className="space-y-6">
          {(() => {
            const projectName = sortedDocs[0]?.projectName || "통합정보시스템 구축 사업";
            const quarterlyItems: { key: string; data: any; variant: "primary" | "secondary" }[] = [];

            const maxWeek = Math.max(...safeDocuments.map(d => d.weekNumber || 0), 0);
            if (maxWeek === 0) {
              return (
                <div className="text-center py-8 text-muted-foreground">
                  4주 단위 인포그래픽을 생성하려면 주간 보고 데이터가 필요합니다.
                </div>
              );
            }

            const quarterEnd = Math.ceil(maxWeek / 4) * 4;

            for (let end = quarterEnd; end >= 4; end -= 4) {
              const start = end - 3;
              const qData = aggregateWeeklyToQuarterly(safeDocuments, start, end, projectName);
              if (qData) {
                const isLatest = end === quarterEnd;
                quarterlyItems.push({
                  key: `${end}week`,
                  data: qData,
                  variant: isLatest ? "primary" : "secondary"
                });
              }
            }

            if (quarterlyItems.length === 0) {
              return (
                <div className="text-center py-8 text-muted-foreground">
                  4주 단위 인포그래픽을 생성하려면 주간 보고 데이터가 필요합니다.
                </div>
              );
            }

            return quarterlyItems.map((item) => {
              const filteredWeekNumbers = filteredDocuments
                .filter(d => d.weekNumber)
                .map(d => d.weekNumber!);
              const currentWeek = filteredWeekNumbers.length > 0
                ? Math.max(...filteredWeekNumbers)
                : 1;
              const totalWeeks = Math.max(currentWeek, 52);

              return (
                <div key={item.key} data-testid={`quarterly-infographic-${item.key}`}>
                  {infographicStyle === "analysis" ? (
                    <AnalysisInfographic
                      data={transformToAnalysisData(
                        item.data.projectName,
                        currentWeek,
                        totalWeeks,
                        item.data.overallProgress,
                        item.data.systemProgress,
                        item.data.teamCount,
                        item.data.mainIssues,
                        item.data.keyMilestones
                      )}
                    />
                  ) : (
                    <QuarterlyInfographic data={item.data} variant={item.variant} />
                  )}
                </div>
              );
            });
          })()}

          {sortedDocs.length === 0 && (
            <div className="text-center py-8 text-muted-foreground">
              표시할 주간 보고 데이터가 없습니다.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function generateFlexibleInfographic(doc: TrackedDocument, data: any, isMonthlyMode: boolean = false): InfographicSection[] {
  const sections: InfographicSection[] = [];

  if (data.overallProgress) {
    const actual = data.overallProgress.actual ?? data.overallProgress ?? 0;
    const planned = data.overallProgress.planned ?? 100;
    sections.push({
      type: "gauge",
      title: "종합 공정률",
      icon: "target",
      data: {
        value: typeof actual === "number" ? actual : 0,
        label: "달성률",
        description: `계획 ${planned}% 대비 현재 진행률`
      }
    });
  }

  if (data.systemProgress && Array.isArray(data.systemProgress) && data.systemProgress.length > 0) {
    sections.push({
      type: "progress",
      title: "시스템별 진척도",
      icon: "chart",
      data: data.systemProgress.slice(0, 6).map((sys: any) => ({
        label: sys.name || "시스템",
        current: sys.rate || sys.current || 0,
        target: 100,
        unit: "%"
      }))
    });
  }

  // 투입 인력 현황 섹션
  // 기존 데이터에서 인력 정보 추출 (manpower 필드가 없는 경우 teamReports에서 추출)
  let manpowerData = data.manpower;

  if (!manpowerData && data.teamReports && Array.isArray(data.teamReports)) {
    const changes: Array<{ name: string; team: string; action: 'join' | 'leave'; date: string }> = [];

    // teamReports와 subParts에서 인력 투입 정보 추출
    data.teamReports.forEach((team: any) => {
      const teamName = team.teamName || '';
      const allTasks = [...(team.tasks || [])];

      if (team.subParts && Array.isArray(team.subParts)) {
        team.subParts.forEach((part: any) => {
          if (part.tasks) allTasks.push(...part.tasks);
        });
      }

      // "[인력 투입]" 패턴 찾기
      allTasks.forEach((task: string) => {
        if (typeof task === 'string' && task.includes('인력 투입')) {
          // "인터넷 홈페이지 개발자 손은국 책임 (7/7~)" 형태 파싱
          // 패턴: [인력 투입] 뒤에 오는 이름과 날짜 추출
          const patterns = [
            /\[인력\s*투입\]\s*[-:]?\s*([^(]+?)\s*\((\d{1,2}\/\d{1,2})~?\)/,
            /인력\s*투입\s*[-:]?\s*([^(]+?)\s*\((\d{1,2}\/\d{1,2})~?\)/,
          ];

          for (const pattern of patterns) {
            const match = task.match(pattern);
            if (match) {
              changes.push({
                name: match[1].trim(),
                team: teamName,
                action: 'join',
                date: match[2]
              });
              break;
            }
          }
        }
      });
    });

    if (changes.length > 0) {
      manpowerData = { planned: 0, actual: 0, changes };
    }
  }

  if (manpowerData) {
    sections.push({
      type: "manpower",
      title: "투입 인력 현황",
      icon: "users",
      data: {
        planned: manpowerData.planned || 0,
        actual: manpowerData.actual || 0,
        changes: manpowerData.changes || []
      }
    });
  }

  if (data.teamReports && Array.isArray(data.teamReports) && data.teamReports.length > 0) {
    const allTasks: any[] = [];
    data.teamReports.forEach((team: any) => {
      if (team.tasks && Array.isArray(team.tasks)) {
        team.tasks.slice(0, 2).forEach((task: string) => {
          allTasks.push({
            title: `[${team.teamName}] ${task}`,
            status: "in_progress"
          });
        });
      }
    });

    if (allTasks.length > 0) {
      sections.push({
        type: "tasks",
        title: "금주 주요 업무",
        icon: "check",
        data: allTasks.slice(0, 6)
      });
    }
  }

  if (data.issues && Array.isArray(data.issues) && data.issues.length > 0) {
    sections.push({
      type: "issues",
      title: "주요 이슈",
      icon: "alert",
      data: data.issues.slice(0, 4).map((issue: any, idx: number) => ({
        title: typeof issue === "string" ? issue : issue.title || issue.description || `이슈 ${idx + 1}`,
        severity: issue.severity || (idx === 0 ? "high" : "medium"),
        action: issue.action || issue.resolution
      }))
    });
  }

  const stats: { key: string; value: string | number }[] = [];
  if (data.teamReports) {
    stats.push({ key: "참여 팀", value: `${data.teamReports.length}팀` });
    const totalTasks = data.teamReports.reduce((sum: number, t: any) => sum + (t.tasks?.length || 0), 0);
    stats.push({ key: "업무 항목", value: totalTasks });
  }
  if (data.issues) {
    stats.push({ key: "이슈", value: data.issues.length });
  }
  if (data.risks) {
    stats.push({ key: "리스크", value: data.risks.length });
  }

  if (stats.length >= 2) {
    sections.push({
      type: "stats",
      title: isMonthlyMode ? "월간 현황 요약" : "주간 현황 요약",
      icon: "trending",
      data: stats
    });
  }

  if (sections.length === 0) {
    sections.push({
      type: "text",
      title: isMonthlyMode ? "월간 보고" : "주간 보고",
      icon: "file",
      data: "구조화된 데이터가 없습니다. 문서 내용을 확인해 주세요."
    });
  }

  return sections;
}

interface AnalysisTabProps {
  documents: TrackedDocument[];
  categories: TrackedDocumentCategory[];
  fromWeek: string;
  toWeek: string;
  setFromWeek: (v: string) => void;
  setToWeek: (v: string) => void;
}

function AnalysisTab({ documents, categories, fromWeek, toWeek, setFromWeek, setToWeek }: AnalysisTabProps) {
  const [analysisResult, setAnalysisResult] = useState<any>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [predictionResult, setPredictionResult] = useState<any>(null);
  const [isPredicting, setIsPredicting] = useState(false);
  const [showGraph, setShowGraph] = useState(false);
  const [graphViewType, setGraphViewType] = useState<"timeline" | "cytoscape" | "tree">("timeline");
  const [selectedAnalysisCategory, setSelectedAnalysisCategory] = useState<string>("all");
  const [analysisMode, setAnalysisMode] = useState<"week" | "filename">("week");
  const [selectedFiles, setSelectedFiles] = useState<string[]>([]);
  const { toast } = useToast();

  const safeDocuments = Array.isArray(documents) ? documents : [];

  // 카테고리별 문서 필터링
  const filteredDocuments = selectedAnalysisCategory === "all"
    ? safeDocuments
    : safeDocuments.filter(d => d.categoryId === selectedAnalysisCategory);

  // 선택된 카테고리명 표시용
  const selectedCategoryName = selectedAnalysisCategory === "all"
    ? "전체"
    : categories.find(c => c.id === selectedAnalysisCategory)?.name || "전체";

  // 선택된 카테고리가 주간보고인지 확인
  // 전체 선택 시 문서 중 주차 번호가 있는 비율로 판단
  const hasWeekNumbers = filteredDocuments.filter(d => d.weekNumber).length > 0;
  const selectedCategoryInfo = categories.find(c => c.id === selectedAnalysisCategory);
  const isWeeklyCategory = selectedAnalysisCategory === "all"
    ? hasWeekNumbers  // 전체 선택 시 주차 번호가 있는 문서가 있으면 주간보고로 간주
    : (selectedCategoryInfo?.name?.includes("주간") || selectedCategoryInfo?.period === "weekly" || false);

  // 선택된 카테고리가 월간보고인지 확인
  const isMonthlyCategory = selectedAnalysisCategory !== "all" &&
    (selectedCategoryInfo?.period === "monthly" || selectedCategoryInfo?.name?.includes("월간") || false);

  const { data: graphNodes = [], isLoading: isLoadingNodes } = useQuery<any[]>({
    queryKey: ["/api/document-tracking/graph/nodes"],
    enabled: showGraph,
  });

  const { data: graphEdges = [], isLoading: isLoadingEdges } = useQuery<any[]>({
    queryKey: ["/api/document-tracking/graph/edges"],
    enabled: showGraph,
  });

  const isLoadingGraph = isLoadingNodes || isLoadingEdges;

  const reindexAllMutation = useMutation({
    mutationFn: async () => {
      return apiRequest("/api/document-tracking/reindex-all", {
        method: "POST",
      });
    },
    onSuccess: async (response) => {
      const data = await response.json();
      queryClient.invalidateQueries({ queryKey: ["/api/document-tracking/documents"] });
      queryClient.invalidateQueries({ queryKey: ["/api/document-tracking/graph/nodes"] });
      queryClient.invalidateQueries({ queryKey: ["/api/document-tracking/graph/edges"] });
      toast({
        title: "그래프 재인덱싱 완료",
        description: data.message,
      });
    },
    onError: () => {
      toast({
        title: "재인덱싱 실패",
        variant: "destructive",
      });
    },
  });

  // 필터링된 문서에서 주차 번호 추출
  const weekNumbers = filteredDocuments
    .filter(d => d.weekNumber)
    .map(d => d.weekNumber!)
    .filter((v, i, a) => a.indexOf(v) === i)
    .sort((a, b) => a - b);

  const minWeek = weekNumbers[0] || 1;
  const maxWeek = weekNumbers[weekNumbers.length - 1] || 52;

  // 파일명 목록 추출 (파일명 비교 모드용)
  const availableFilenames = filteredDocuments
    .map(d => ({ id: d.id, filename: d.filename, weekNumber: d.weekNumber }))
    .sort((a, b) => (b.weekNumber || 0) - (a.weekNumber || 0));

  const handleAnalyze = async () => {
    if (analysisMode === "week") {
      // 주간보고 카테고리는 주차 범위 필수, 월간보고 카테고리는 년월 범위 필수
      if (isWeeklyCategory && (!fromWeek || !toWeek)) {
        toast({ title: "주차 범위를 입력해 주세요.", variant: "destructive" });
        return;
      }
      if (isMonthlyCategory && (!fromWeek || !toWeek)) {
        toast({ title: "년월 범위를 입력해 주세요. (예: 2501 ~ 2512)", variant: "destructive" });
        return;
      }
    } else {
      if (selectedFiles.length < 2) {
        toast({ title: "비교할 파일을 2개 이상 선택해 주세요.", variant: "destructive" });
        return;
      }
    }

    setIsAnalyzing(true);
    try {
      const timestamp = Date.now();
      const categoryParam = selectedAnalysisCategory !== "all" ? `&categoryId=${selectedAnalysisCategory}` : "";

      let url: string;
      if (analysisMode === "week") {
        const from = fromWeek || "1";
        const to = toWeek || "999";
        if (isMonthlyCategory) {
          // 월간보고: yearMonth 범위로 필터링 (YYMM 형식)
          url = `/api/document-tracking/changes/summary?fromYearMonth=${from}&toYearMonth=${to}${categoryParam}&_t=${timestamp}`;
        } else {
          // 주간보고: 주차 범위로 필터링
          url = `/api/document-tracking/changes/summary?fromWeek=${from}&toWeek=${to}${categoryParam}&_t=${timestamp}`;
        }
      } else {
        const fileIds = selectedFiles.join(",");
        url = `/api/document-tracking/changes/compare-files?fileIds=${fileIds}${categoryParam}&_t=${timestamp}`;
      }

      const response = await apiRequest(url);
      const data = await response.json();
      console.log("[DocumentTracking] API Response:", JSON.stringify(data, null, 2));
      setAnalysisResult(data);
    } catch (error) {
      console.error("[DocumentTracking] API Error:", error);
      toast({ title: "분석 중 오류가 발생했습니다.", variant: "destructive" });
    } finally {
      setIsAnalyzing(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="pt-4">
          <div className="space-y-4">
            <div className="flex items-end gap-4 flex-wrap">
              <div className="space-y-2">
                <Label>구분 (카테고리)</Label>
                <Select value={selectedAnalysisCategory} onValueChange={(v) => {
                  setSelectedAnalysisCategory(v);
                  setSelectedFiles([]);
                  setAnalysisResult(null);
                }}>
                  <SelectTrigger className="w-48" data-testid="select-analysis-category">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">전체</SelectItem>
                    {categories.map((cat) => (
                      <SelectItem key={cat.id} value={cat.id}>
                        {cat.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>분석 방식</Label>
                <Select value={analysisMode} onValueChange={(v) => {
                  setAnalysisMode(v as "week" | "filename");
                  setAnalysisResult(null);
                }}>
                  <SelectTrigger className="w-40" data-testid="select-analysis-mode">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="week">{isMonthlyCategory ? "월간 범위" : "주차 범위"}</SelectItem>
                    <SelectItem value="filename">파일 선택</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {analysisMode === "week" ? (
              <div className="flex items-end gap-4 flex-wrap">
                <div className="space-y-2">
                  <Label>{isMonthlyCategory ? "시작 년월" : "시작 주차"} {!isWeeklyCategory && !isMonthlyCategory && "(선택)"}</Label>
                  <Input
                    type={isMonthlyCategory ? "text" : "number"}
                    value={fromWeek}
                    onChange={(e) => setFromWeek(e.target.value)}
                    placeholder={isMonthlyCategory ? "예: 2501" : (weekNumbers.length > 0 ? `예: ${minWeek}` : "주차 없음")}
                    className="w-28"
                    data-testid="input-analysis-from-week"
                  />
                  {isMonthlyCategory && <p className="text-xs text-muted-foreground">YYMM 형식 (예: 2501 = 25년 1월)</p>}
                </div>
                <div className="space-y-2">
                  <Label>{isMonthlyCategory ? "종료 년월" : "종료 주차"} {!isWeeklyCategory && !isMonthlyCategory && "(선택)"}</Label>
                  <Input
                    type={isMonthlyCategory ? "text" : "number"}
                    value={toWeek}
                    onChange={(e) => setToWeek(e.target.value)}
                    placeholder={isMonthlyCategory ? "예: 2512" : (weekNumbers.length > 0 ? `예: ${maxWeek}` : "주차 없음")}
                    className="w-28"
                    data-testid="input-analysis-to-week"
                  />
                  {isMonthlyCategory && <p className="text-xs text-muted-foreground">YYMM 형식 (예: 2512 = 25년 12월)</p>}
                </div>
                <Button
                  onClick={handleAnalyze}
                  disabled={isAnalyzing || filteredDocuments.length === 0}
                  data-testid="button-analyze"
                >
                  {isAnalyzing ? (
                    <>
                      <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                      분석 중...
                    </>
                  ) : (
                    <>
                      <Search className="h-4 w-4 mr-2" />
                      변경사항 분석
                    </>
                  )}
                </Button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label>비교할 파일 선택 ({selectedFiles.length}개 선택됨)</Label>
                  {selectedFiles.length > 0 && (
                    <Button variant="ghost" size="sm" onClick={() => setSelectedFiles([])}>
                      선택 해제
                    </Button>
                  )}
                </div>
                <div className="border rounded-lg p-3 max-h-48 overflow-y-auto bg-muted/30">
                  {availableFilenames.length === 0 ? (
                    <p className="text-sm text-muted-foreground text-center py-2">
                      선택한 카테고리에 등록된 문서가 없습니다.
                    </p>
                  ) : (
                    <div className="space-y-1">
                      {availableFilenames.map((file) => (
                        <div
                          key={file.id}
                          className={`flex items-center gap-2 p-2 rounded cursor-pointer hover-elevate ${
                            selectedFiles.includes(file.id) ? 'bg-primary/10 border border-primary/30' : ''
                          }`}
                          onClick={() => {
                            if (selectedFiles.includes(file.id)) {
                              setSelectedFiles(selectedFiles.filter(f => f !== file.id));
                            } else {
                              setSelectedFiles([...selectedFiles, file.id]);
                            }
                          }}
                          data-testid={`file-select-${file.id}`}
                        >
                          <Checkbox
                            checked={selectedFiles.includes(file.id)}
                            onClick={(e) => e.stopPropagation()}
                            onCheckedChange={(checked) => {
                              if (checked) {
                                setSelectedFiles([...selectedFiles, file.id]);
                              } else {
                                setSelectedFiles(selectedFiles.filter(f => f !== file.id));
                              }
                            }}
                          />
                          <span className="text-sm flex-1 truncate">{file.filename}</span>
                          {file.weekNumber && (
                            <Badge variant="outline" className="text-xs">{file.weekNumber}주차</Badge>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <Button
                  onClick={handleAnalyze}
                  disabled={isAnalyzing || selectedFiles.length < 2}
                  data-testid="button-analyze-files"
                >
                  {isAnalyzing ? (
                    <>
                      <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                      분석 중...
                    </>
                  ) : (
                    <>
                      <GitCompare className="h-4 w-4 mr-2" />
                      선택 파일 비교 분석
                    </>
                  )}
                </Button>
                {selectedFiles.length === 1 && (
                  <p className="text-sm text-muted-foreground">
                    비교 분석을 위해 파일을 2개 이상 선택해 주세요.
                  </p>
                )}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {analysisResult && (
        <DocumentTrackingVisualization
          fromWeek={parseInt(fromWeek)}
          toWeek={parseInt(toWeek)}
          isMonthlyMode={analysisResult.isMonthlyMode || false}
          progressTrend={analysisResult.progressTrend || []}
          changesByWeek={analysisResult.changesByWeek || []}
          teamReportsData={analysisResult.teamReportsData || []}
          taskContinuityAnalysis={analysisResult.taskContinuityAnalysis || []}
        />
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <GitCompare className="h-5 w-5" />
            Graph RAG 시각화
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex gap-2">
            <Button
              variant={showGraph ? "default" : "outline"}
              onClick={() => setShowGraph(!showGraph)}
              data-testid="button-toggle-graph"
            >
              {showGraph ? "그래프 숨기기" : "그래프 노드 보기"}
            </Button>
            <Button
              variant="outline"
              onClick={() => reindexAllMutation.mutate()}
              disabled={reindexAllMutation.isPending || documents.length === 0}
              data-testid="button-reindex-all"
            >
              {reindexAllMutation.isPending ? (
                <>
                  <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                  재인덱싱 중...
                </>
              ) : (
                <>
                  <RefreshCw className="h-4 w-4 mr-2" />
                  전체 그래프 재인덱싱
                </>
              )}
            </Button>
          </div>

          {showGraph && isLoadingGraph && (
            <div className="flex items-center gap-2 mt-4 text-muted-foreground">
              <RefreshCw className="h-4 w-4 animate-spin" />
              <span>그래프 데이터 로딩 중...</span>
            </div>
          )}

          {showGraph && !isLoadingGraph && graphNodes.length > 0 && (
            <div className="mt-4 space-y-4">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-medium">시각화 유형:</span>
                <Button
                  variant={graphViewType === "timeline" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setGraphViewType("timeline")}
                  data-testid="button-view-timeline"
                >
                  변경 타임라인
                </Button>
                <Button
                  variant={graphViewType === "cytoscape" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setGraphViewType("cytoscape")}
                  data-testid="button-view-cytoscape"
                >
                  Cytoscape 그래프
                </Button>
                <Button
                  variant={graphViewType === "tree" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setGraphViewType("tree")}
                  data-testid="button-view-tree"
                >
                  트리 (마인드맵)
                </Button>
              </div>
              {graphViewType === "timeline" ? (
                <DocumentChangeTimeline
                  nodes={graphNodes.map((n: any) => ({
                    ...n,
                    weekNumber: n.weekNumber || parseInt(fromWeek) || 1,
                    changeType: n.properties?.changeType || "added",
                  }))}
                  edges={graphEdges}
                  fromWeek={parseInt(fromWeek) || 1}
                  toWeek={parseInt(toWeek) || 4}
                />
              ) : graphViewType === "cytoscape" ? (
                <CytoscapeGraph
                  nodes={graphNodes}
                  edges={graphEdges}
                  title="프로젝트 Knowledge Graph"
                  height={600}
                />
              ) : (
                <GraphVisualization nodes={graphNodes} edges={graphEdges} />
              )}
            </div>
          )}

          {showGraph && !isLoadingGraph && graphNodes.length === 0 && (
            <div className="text-sm text-muted-foreground mt-4 space-y-2">
              <p>그래프 노드가 없습니다.</p>
              <p>문서가 등록되어 있다면 위의 "전체 그래프 재인덱싱" 버튼을 클릭하세요.</p>
            </div>
          )}

          {showGraph && !isLoadingGraph && graphNodes.length > 0 && (
            <div className="text-xs text-muted-foreground mt-2 p-2 bg-muted/30 rounded">
              노드 상세 정보에서 주차 정보가 올바르지 않으면 "전체 그래프 재인덱싱" 버튼을 클릭하여
              모든 문서의 그래프 노드를 다시 생성하세요.
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <TrendingUp className="h-5 w-5" />
            향후 예측 분석
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Button
            onClick={async () => {
              setIsPredicting(true);
              try {
                const response = await apiRequest("/api/document-tracking/chat/query", {
                  method: "POST",
                  body: JSON.stringify({ message: "향후 3주 예측 분석" }),
                });
                const data = await response.json();
                console.log("[DocumentTracking] Prediction Response:", data);
                setPredictionResult(data);
              } catch (error) {
                console.error("[DocumentTracking] Prediction Error:", error);
                toast({ title: "예측 분석 중 오류가 발생했습니다.", variant: "destructive" });
              } finally {
                setIsPredicting(false);
              }
            }}
            disabled={isPredicting || safeDocuments.length < 3}
            data-testid="button-predict"
          >
            {isPredicting ? (
              <>
                <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                분석 중...
              </>
            ) : (
              <>
                <TrendingUp className="h-4 w-4 mr-2" />
                향후 3주 예측
              </>
            )}
          </Button>

          {safeDocuments.length < 3 && (
            <p className="text-sm text-muted-foreground mt-2">
              예측을 위해 최소 3개 이상의 주간보고 데이터가 필요합니다.
            </p>
          )}

          {predictionResult?.progressForecast && predictionResult.progressForecast.length > 0 && (
            <div className="mt-4 space-y-4" data-testid="prediction-results">
              <div className="p-4 rounded-lg border bg-blue-50 dark:bg-blue-950 border-blue-200 dark:border-blue-800" data-testid="progress-forecast-section">
                <h4 className="font-medium text-blue-700 dark:text-blue-300 mb-3 flex items-center gap-2">
                  <TrendingUp className="h-4 w-4" />
                  공정률 전망 (향후 3주)
                </h4>
                <div className="grid grid-cols-3 gap-4">
                  {predictionResult.progressForecast.map((forecast: any, idx: number) => {
                    const gap = (forecast.predictedActual ?? 0) - (forecast.predictedPlanned ?? 0);
                    const status = gap >= 0 ? "정상" : gap > -2 ? "주의" : "위험";
                    const statusColor = gap >= 0
                      ? "text-green-600 dark:text-green-400"
                      : gap > -2
                        ? "text-yellow-600 dark:text-yellow-400"
                        : "text-red-600 dark:text-red-400";

                    return (
                      <div key={idx} className="bg-white dark:bg-gray-900 rounded-lg p-3 border" data-testid={`forecast-card-${idx}`}>
                        <div className="text-sm text-muted-foreground" data-testid={`forecast-week-${idx}`}>{forecast.weekNumber}주차</div>
                        <div className="text-2xl font-bold" data-testid={`forecast-actual-${idx}`}>{(forecast.predictedActual ?? 0).toFixed(1)}%</div>
                        <div className="flex items-center justify-between gap-2 text-xs mt-1">
                          <span className="text-muted-foreground">계획: {(forecast.predictedPlanned ?? 0).toFixed(1)}%</span>
                          <Badge variant="outline" className={statusColor} data-testid={`forecast-status-${idx}`}>{status}</Badge>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {predictionResult.predictions && predictionResult.predictions.length > 0 && (
                <div className="p-4 rounded-lg border bg-orange-50 dark:bg-orange-950 border-orange-200 dark:border-orange-800" data-testid="predictions-section">
                  <h4 className="font-medium text-orange-700 dark:text-orange-300 mb-3 flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4" />
                    예상 이슈 및 리스크
                  </h4>
                  <div className="space-y-3">
                    {predictionResult.predictions.map((pred: any, idx: number) => (
                      <div key={idx} className="bg-white dark:bg-gray-900 rounded-lg p-3 border" data-testid={`prediction-card-${idx}`}>
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <span className="font-medium" data-testid={`prediction-week-${idx}`}>{pred.weekNumber}주차</span>
                          <Badge
                            variant="outline"
                            className={
                              pred.confidence === "high"
                                ? "text-green-600"
                                : pred.confidence === "medium"
                                  ? "text-yellow-600"
                                  : "text-gray-500"
                            }
                            data-testid={`prediction-confidence-${idx}`}
                          >
                            신뢰도: {pred.confidence === "high" ? "높음" : pred.confidence === "medium" ? "보통" : "낮음"}
                          </Badge>
                        </div>
                        {pred.predictedIssues && pred.predictedIssues.length > 0 ? (
                          <ul className="text-sm text-muted-foreground space-y-1" data-testid={`prediction-issues-${idx}`}>
                            {pred.predictedIssues.map((issue: string, i: number) => (
                              <li key={i} className="flex items-start gap-2" data-testid={`prediction-issue-${idx}-${i}`}>
                                <span className="text-orange-500">•</span>
                                <span>{issue}</span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-sm text-muted-foreground italic">특이사항 없음</p>
                        )}
                        <p className="text-xs text-muted-foreground mt-2">{pred.rationale || ""}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {predictionResult?.summary && !predictionResult.progressForecast && (
            <div className="mt-4 p-4 bg-muted rounded-lg">
              <pre className="whitespace-pre-wrap text-sm">{predictionResult.summary}</pre>
            </div>
          )}
        </CardContent>
      </Card>

      {!analysisResult && !predictionResult && (
        <div className="text-center py-12 text-muted-foreground">
          <GitCompare className="h-12 w-12 mx-auto mb-4 opacity-50" />
          <p>주차 범위를 선택하고 분석 버튼을 클릭하세요.</p>
          <p className="text-sm mt-2">주간보고서 간의 변경사항과 진척률 추이를 확인할 수 있습니다.</p>
        </div>
      )}
    </div>
  );
}
