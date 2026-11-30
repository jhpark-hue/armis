import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { RefreshCw, CheckCircle2, XCircle, AlertCircle, Zap } from "lucide-react";

interface ServiceStatus {
  name: string;
  url: string;
  available: boolean;
  version?: string;
  error?: string;
  responseTime?: number;
}

interface SystemHealth {
  timestamp: string;
  services: ServiceStatus[];
  overallStatus: 'healthy' | 'degraded' | 'offline';
}

export function ApiMonitoring() {
  const [isRefreshing, setIsRefreshing] = useState(false);

  const { data: health, isLoading, refetch } = useQuery<SystemHealth>({
    queryKey: ['/api/admin/health'],
    refetchInterval: 30000,
  });

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await refetch();
    setTimeout(() => setIsRefreshing(false), 500);
  };

  const getStatusBadge = (available: boolean) => {
    if (available) {
      return (
        <Badge variant="default" className="bg-green-500 hover:bg-green-600">
          <CheckCircle2 className="mr-1 h-3 w-3" />
          정상
        </Badge>
      );
    }
    return (
      <Badge variant="destructive">
        <XCircle className="mr-1 h-3 w-3" />
        연결 실패
      </Badge>
    );
  };

  const getOverallStatusBadge = (status?: string) => {
    switch (status) {
      case 'healthy':
        return (
          <Badge variant="default" className="bg-green-500 hover:bg-green-600 text-base px-3 py-1">
            <CheckCircle2 className="mr-2 h-4 w-4" />
            모든 서비스 정상
          </Badge>
        );
      case 'degraded':
        return (
          <Badge variant="default" className="bg-yellow-500 hover:bg-yellow-600 text-base px-3 py-1">
            <AlertCircle className="mr-2 h-4 w-4" />
            일부 서비스 오류
          </Badge>
        );
      case 'offline':
        return (
          <Badge variant="destructive" className="text-base px-3 py-1">
            <XCircle className="mr-2 h-4 w-4" />
            모든 서비스 오프라인
          </Badge>
        );
      default:
        return null;
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold mb-2" data-testid="text-api-monitoring-title">
            API 서비스 모니터링
          </h2>
          <p className="text-sm text-muted-foreground">
            연계된 API 서비스의 실시간 상태를 확인합니다.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {health && getOverallStatusBadge(health.overallStatus)}
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={isRefreshing || isLoading}
            data-testid="button-refresh-health"
          >
            <RefreshCw className={`mr-2 h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
            새로고침
          </Button>
        </div>
      </div>

      {isLoading && !health && (
        <Card>
          <CardContent className="p-12 text-center">
            <RefreshCw className="h-8 w-8 animate-spin mx-auto mb-4 text-muted-foreground" />
            <p className="text-muted-foreground">서비스 상태 확인 중...</p>
          </CardContent>
        </Card>
      )}

      {health && (
        <div className="grid gap-4 md:grid-cols-2">
          {health.services.map((service, index) => (
            <Card
              key={index}
              className={
                service.available
                  ? 'border-green-200 dark:border-green-900'
                  : 'border-red-200 dark:border-red-900'
              }
              data-testid={`card-service-${index}`}
            >
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-lg" data-testid={`text-service-name-${index}`}>
                    {service.name}
                  </CardTitle>
                  {getStatusBadge(service.available)}
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-2 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">연결 URL:</span>
                    <span className="font-mono text-xs" data-testid={`text-service-url-${index}`}>
                      {service.url}
                    </span>
                  </div>

                  {service.version && (
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">버전:</span>
                      <Badge variant="outline" data-testid={`text-service-version-${index}`}>
                        v{service.version}
                      </Badge>
                    </div>
                  )}

                  {service.responseTime !== undefined && (
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">응답 시간:</span>
                      <div className="flex items-center gap-1">
                        <Zap className="h-3 w-3 text-yellow-500" />
                        <span
                          className={
                            service.responseTime < 1000
                              ? 'text-green-600 dark:text-green-400'
                              : service.responseTime < 3000
                              ? 'text-yellow-600 dark:text-yellow-400'
                              : 'text-red-600 dark:text-red-400'
                          }
                          data-testid={`text-service-response-time-${index}`}
                        >
                          {service.responseTime}ms
                        </span>
                      </div>
                    </div>
                  )}

                  {service.error && (
                    <div className="mt-3 p-3 bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-900 rounded-md">
                      <p className="text-xs text-red-700 dark:text-red-300" data-testid={`text-service-error-${index}`}>
                        <strong>오류:</strong> {service.error}
                      </p>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {health && (
        <Card className="bg-muted/50">
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">마지막 업데이트:</span>
              <span className="font-mono" data-testid="text-last-update">
                {new Date(health.timestamp).toLocaleString('ko-KR')}
              </span>
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="bg-blue-50 dark:bg-blue-950/20 border-blue-200 dark:border-blue-900">
        <CardContent className="p-6">
          <h3 className="font-semibold mb-3 text-blue-900 dark:text-blue-100">
            연계 서비스 안내
          </h3>
          <div className="space-y-2 text-sm text-blue-800 dark:text-blue-200">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="h-4 w-4 mt-0.5 flex-shrink-0" />
              <div>
                <strong>Ollama AI:</strong> 로컬 AI 모델 서버 (폐쇄망 운영 지원)
              </div>
            </div>
            <div className="flex items-start gap-2">
              <CheckCircle2 className="h-4 w-4 mt-0.5 flex-shrink-0" />
              <div>
                <strong>Python Stats API:</strong> 고급 통계 분석 엔진 (FastAPI 기반)
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
