import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { RefreshCw, LayoutDashboard, GitBranch, TrendingUp, AlertCircle, Activity, ExternalLink, BookOpen, FileText } from "lucide-react";
import { Link } from "wouter";

interface PlatformModule {
  id: string;
  name: string;
  displayName: string;
  description: string;
  version: string;
  isEnabled: boolean;
  status: string;
  createdAt: string;
  updatedAt: string;
  metrics?: {
    totalApiCalls: number;
    totalErrors: number;
    avgLatency: number;
  };
}

interface ModuleApiLog {
  id: string;
  moduleId: string;
  endpoint: string;
  method: string;
  statusCode: number;
  latencyMs: number;
  createdAt: string;
}

const moduleIcons: Record<string, typeof LayoutDashboard> = {
  dashboard: LayoutDashboard,
  workflow: GitBranch,
  prediction: TrendingUp,
  "knowledge-base": BookOpen,
  "document-writer": FileText,
};

const moduleUrls: Record<string, string> = {
  dashboard: "/dashboard",
  workflow: "/workflow",
  prediction: "/prediction",
  "knowledge-base": "/knowledge-base",
  "document-writer": "/document-writer",
};

export function ModuleMonitoring() {
  const { toast } = useToast();

  const { data: modules, isLoading, refetch } = useQuery<PlatformModule[]>({
    queryKey: ["/api/modules"],
  });

  const initModulesMutation = useMutation({
    mutationFn: async () => {
      return apiRequest("/api/modules/init", { method: "POST" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/modules"] });
      toast({ title: "모듈 초기화 완료", description: "기본 모듈이 등록되었습니다." });
    },
    onError: (error: any) => {
      toast({ title: "초기화 실패", description: error.message, variant: "destructive" });
    },
  });

  const toggleModuleMutation = useMutation({
    mutationFn: async (moduleId: string) => {
      return apiRequest(`/api/modules/${moduleId}/toggle`, { method: "POST" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/modules"] });
      toast({ title: "모듈 상태 변경됨" });
    },
    onError: (error: any) => {
      toast({ title: "상태 변경 실패", description: error.message, variant: "destructive" });
    },
  });

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }

  const hasModules = modules && modules.length > 0;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold" data-testid="text-module-title">플랫폼 모듈 관리</h2>
          <p className="text-sm text-muted-foreground">대시보드, 워크플로우, 예측 분석 모듈의 상태를 모니터링하고 관리합니다.</p>
        </div>
        <div className="flex items-center gap-2">
          {!hasModules && (
            <Button
              onClick={() => initModulesMutation.mutate()}
              disabled={initModulesMutation.isPending}
              data-testid="button-init-modules"
            >
              {initModulesMutation.isPending ? "초기화 중..." : "모듈 초기화"}
            </Button>
          )}
          <Button variant="outline" size="icon" onClick={() => refetch()} data-testid="button-refresh-modules">
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {!hasModules ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <AlertCircle className="h-12 w-12 text-muted-foreground mb-4" />
            <p className="text-muted-foreground">등록된 모듈이 없습니다.</p>
            <p className="text-sm text-muted-foreground">위의 "모듈 초기화" 버튼을 클릭하여 기본 모듈을 등록하세요.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {modules.map((mod) => {
            const Icon = moduleIcons[mod.name] || Activity;
            return (
              <ModuleCard
                key={mod.id}
                module={mod}
                Icon={Icon}
                onToggle={() => toggleModuleMutation.mutate(mod.id)}
                isToggling={toggleModuleMutation.isPending}
              />
            );
          })}
        </div>
      )}

      {hasModules && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {modules.map((mod) => (
            <ModuleMetricsCard key={mod.id} moduleId={mod.id} moduleName={mod.displayName} />
          ))}
        </div>
      )}
    </div>
  );
}

function ModuleCard({
  module,
  Icon,
  onToggle,
  isToggling,
}: {
  module: PlatformModule;
  Icon: typeof Activity;
  onToggle: () => void;
  isToggling: boolean;
}) {
  const moduleUrl = moduleUrls[module.name] || "#";
  
  return (
    <Card data-testid={`card-module-${module.name}`}>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2 gap-2">
        <div className="flex items-center gap-2">
          <Icon className="h-5 w-5 text-primary" />
          <CardTitle className="text-base">{module.displayName}</CardTitle>
        </div>
        <Badge variant={module.isEnabled ? "default" : "secondary"}>
          {module.isEnabled ? "활성" : "비활성"}
        </Badge>
      </CardHeader>
      <CardContent>
        <CardDescription className="mb-3">{module.description}</CardDescription>
        
        <div className="flex items-center gap-2 mb-3 p-2 bg-muted/50 rounded-md">
          <span className="text-xs text-muted-foreground">모듈 주소:</span>
          <a 
            href={`${moduleUrl}?embed=true`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs text-primary hover:underline flex items-center gap-1"
            data-testid={`link-module-${module.name}`}
          >
            {moduleUrl}?embed=true
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
        
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">v{module.version}</span>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">{module.isEnabled ? "ON" : "OFF"}</span>
            <Switch
              checked={module.isEnabled}
              onCheckedChange={onToggle}
              disabled={isToggling}
              data-testid={`switch-module-${module.name}`}
            />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function ModuleMetricsCard({ moduleId, moduleName }: { moduleId: string; moduleName: string }) {
  const { data: metrics, isLoading } = useQuery<{
    totalApiCalls: number;
    totalErrors: number;
    avgLatency: number;
  }>({
    queryKey: ["/api/modules", moduleId, "metrics", "summary"],
  });

  if (isLoading) {
    return <Skeleton className="h-32 w-full" />;
  }

  return (
    <Card data-testid={`card-metrics-${moduleId}`}>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium">{moduleName} 메트릭</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-3 gap-4">
          <div className="flex flex-col">
            <span className="text-2xl font-bold">{metrics?.totalApiCalls || 0}</span>
            <span className="text-xs text-muted-foreground">API 호출</span>
          </div>
          <div className="flex flex-col">
            <span className="text-2xl font-bold text-destructive">{metrics?.totalErrors || 0}</span>
            <span className="text-xs text-muted-foreground">오류</span>
          </div>
          <div className="flex flex-col">
            <span className="text-2xl font-bold">{Math.round(metrics?.avgLatency || 0)}ms</span>
            <span className="text-xs text-muted-foreground">평균 지연</span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
