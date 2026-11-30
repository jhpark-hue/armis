import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { 
  AlertCircle, 
  BookTemplate,
  CheckCircle2, 
  Clock, 
  Code2, 
  Copy,
  Eye, 
  FileCode,
  FolderOpen,
  Play, 
  Plus, 
  RefreshCw, 
  Shield,
  Trash2,
  XCircle
} from "lucide-react";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

interface RModule {
  id: string;
  name: string;
  description: string | null;
  category: string;
  code: string;
  entryFunction: string;
  inputSchema: any;
  outputSchema: any;
  columnMappings: any;
  refactoredCode: string | null;
  validationErrors: any[] | null;
  securityScanResult: any[] | null;
  status: string;
  isActive: boolean;
  approvedBy: string | null;
  approvedAt: string | null;
  executionCount: number;
  lastExecutedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface RModuleExecution {
  id: string;
  moduleId: string;
  executedBy: string;
  status: string;
  inputData: any;
  outputData: any;
  errorMessage: string | null;
  executionTimeMs: number | null;
  createdAt: string;
}

interface RTemplate {
  id: string;
  name: string;
  category: string;
  description: string;
  path: string;
  entryFunction: string;
  requiredPackages: string[];
  inputSchema: {
    columns: string[];
  };
}

interface RTemplateManifest {
  version: string;
  lastUpdated: string;
  namingConventions: {
    fileExtension: string;
    fileNaming: string;
    variableNaming: string;
    functionNaming: string;
    className: string;
    globalConstants: string;
    forbiddenCharacters: string[];
  };
  categories: Array<{
    id: string;
    name: string;
    description: string;
  }>;
  templates: RTemplate[];
}

export function RModuleManagement() {
  const { toast } = useToast();
  const [selectedModule, setSelectedModule] = useState<RModule | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [activeTab, setActiveTab] = useState("modules");
  const [selectedTemplate, setSelectedTemplate] = useState<RTemplate | null>(null);
  const [newModule, setNewModule] = useState({
    name: "",
    description: "",
    category: "general",
    code: "",
    entryFunction: "main",
  });

  const { data: templateManifest, isLoading: templateLoading } = useQuery<RTemplateManifest>({
    queryKey: ["/api/r-templates/manifest"],
    queryFn: async () => {
      const res = await fetch("/api/r-templates/manifest");
      if (!res.ok) throw new Error("템플릿 매니페스트 로드 실패");
      return res.json();
    },
  });

  const { data: modules, isLoading, refetch } = useQuery<RModule[]>({
    queryKey: ["/api/admin/r-modules"],
    queryFn: async () => {
      const res = await fetch("/api/admin/r-modules");
      if (!res.ok) {
        throw new Error("모듈 목록 조회 실패");
      }
      return res.json();
    },
  });

  const toggleMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/admin/r-modules/${id}/toggle`, {
        method: "POST",
      });
      if (!res.ok) throw new Error("토글 실패");
      return res.json();
    },
    onSuccess: (data) => {
      toast({
        title: data.isActive ? "모듈 활성화됨" : "모듈 비활성화됨",
        description: data.name,
      });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/r-modules"] });
    },
    onError: (error: Error) => {
      toast({
        title: "오류",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const approveMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/admin/r-modules/${id}/approve`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ approvedBy: "admin" }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "승인 실패");
      }
      return res.json();
    },
    onSuccess: () => {
      toast({
        title: "모듈 승인됨",
        description: "이제 모듈을 실행할 수 있습니다.",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/r-modules"] });
    },
    onError: (error: Error) => {
      toast({
        title: "승인 실패",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/admin/r-modules/${id}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("삭제 실패");
      return res.json();
    },
    onSuccess: () => {
      toast({
        title: "모듈 삭제됨",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/r-modules"] });
      setSelectedModule(null);
    },
    onError: (error: Error) => {
      toast({
        title: "삭제 실패",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const createMutation = useMutation({
    mutationFn: async (data: typeof newModule) => {
      const res = await fetch("/api/admin/r-modules", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(data),
      });
      if (!res.ok) {
        const result = await res.json();
        throw new Error(result.error || "생성 실패");
      }
      return res.json();
    },
    onSuccess: () => {
      toast({
        title: "모듈 생성됨",
        description: "보안 검사 후 승인이 필요합니다.",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/r-modules"] });
      setShowAddForm(false);
      setNewModule({
        name: "",
        description: "",
        category: "general",
        code: "",
        entryFunction: "main",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "생성 실패",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "approved":
        return <Badge className="bg-green-500"><CheckCircle2 className="w-3 h-3 mr-1" />승인됨</Badge>;
      case "pending":
        return <Badge variant="secondary"><Clock className="w-3 h-3 mr-1" />대기중</Badge>;
      case "rejected":
        return <Badge variant="destructive"><XCircle className="w-3 h-3 mr-1" />거부됨</Badge>;
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  const getSecurityBadge = (issues: any[] | null) => {
    if (!issues || issues.length === 0) {
      return <Badge className="bg-green-500"><Shield className="w-3 h-3 mr-1" />안전</Badge>;
    }
    const hasCritical = issues.some((i: any) => i.severity === "critical" || i.severity === "high");
    if (hasCritical) {
      return <Badge variant="destructive"><AlertCircle className="w-3 h-3 mr-1" />보안 위험</Badge>;
    }
    return <Badge variant="secondary"><AlertCircle className="w-3 h-3 mr-1" />경고 {issues.length}건</Badge>;
  };

  const getCategoryName = (categoryId: string) => {
    const category = templateManifest?.categories.find(c => c.id === categoryId);
    return category?.name || categoryId;
  };

  const loadTemplateCode = async (template: RTemplate) => {
    try {
      const res = await fetch(`/api/r-templates/code/${template.path}`);
      if (!res.ok) throw new Error("템플릿 코드 로드 실패");
      const code = await res.text();
      setNewModule({
        name: template.name,
        description: template.description,
        category: template.category,
        code: code,
        entryFunction: template.entryFunction,
      });
      setShowAddForm(true);
      setActiveTab("modules");
      toast({
        title: "템플릿 로드 완료",
        description: `${template.name} 템플릿이 로드되었습니다. 필요에 맞게 수정 후 등록하세요.`,
      });
    } catch (error) {
      toast({
        title: "템플릿 로드 실패",
        description: "템플릿 코드를 불러오는데 실패했습니다.",
        variant: "destructive",
      });
    }
  };

  return (
    <div className="space-y-6">
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <div className="flex items-center justify-between mb-4">
          <TabsList>
            <TabsTrigger value="modules" className="gap-2" data-testid="tab-modules">
              <Code2 className="w-4 h-4" />
              등록된 모듈
            </TabsTrigger>
            <TabsTrigger value="templates" className="gap-2" data-testid="tab-templates">
              <BookTemplate className="w-4 h-4" />
              R 템플릿
            </TabsTrigger>
          </TabsList>
          
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => refetch()} data-testid="button-refresh-modules">
              <RefreshCw className="w-4 h-4 mr-2" />
              새로고침
            </Button>
            <Dialog open={showAddForm} onOpenChange={setShowAddForm}>
              <DialogTrigger asChild>
                <Button size="sm" data-testid="button-add-r-module">
                  <Plus className="w-4 h-4 mr-2" />
                  모듈 추가
                </Button>
              </DialogTrigger>
            <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>새 R 모듈 등록</DialogTitle>
              </DialogHeader>
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="module-name">모듈 이름</Label>
                  <Input
                    id="module-name"
                    value={newModule.name}
                    onChange={(e) => setNewModule({ ...newModule, name: e.target.value })}
                    placeholder="예: 회귀분석 모듈"
                    data-testid="input-module-name"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="module-description">설명</Label>
                  <Textarea
                    id="module-description"
                    value={newModule.description}
                    onChange={(e) => setNewModule({ ...newModule, description: e.target.value })}
                    placeholder="모듈 설명"
                    data-testid="input-module-description"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="module-category">카테고리</Label>
                  <Select
                    value={newModule.category}
                    onValueChange={(v) => setNewModule({ ...newModule, category: v })}
                  >
                    <SelectTrigger id="module-category" data-testid="select-module-category">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="general">일반</SelectItem>
                      <SelectItem value="statistics">통계분석</SelectItem>
                      <SelectItem value="ml">머신러닝</SelectItem>
                      <SelectItem value="visualization">시각화</SelectItem>
                      <SelectItem value="data_processing">데이터처리</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="module-entry">진입 함수명</Label>
                  <Input
                    id="module-entry"
                    value={newModule.entryFunction}
                    onChange={(e) => setNewModule({ ...newModule, entryFunction: e.target.value })}
                    placeholder="main"
                    data-testid="input-module-entry"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="module-code">R 코드</Label>
                  <Textarea
                    id="module-code"
                    value={newModule.code}
                    onChange={(e) => setNewModule({ ...newModule, code: e.target.value })}
                    placeholder="# R 코드를 입력하세요"
                    className="font-mono text-sm min-h-[200px]"
                    data-testid="input-module-code"
                  />
                </div>
                <Button
                  className="w-full"
                  onClick={() => createMutation.mutate(newModule)}
                  disabled={!newModule.name || !newModule.code || createMutation.isPending}
                  data-testid="button-submit-module"
                >
                  {createMutation.isPending ? "등록 중..." : "모듈 등록"}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </div>
        </div>

        <TabsContent value="modules" className="space-y-4">
          {isLoading ? (
            <div className="text-center py-8 text-muted-foreground">로딩 중...</div>
          ) : !modules || modules.length === 0 ? (
            <Card>
              <CardContent className="py-8 text-center text-muted-foreground">
                등록된 R 모듈이 없습니다.
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-4">
              {modules.map((module, index) => (
                <Card 
                  key={module.id} 
                  className={!module.isActive ? "opacity-60" : ""}
                  data-testid={`card-r-module-${index}`}
                >
                  <CardContent className="p-6">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex-1 space-y-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-lg font-semibold" data-testid={`text-module-name-${index}`}>
                            {module.name}
                          </h4>
                          {getStatusBadge(module.status)}
                          {getSecurityBadge(module.securityScanResult)}
                          <Badge variant={module.isActive ? "default" : "secondary"}>
                            {module.isActive ? "활성" : "비활성"}
                          </Badge>
                          <Badge variant="outline">{module.category}</Badge>
                        </div>
                        {module.description && (
                          <p className="text-sm text-muted-foreground">{module.description}</p>
                        )}
                        <div className="flex items-center gap-4 text-xs text-muted-foreground">
                          <span>진입함수: <code className="bg-muted px-1 rounded">{module.entryFunction}</code></span>
                          <span>실행횟수: {module.executionCount}</span>
                          {module.approvedBy && (
                            <span>승인자: {module.approvedBy}</span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="flex items-center gap-2">
                          <Label htmlFor={`toggle-module-${module.id}`} className="text-sm text-muted-foreground">
                            {module.isActive ? "활성" : "비활성"}
                          </Label>
                          <Switch
                            id={`toggle-module-${module.id}`}
                            checked={module.isActive}
                            onCheckedChange={() => toggleMutation.mutate(module.id)}
                            disabled={toggleMutation.isPending}
                            data-testid={`switch-toggle-module-${index}`}
                          />
                        </div>
                        
                        {module.status === "pending" && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => approveMutation.mutate(module.id)}
                            disabled={approveMutation.isPending}
                            data-testid={`button-approve-module-${index}`}
                          >
                            <CheckCircle2 className="w-4 h-4 mr-1" />
                            승인
                          </Button>
                        )}
                        
                        <Dialog>
                          <DialogTrigger asChild>
                            <Button size="sm" variant="outline" data-testid={`button-view-module-${index}`}>
                              <Eye className="w-4 h-4 mr-1" />
                              상세
                            </Button>
                          </DialogTrigger>
                          <DialogContent className="max-w-3xl max-h-[80vh] overflow-y-auto">
                            <DialogHeader>
                              <DialogTitle>{module.name}</DialogTitle>
                            </DialogHeader>
                            <div className="space-y-4">
                              <div className="flex items-center gap-2 flex-wrap">
                                {getStatusBadge(module.status)}
                                {getSecurityBadge(module.securityScanResult)}
                                <Badge variant="outline">{module.category}</Badge>
                              </div>
                              
                              <Accordion type="single" collapsible className="w-full">
                                <AccordionItem value="code">
                                  <AccordionTrigger>
                                    <div className="flex items-center gap-2">
                                      <Code2 className="w-4 h-4" />
                                      원본 코드
                                    </div>
                                  </AccordionTrigger>
                                  <AccordionContent>
                                    <pre className="bg-muted p-4 rounded-lg overflow-x-auto text-sm font-mono">
                                      {module.code}
                                    </pre>
                                  </AccordionContent>
                                </AccordionItem>
                                
                                {module.refactoredCode && (
                                  <AccordionItem value="refactored">
                                    <AccordionTrigger>
                                      <div className="flex items-center gap-2">
                                        <Code2 className="w-4 h-4" />
                                        리팩토링된 코드
                                      </div>
                                    </AccordionTrigger>
                                    <AccordionContent>
                                      <pre className="bg-muted p-4 rounded-lg overflow-x-auto text-sm font-mono">
                                        {module.refactoredCode}
                                      </pre>
                                    </AccordionContent>
                                  </AccordionItem>
                                )}
                                
                                {module.securityScanResult && module.securityScanResult.length > 0 && (
                                  <AccordionItem value="security">
                                    <AccordionTrigger>
                                      <div className="flex items-center gap-2">
                                        <Shield className="w-4 h-4" />
                                        보안 스캔 결과 ({module.securityScanResult.length}건)
                                      </div>
                                    </AccordionTrigger>
                                    <AccordionContent>
                                      <div className="space-y-2">
                                        {module.securityScanResult.map((issue: any, i: number) => (
                                          <div key={i} className="flex items-start gap-2 p-2 bg-muted rounded">
                                            <Badge 
                                              variant={issue.severity === "critical" || issue.severity === "high" ? "destructive" : "secondary"}
                                            >
                                              {issue.severity}
                                            </Badge>
                                            <div>
                                              <p className="text-sm font-medium">{issue.type}</p>
                                              <p className="text-xs text-muted-foreground">{issue.message}</p>
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    </AccordionContent>
                                  </AccordionItem>
                                )}
                                
                                {module.columnMappings && Object.keys(module.columnMappings).length > 0 && (
                                  <AccordionItem value="mappings">
                                    <AccordionTrigger>
                                      <div className="flex items-center gap-2">
                                        컬럼 매핑
                                      </div>
                                    </AccordionTrigger>
                                    <AccordionContent>
                                      <pre className="bg-muted p-4 rounded-lg overflow-x-auto text-sm font-mono">
                                        {JSON.stringify(module.columnMappings, null, 2)}
                                      </pre>
                                    </AccordionContent>
                                  </AccordionItem>
                                )}
                              </Accordion>
                              
                              <div className="flex gap-2 pt-4 border-t">
                                {module.status === "approved" && (
                                  <Button size="sm" data-testid="button-execute-module">
                                    <Play className="w-4 h-4 mr-1" />
                                    실행
                                  </Button>
                                )}
                                <Button 
                                  size="sm" 
                                  variant="destructive"
                                  onClick={() => {
                                    if (confirm("정말 삭제하시겠습니까?")) {
                                      deleteMutation.mutate(module.id);
                                    }
                                  }}
                                  disabled={deleteMutation.isPending}
                                  data-testid="button-delete-module"
                                >
                                  <Trash2 className="w-4 h-4 mr-1" />
                                  삭제
                                </Button>
                              </div>
                            </div>
                          </DialogContent>
                        </Dialog>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="templates" className="space-y-4">
          <div className="mb-4">
            <h3 className="text-lg font-semibold">R 템플릿 라이브러리</h3>
            <p className="text-sm text-muted-foreground">
              사전 정의된 R 분석 템플릿을 선택하여 새 모듈로 등록할 수 있습니다.
            </p>
          </div>

          {templateManifest?.namingConventions && (
            <Card className="mb-4">
              <CardHeader>
                <CardTitle className="text-sm flex items-center gap-2">
                  <FileCode className="w-4 h-4" />
                  R 코드 스타일 규칙
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs space-y-1">
                <p><strong>파일명:</strong> {templateManifest.namingConventions.fileNaming}</p>
                <p><strong>변수명:</strong> {templateManifest.namingConventions.variableNaming}</p>
                <p><strong>함수명:</strong> {templateManifest.namingConventions.functionNaming}</p>
                <p><strong>클래스명:</strong> {templateManifest.namingConventions.className}</p>
                <p><strong>상수:</strong> {templateManifest.namingConventions.globalConstants}</p>
                <p className="text-destructive"><strong>금지 문자:</strong> {templateManifest.namingConventions.forbiddenCharacters.join(", ")}</p>
              </CardContent>
            </Card>
          )}

          {templateManifest?.categories.map((category) => {
            const categoryTemplates = templateManifest.templates.filter(t => t.category === category.id);
            if (categoryTemplates.length === 0) return null;
            
            return (
              <Card key={category.id} data-testid={`card-template-category-${category.id}`}>
                <CardHeader>
                  <CardTitle className="text-md flex items-center gap-2">
                    <FolderOpen className="w-4 h-4" />
                    {category.name}
                    <Badge variant="secondary">{categoryTemplates.length}</Badge>
                  </CardTitle>
                  <p className="text-sm text-muted-foreground">{category.description}</p>
                </CardHeader>
                <CardContent>
                  <div className="grid gap-3">
                    {categoryTemplates.map((template, index) => (
                      <div 
                        key={template.id}
                        className="flex items-center justify-between p-3 border rounded-lg hover-elevate"
                        data-testid={`template-item-${template.id}`}
                      >
                        <div className="space-y-1">
                          <h4 className="font-medium">{template.name}</h4>
                          <p className="text-sm text-muted-foreground">{template.description}</p>
                          <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            <code className="bg-muted px-1 rounded">{template.entryFunction}()</code>
                            <span>|</span>
                            <span>필요 패키지: {template.requiredPackages.join(", ")}</span>
                          </div>
                        </div>
                        <Button 
                          size="sm" 
                          variant="outline"
                          onClick={() => loadTemplateCode(template)}
                          data-testid={`button-load-template-${template.id}`}
                        >
                          <Copy className="w-4 h-4 mr-1" />
                          템플릿 로드
                        </Button>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            );
          })}

          {!templateManifest && (
            <Card>
              <CardContent className="py-8 text-center text-muted-foreground">
                템플릿을 불러오는 중...
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
