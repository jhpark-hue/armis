import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Plus, Trash2, X, Server, CheckCircle2, XCircle, RefreshCw, ExternalLink, Info, Wifi, WifiOff, Power } from "lucide-react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { SasIntegration } from "@shared/schema";
import { useToast } from "@/hooks/use-toast";

const DEFAULT_SAS_CONFIG = {
  serverUrl: "",
  serverIp: "58.230.205.94",
  webAppUrl: "",
};

interface SasAutoStatus {
  available: boolean;
  serverUrl: string;
  lastChecked: string;
  errorMessage?: string;
  autoDetected: boolean;
  enabled: boolean;
}

export function SasIntegrationTab() {
  const { toast } = useToast();
  const [showForm, setShowForm] = useState(false);
  const [testingConnection, setTestingConnection] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<"idle" | "success" | "error">("idle");
  const [newIntegration, setNewIntegration] = useState({
    name: "SAS 분석 서버",
    serverUrl: DEFAULT_SAS_CONFIG.serverUrl,
    authType: "Basic Auth",
    token: "",
    description: `SAS 서버 (IP: ${DEFAULT_SAS_CONFIG.serverIp})`,
  });

  // SAS 자동 감지 상태 조회
  const { data: autoStatus, isLoading: isLoadingStatus, refetch: refetchStatus } = useQuery<SasAutoStatus>({
    queryKey: ["/api/sas/status"],
    refetchInterval: 5 * 60 * 1000, // 5분마다 자동 새로고침
  });

  // SAS 상태 새로고침 mutation
  const refreshStatusMutation = useMutation({
    mutationFn: async () => {
      return apiRequest("/api/sas/status/refresh", { method: "POST" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sas/status"] });
      toast({
        title: "상태 새로고침 완료",
        description: "SAS 서버 연결 상태를 다시 확인했습니다.",
      });
    },
  });
  
  // SAS 연계 전역 활성화/비활성화 토글
  const toggleSasEnabledMutation = useMutation({
    mutationFn: async (enabled: boolean): Promise<{ enabled: boolean; message: string }> => {
      const response = await apiRequest("/api/sas/toggle", { 
        method: "POST",
        body: JSON.stringify({ enabled }),
      });
      return response.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/sas/status"] });
      toast({
        title: data.enabled ? "SAS 연계 활성화" : "SAS 연계 비활성화",
        description: data.message,
      });
    },
    onError: () => {
      toast({
        title: "오류",
        description: "SAS 연계 상태 변경 중 오류가 발생했습니다.",
        variant: "destructive",
      });
    },
  });

  const { data: integrations = [], isLoading } = useQuery<SasIntegration[]>({
    queryKey: ["/api/sas/integrations"],
  });

  const createMutation = useMutation({
    mutationFn: async (data: typeof newIntegration) => {
      return apiRequest("/api/sas/integrations", {
        method: "POST",
        body: JSON.stringify(data),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sas/integrations"] });
      setShowForm(false);
      setNewIntegration({
        name: "",
        serverUrl: "",
        authType: "Bearer Token",
        token: "",
        description: "",
      });
      toast({
        title: "SAS 연계 추가 완료",
        description: "SAS 연계가 성공적으로 추가되었습니다.",
      });
    },
    onError: () => {
      toast({
        title: "오류",
        description: "SAS 연계 추가 중 오류가 발생했습니다.",
        variant: "destructive",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      return apiRequest(`/api/sas/integrations/${id}`, {
        method: "DELETE",
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sas/integrations"] });
      toast({
        title: "SAS 연계 삭제 완료",
        description: "SAS 연계가 성공적으로 삭제되었습니다.",
      });
    },
  });

  const toggleMutation = useMutation({
    mutationFn: async (id: string) => {
      return apiRequest(`/api/sas/integrations/${id}/toggle`, {
        method: "POST",
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sas/integrations"] });
    },
  });

  const handleTestConnection = async () => {
    setTestingConnection(true);
    setConnectionStatus("idle");
    
    try {
      const response = await fetch("/api/sas/test-connection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          serverUrl: newIntegration.serverUrl,
          username: "",
          password: "",
        }),
      });
      const data = await response.json();
      
      if (data.connected) {
        setConnectionStatus("success");
        toast({
          title: "연결 성공",
          description: "SAS 서버에 성공적으로 연결되었습니다.",
        });
      } else {
        setConnectionStatus("error");
        toast({
          title: "연결 실패",
          description: "SAS 서버에 연결할 수 없습니다. 서버 주소를 확인해주세요.",
          variant: "destructive",
        });
      }
    } catch {
      setConnectionStatus("error");
      toast({
        title: "연결 오류",
        description: "SAS 서버 연결 테스트 중 오류가 발생했습니다.",
        variant: "destructive",
      });
    } finally {
      setTestingConnection(false);
    }
  };

  const handleSubmit = () => {
    if (!newIntegration.name || !newIntegration.serverUrl) {
      toast({
        title: "입력 오류",
        description: "연계 이름과 서버 URL은 필수 입력 항목입니다.",
        variant: "destructive",
      });
      return;
    }
    createMutation.mutate(newIntegration);
  };

  if (isLoading) {
    return <div className="text-center py-8">로딩 중...</div>;
  }

  // Determine if SAS integration is enabled
  const sasEnabled = autoStatus?.enabled ?? true;
  
  return (
    <div className="space-y-6">
      {/* SAS 연계 전역 활성화/비활성화 토글 카드 */}
      <Card className={sasEnabled 
        ? "border-green-200 dark:border-green-900 bg-green-50 dark:bg-green-950/20"
        : "border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-950/20"
      }>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Power className={`h-5 w-5 ${sasEnabled ? 'text-green-600 dark:text-green-400' : 'text-gray-500'}`} />
              <CardTitle className="text-lg">SAS 연계 설정</CardTitle>
            </div>
            <div className="flex items-center gap-2">
              <Label htmlFor="sas-global-toggle" className="text-sm text-muted-foreground">
                {sasEnabled ? "활성" : "비활성"}
              </Label>
              <Switch
                id="sas-global-toggle"
                checked={sasEnabled}
                onCheckedChange={(checked) => toggleSasEnabledMutation.mutate(checked)}
                disabled={toggleSasEnabledMutation.isPending}
                data-testid="switch-sas-global-toggle"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            {sasEnabled 
              ? "SAS 연계가 활성화되어 있습니다. 서버 연결 상태를 자동으로 확인합니다."
              : "SAS 연계가 비활성화되어 있습니다. 폐쇄망 환경에서는 비활성화를 권장합니다."
            }
          </p>
        </CardContent>
      </Card>
      
      {/* SAS 자동 감지 상태 카드 - 활성화된 경우에만 표시 */}
      {sasEnabled && (
        <Card className={autoStatus?.available 
          ? "border-green-200 dark:border-green-900 bg-green-50 dark:bg-green-950/20"
          : "border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/20"
        }>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {autoStatus?.available ? (
                  <Wifi className="h-5 w-5 text-green-600 dark:text-green-400" />
                ) : (
                  <WifiOff className="h-5 w-5 text-amber-600 dark:text-amber-400" />
                )}
                <CardTitle className="text-lg">SAS 연결 상태 (자동 감지)</CardTitle>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => refreshStatusMutation.mutate()}
                disabled={refreshStatusMutation.isPending}
                data-testid="button-refresh-sas-status"
              >
                <RefreshCw className={`h-4 w-4 mr-1 ${refreshStatusMutation.isPending ? 'animate-spin' : ''}`} />
                새로고침
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-4">
              <Badge variant={autoStatus?.available ? "default" : "secondary"} className="text-sm">
                {isLoadingStatus ? "확인 중..." : autoStatus?.available ? "연결됨" : "연결 안됨"}
              </Badge>
              <span className="text-sm text-muted-foreground">
                서버: {autoStatus?.serverUrl || DEFAULT_SAS_CONFIG.serverUrl}
              </span>
              {autoStatus?.lastChecked && (
                <span className="text-xs text-muted-foreground">
                  마지막 확인: {new Date(autoStatus.lastChecked).toLocaleTimeString('ko-KR')}
                </span>
              )}
            </div>
            {!autoStatus?.available && autoStatus?.errorMessage && (
              <p className="text-sm text-amber-700 dark:text-amber-300 mt-2">
                {autoStatus.errorMessage === '연결 타임아웃 (5초)' 
                  ? '폐쇄망 환경으로 감지됨 - SAS 연계가 비활성화됩니다.'
                  : `연결 오류: ${autoStatus.errorMessage}`
                }
              </p>
            )}
            {autoStatus?.available && (
              <p className="text-sm text-green-700 dark:text-green-300 mt-2">
                인터넷 연결됨 - SAS 연계가 활성화됩니다.
              </p>
            )}
          </CardContent>
        </Card>
      )}

      <Card className="border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/20">
        <CardHeader>
          <div className="flex items-center gap-2">
            <Info className="h-5 w-5 text-blue-600 dark:text-blue-400" />
            <CardTitle className="text-lg text-blue-900 dark:text-blue-100">SAS 서버 기본 정보</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="space-y-2">
          <div className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <span className="text-muted-foreground">서버 IP:</span>
              <span className="ml-2 font-mono">{DEFAULT_SAS_CONFIG.serverIp}</span>
            </div>
            <div>
              <span className="text-muted-foreground">웹 URL:</span>
              <a 
                href={DEFAULT_SAS_CONFIG.webAppUrl} 
                target="_blank" 
                rel="noopener noreferrer"
                className="ml-2 text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
              >
                {DEFAULT_SAS_CONFIG.webAppUrl}
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>
          <p className="text-xs text-muted-foreground mt-2">
            SAS 모델: 로지스틱 회귀 (sas_001), 선형 회귀 (sas_002), 상관 분석 (sas_003)
          </p>
        </CardContent>
      </Card>

      {!showForm && (
        <>
          <div className="space-y-4">
            {integrations.map((integration, index) => (
              <Card key={integration.id} data-testid={`card-sas-${index}`}>
                <CardContent className="p-6">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1 space-y-2">
                      <div className="flex items-center gap-2">
                        <h3 className="text-lg font-semibold" data-testid={`text-sas-name-${index}`}>
                          {integration.name}
                        </h3>
                        <Badge variant={integration.isActive ? "default" : "secondary"}>
                          {integration.isActive ? "활성" : "비활성"}
                        </Badge>
                      </div>
                      
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 text-sm">
                          <span className="text-muted-foreground">서버 URL:</span>
                          <span className="font-mono text-xs">{integration.serverUrl}</span>
                        </div>
                        <div className="flex items-center gap-2 text-sm">
                          <span className="text-muted-foreground">인증 방식:</span>
                          <span>{integration.authType}</span>
                        </div>
                        {integration.description && (
                          <div className="flex items-center gap-2 text-sm">
                            <span className="text-muted-foreground">설명:</span>
                            <span>{integration.description}</span>
                          </div>
                        )}
                        <div className="flex items-center gap-2 text-sm pt-2">
                          <span className="text-muted-foreground">상태:</span>
                          <Switch
                            checked={integration.isActive}
                            onCheckedChange={() => toggleMutation.mutate(integration.id)}
                            data-testid={`switch-sas-${index}`}
                          />
                        </div>
                      </div>
                    </div>

                    <Button
                      variant="destructive"
                      size="icon"
                      onClick={() => deleteMutation.mutate(integration.id)}
                      data-testid={`button-delete-sas-${index}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          <Button
            variant="outline"
            className="w-full"
            onClick={() => setShowForm(true)}
            data-testid="button-add-sas"
          >
            <Plus className="mr-2 h-4 w-4" />
            SAS 연계 추가
          </Button>
        </>
      )}

      {showForm && (
        <Card>
          <CardContent className="p-6">
            <div className="flex items-center justify-between gap-4 mb-6 border-b pb-4">
              <h2 className="text-xl font-semibold">새 SAS 연계 추가</h2>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setShowForm(false);
                  setNewIntegration({
                    name: "",
                    serverUrl: "",
                    authType: "Bearer Token",
                    token: "",
                    description: "",
                  });
                }}
                data-testid="button-cancel-sas"
              >
                <X className="mr-2 h-4 w-4" />
                추가 취소
              </Button>
            </div>

            <div className="space-y-6">
              <div className="space-y-2">
                <Label htmlFor="sas-name">연계 이름</Label>
                <Input
                  id="sas-name"
                  value={newIntegration.name}
                  onChange={(e) => setNewIntegration({ ...newIntegration, name: e.target.value })}
                  placeholder="예: SAS Viya 프로덕션 서버"
                  autoComplete="off"
                  data-testid="input-sas-name"
                />
              </div>

              <Card className="bg-purple-50 dark:bg-purple-950/20 border-purple-200 dark:border-purple-900">
                <CardContent className="p-6 space-y-6">
                  <div className="flex items-center gap-2">
                    <Server className="h-5 w-5 text-purple-600 dark:text-purple-400" />
                    <h3 className="text-lg font-semibold text-purple-900 dark:text-purple-100">SAS Viya 연계 설정</h3>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="sas-url">SAS 서버 URL</Label>
                    <Input
                      id="sas-url"
                      value={newIntegration.serverUrl}
                      onChange={(e) => setNewIntegration({ ...newIntegration, serverUrl: e.target.value })}
                      placeholder="예: https://your-viya-server.com"
                      autoComplete="off"
                      data-testid="input-sas-url"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="sas-auth">인증 방식</Label>
                    <Select
                      value={newIntegration.authType}
                      onValueChange={(value) => setNewIntegration({ ...newIntegration, authType: value })}
                    >
                      <SelectTrigger id="sas-auth" data-testid="select-sas-auth">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Bearer Token">Bearer Token</SelectItem>
                        <SelectItem value="OAuth 2.0">OAuth 2.0</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="sas-token">인증 토큰 (선택사항)</Label>
                    <Input
                      id="sas-token"
                      type="password"
                      value={newIntegration.token}
                      onChange={(e) => setNewIntegration({ ...newIntegration, token: e.target.value })}
                      placeholder="기본 인증 사용 시 비워두세요"
                      autoComplete="off"
                      data-testid="input-sas-token"
                    />
                    <p className="text-xs text-muted-foreground">
                      기본 인증 정보: sasdemo / sask@123
                    </p>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="sas-description">설명 (선택사항)</Label>
                    <Textarea
                      id="sas-description"
                      value={newIntegration.description}
                      onChange={(e) => setNewIntegration({ ...newIntegration, description: e.target.value })}
                      placeholder="이 SAS 연계에 대한 설명을 입력하세요"
                      data-testid="input-sas-description"
                    />
                  </div>

                  <div className="flex items-center gap-4 pt-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleTestConnection}
                      disabled={testingConnection || !newIntegration.serverUrl}
                      data-testid="button-test-sas-connection"
                    >
                      {testingConnection ? (
                        <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
                      ) : connectionStatus === "success" ? (
                        <CheckCircle2 className="mr-2 h-4 w-4 text-green-600" />
                      ) : connectionStatus === "error" ? (
                        <XCircle className="mr-2 h-4 w-4 text-red-600" />
                      ) : (
                        <Server className="mr-2 h-4 w-4" />
                      )}
                      {testingConnection ? "테스트 중..." : "연결 테스트"}
                    </Button>
                    {connectionStatus === "success" && (
                      <Badge variant="default" className="bg-green-500">연결 성공</Badge>
                    )}
                    {connectionStatus === "error" && (
                      <Badge variant="destructive">연결 실패</Badge>
                    )}
                  </div>
                </CardContent>
              </Card>

              <Button
                className="w-full bg-purple-500 hover:bg-purple-600"
                size="lg"
                onClick={handleSubmit}
                disabled={createMutation.isPending}
                data-testid="button-submit-sas"
              >
                <Plus className="mr-2 h-4 w-4" />
                {createMutation.isPending ? "추가 중..." : "SAS 연계 추가"}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
