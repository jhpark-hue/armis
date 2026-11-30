import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Progress } from "@/components/ui/progress";
import { useToast } from "@/hooks/use-toast";
import { Activity, Clock, Database, Zap, RefreshCw, Trash2, AlertTriangle, CheckCircle } from "lucide-react";

interface QueryLog {
  id: string;
  query: string;
  executionTime: number;
  status: "success" | "error" | "slow";
  timestamp: string;
  rowsAffected?: number;
  datasetName?: string;
}

interface QueryStats {
  totalQueries: number;
  avgExecutionTime: number;
  slowQueries: number;
  errorRate: number;
  queriesPerMinute: number;
}

export default function QueryPerformance() {
  const { toast } = useToast();
  const [selectedTimeRange, setSelectedTimeRange] = useState<"1h" | "24h" | "7d">("1h");

  const { data: queryLogs = [], isLoading: logsLoading, refetch: refetchLogs } = useQuery<QueryLog[]>({
    queryKey: ["/api/query-logs", selectedTimeRange],
    refetchInterval: 10000,
  });

  const { data: stats } = useQuery<QueryStats>({
    queryKey: ["/api/query-stats", selectedTimeRange],
    refetchInterval: 10000,
  });

  const clearLogs = useMutation({
    mutationFn: async () => {
      return apiRequest("/api/query-logs", { method: "DELETE" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/query-logs"] });
      toast({ title: "쿼리 로그가 삭제되었습니다" });
    },
  });

  const defaultStats: QueryStats = stats || {
    totalQueries: queryLogs.length,
    avgExecutionTime: queryLogs.length > 0 
      ? queryLogs.reduce((sum, q) => sum + q.executionTime, 0) / queryLogs.length 
      : 0,
    slowQueries: queryLogs.filter(q => q.status === "slow").length,
    errorRate: queryLogs.length > 0 
      ? (queryLogs.filter(q => q.status === "error").length / queryLogs.length) * 100 
      : 0,
    queriesPerMinute: 0,
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "success":
        return <Badge variant="default" className="bg-green-500"><CheckCircle className="h-3 w-3 mr-1" /> 성공</Badge>;
      case "error":
        return <Badge variant="destructive"><AlertTriangle className="h-3 w-3 mr-1" /> 오류</Badge>;
      case "slow":
        return <Badge variant="secondary" className="bg-yellow-500 text-white"><Clock className="h-3 w-3 mr-1" /> 느림</Badge>;
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  const formatTime = (ms: number) => {
    if (ms < 1000) return `${ms.toFixed(0)}ms`;
    return `${(ms / 1000).toFixed(2)}s`;
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold">쿼리 성능 분석</h2>
          <p className="text-muted-foreground">SQL 쿼리 실행 시간 및 성능 모니터링</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-md border">
            {(["1h", "24h", "7d"] as const).map((range) => (
              <Button
                key={range}
                variant={selectedTimeRange === range ? "default" : "ghost"}
                size="sm"
                onClick={() => setSelectedTimeRange(range)}
                className="rounded-none first:rounded-l-md last:rounded-r-md"
                data-testid={`button-time-${range}`}
              >
                {range === "1h" ? "1시간" : range === "24h" ? "24시간" : "7일"}
              </Button>
            ))}
          </div>
          <Button variant="outline" size="sm" onClick={() => refetchLogs()} data-testid="button-refresh-logs">
            <RefreshCw className="h-4 w-4 mr-1" /> 새로고침
          </Button>
          <Button variant="destructive" size="sm" onClick={() => clearLogs.mutate()} data-testid="button-clear-logs">
            <Trash2 className="h-4 w-4 mr-1" /> 로그 삭제
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Database className="h-4 w-4" /> 총 쿼리 수
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{defaultStats.totalQueries.toLocaleString()}</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Zap className="h-4 w-4" /> 평균 실행 시간
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{formatTime(defaultStats.avgExecutionTime)}</div>
            <Progress 
              value={Math.min(defaultStats.avgExecutionTime / 10, 100)} 
              className="mt-2 h-2" 
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Clock className="h-4 w-4" /> 느린 쿼리
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-yellow-600">{defaultStats.slowQueries}</div>
            <p className="text-xs text-muted-foreground">1초 이상 소요</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Activity className="h-4 w-4" /> 오류율
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className={`text-3xl font-bold ${defaultStats.errorRate > 5 ? "text-red-600" : "text-green-600"}`}>
              {defaultStats.errorRate.toFixed(1)}%
            </div>
            <Progress 
              value={defaultStats.errorRate} 
              className={`mt-2 h-2 ${defaultStats.errorRate > 5 ? "[&>div]:bg-red-500" : "[&>div]:bg-green-500"}`}
            />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>쿼리 실행 로그</CardTitle>
          <CardDescription>최근 실행된 SQL 쿼리 목록</CardDescription>
        </CardHeader>
        <CardContent>
          {logsLoading ? (
            <div className="text-center py-8 text-muted-foreground">로딩 중...</div>
          ) : queryLogs.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <Database className="h-12 w-12 mx-auto mb-4 opacity-30" />
              <p>쿼리 로그가 없습니다</p>
              <p className="text-sm">채팅에서 데이터 분석을 실행하면 로그가 기록됩니다</p>
            </div>
          ) : (
            <ScrollArea className="h-[400px]">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[100px]">상태</TableHead>
                    <TableHead className="w-[120px]">실행 시간</TableHead>
                    <TableHead>쿼리</TableHead>
                    <TableHead className="w-[120px]">데이터셋</TableHead>
                    <TableHead className="w-[150px]">시간</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {queryLogs.map((log) => (
                    <TableRow key={log.id}>
                      <TableCell>{getStatusBadge(log.status)}</TableCell>
                      <TableCell className="font-mono text-sm">
                        {formatTime(log.executionTime)}
                      </TableCell>
                      <TableCell className="max-w-[300px]">
                        <code className="text-xs bg-muted px-2 py-1 rounded block truncate">
                          {log.query}
                        </code>
                      </TableCell>
                      <TableCell className="text-sm">{log.datasetName || "-"}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {new Date(log.timestamp).toLocaleString("ko-KR")}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </ScrollArea>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
