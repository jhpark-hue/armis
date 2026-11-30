import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Activity, Cpu, HardDrive, MemoryStick, Server } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useQuery } from "@tanstack/react-query";

interface SystemMetrics {
  cpu: { usage: number; status: string };
  memory: { usage: number; usedGB: string; totalGB: string; status: string };
  disk: { usage: number; usedGB: string; totalGB: string; status: string };
  server: { status: string; uptimeHours: number; statusType: string };
}

interface ActivityLog {
  time: string;
  message: string;
  type: string;
}

export function ServerMonitoring() {
  const { data: metrics, isLoading: metricsLoading, isError: metricsError } = useQuery<SystemMetrics>({
    queryKey: ["/api/system/metrics"],
    refetchInterval: 5000, // 5초마다 갱신
  });

  const { data: logsData, isError: logsError } = useQuery<{ logs: ActivityLog[] }>({
    queryKey: ["/api/system/logs"],
    refetchInterval: 10000, // 10초마다 갱신
  });

  const serverMetrics = metrics ? [
    {
      title: "CPU 사용률",
      value: `${metrics.cpu.usage}%`,
      icon: Cpu,
      status: metrics.cpu.status as "normal" | "warning" | "error",
      description: "평균 사용률"
    },
    {
      title: "메모리 사용률",
      value: `${metrics.memory.usage}%`,
      icon: MemoryStick,
      status: metrics.memory.status as "normal" | "warning" | "error",
      description: `${metrics.memory.usedGB}GB / ${metrics.memory.totalGB}GB`
    },
    {
      title: "디스크 사용률",
      value: `${metrics.disk.usage}%`,
      icon: HardDrive,
      status: metrics.disk.status as "normal" | "warning" | "error",
      description: `${metrics.disk.usedGB}GB / ${metrics.disk.totalGB}GB`
    },
    {
      title: "서버 상태",
      value: metrics.server.status,
      icon: Server,
      status: metrics.server.statusType as "normal" | "warning" | "error",
      description: `가동 시간: ${metrics.server.uptimeHours}시간`
    },
  ] : [];

  const getStatusColor = (status: "normal" | "warning" | "error") => {
    switch (status) {
      case "normal":
        return "bg-status-online";
      case "warning":
        return "bg-status-busy";
      case "error":
        return "bg-status-offline";
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold mb-2" data-testid="text-monitoring-title">서버 모니터링</h2>
        <p className="text-sm text-muted-foreground">실시간 서버 리소스 및 상태 모니터링</p>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {metricsLoading ? (
          <div className="col-span-4 text-center text-muted-foreground py-8">
            시스템 메트릭을 불러오는 중...
          </div>
        ) : metricsError ? (
          <div className="col-span-4 text-center text-destructive py-8">
            시스템 메트릭을 불러오는데 실패했습니다. 잠시 후 다시 시도됩니다.
          </div>
        ) : (
          serverMetrics.map((metric, index) => (
            <Card key={index} data-testid={`card-metric-${index}`}>
              <CardHeader className="flex flex-row items-center justify-between gap-4 space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">{metric.title}</CardTitle>
                <metric.icon className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="flex items-baseline gap-2">
                  <div className="text-2xl font-bold" data-testid={`text-metric-value-${index}`}>
                    {metric.value}
                  </div>
                  <div className={`h-2 w-2 rounded-full ${getStatusColor(metric.status)}`} />
                </div>
                <p className="text-xs text-muted-foreground mt-1">{metric.description}</p>
              </CardContent>
            </Card>
          ))
        )}
      </div>

      <Card data-testid="card-activity-log">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Activity className="h-5 w-5" />
            활동 로그
          </CardTitle>
          <CardDescription>최근 서버 활동 내역</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {logsError ? (
              <div className="text-center text-destructive py-4">
                활동 로그를 불러오는데 실패했습니다
              </div>
            ) : logsData?.logs && logsData.logs.length > 0 ? (
              logsData.logs.map((log, index) => (
                <div key={index} className="flex items-start gap-3 text-sm" data-testid={`log-item-${index}`}>
                  <span className="text-muted-foreground w-16 shrink-0">{log.time}</span>
                  <span className="flex-1">{log.message}</span>
                  <Badge variant={log.type === "warning" ? "destructive" : "secondary"} className="shrink-0">
                    {log.type === "success" ? "성공" : log.type === "warning" ? "경고" : "정보"}
                  </Badge>
                </div>
              ))
            ) : (
              <div className="text-center text-muted-foreground py-4">
                활동 로그가 없습니다
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
