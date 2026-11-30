import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Progress } from "@/components/ui/progress";
import { useToast } from "@/hooks/use-toast";
import { Play, Pause, RefreshCw, StopCircle, Clock, CheckCircle, AlertTriangle, Loader2, Users, ListTodo } from "lucide-react";

interface Job {
  id: string;
  name: string;
  type: "analysis" | "etl" | "sync" | "export" | "import";
  status: "pending" | "running" | "completed" | "failed" | "cancelled";
  progress: number;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  userId?: string;
  error?: string;
}

interface QueueStats {
  totalJobs: number;
  pendingJobs: number;
  runningJobs: number;
  completedJobs: number;
  failedJobs: number;
  activeSessions: number;
  maxConcurrentJobs: number;
}

export default function JobQueueMonitoring() {
  const { toast } = useToast();
  const [autoRefresh, setAutoRefresh] = useState(true);

  const { data: jobs = [], isLoading, refetch } = useQuery<Job[]>({
    queryKey: ["/api/job-queue"],
    refetchInterval: autoRefresh ? 3000 : false,
  });

  const { data: stats } = useQuery<QueueStats>({
    queryKey: ["/api/job-queue/stats"],
    refetchInterval: autoRefresh ? 5000 : false,
  });

  const cancelJob = useMutation({
    mutationFn: async (jobId: string) => {
      return apiRequest(`/api/job-queue/${jobId}/cancel`, { method: "POST" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/job-queue"] });
      toast({ title: "작업이 취소되었습니다" });
    },
  });

  const retryJob = useMutation({
    mutationFn: async (jobId: string) => {
      return apiRequest(`/api/job-queue/${jobId}/retry`, { method: "POST" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/job-queue"] });
      toast({ title: "작업이 다시 시작되었습니다" });
    },
  });

  const defaultStats: QueueStats = stats || {
    totalJobs: jobs.length,
    pendingJobs: jobs.filter(j => j.status === "pending").length,
    runningJobs: jobs.filter(j => j.status === "running").length,
    completedJobs: jobs.filter(j => j.status === "completed").length,
    failedJobs: jobs.filter(j => j.status === "failed").length,
    activeSessions: 1,
    maxConcurrentJobs: 5,
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "pending":
        return <Badge variant="outline"><Clock className="h-3 w-3 mr-1" /> 대기중</Badge>;
      case "running":
        return <Badge variant="default" className="bg-blue-500"><Loader2 className="h-3 w-3 mr-1 animate-spin" /> 실행중</Badge>;
      case "completed":
        return <Badge variant="default" className="bg-green-500"><CheckCircle className="h-3 w-3 mr-1" /> 완료</Badge>;
      case "failed":
        return <Badge variant="destructive"><AlertTriangle className="h-3 w-3 mr-1" /> 실패</Badge>;
      case "cancelled":
        return <Badge variant="secondary"><StopCircle className="h-3 w-3 mr-1" /> 취소됨</Badge>;
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  const getTypeLabel = (type: string) => {
    switch (type) {
      case "analysis": return "분석";
      case "etl": return "ETL";
      case "sync": return "동기화";
      case "export": return "내보내기";
      case "import": return "가져오기";
      default: return type;
    }
  };

  const formatDuration = (startTime: string, endTime?: string) => {
    const start = new Date(startTime).getTime();
    const end = endTime ? new Date(endTime).getTime() : Date.now();
    const duration = end - start;
    
    if (duration < 1000) return `${duration}ms`;
    if (duration < 60000) return `${(duration / 1000).toFixed(1)}초`;
    return `${Math.floor(duration / 60000)}분 ${Math.floor((duration % 60000) / 1000)}초`;
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold">작업 큐 모니터링</h2>
          <p className="text-muted-foreground">실시간 작업 상태 및 진행률 확인</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant={autoRefresh ? "default" : "outline"}
            size="sm"
            onClick={() => setAutoRefresh(!autoRefresh)}
            data-testid="button-toggle-auto-refresh"
          >
            {autoRefresh ? <Pause className="h-4 w-4 mr-1" /> : <Play className="h-4 w-4 mr-1" />}
            {autoRefresh ? "자동 새로고침 중" : "자동 새로고침 꺼짐"}
          </Button>
          <Button variant="outline" size="sm" onClick={() => refetch()} data-testid="button-manual-refresh">
            <RefreshCw className="h-4 w-4 mr-1" /> 새로고침
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-5 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <ListTodo className="h-4 w-4" /> 총 작업
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{defaultStats.totalJobs}</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Clock className="h-4 w-4" /> 대기중
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-yellow-600">{defaultStats.pendingJobs}</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" /> 실행중
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-blue-600">{defaultStats.runningJobs}</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <CheckCircle className="h-4 w-4" /> 완료
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-green-600">{defaultStats.completedJobs}</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Users className="h-4 w-4" /> 활성 세션
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{defaultStats.activeSessions}</div>
            <p className="text-xs text-muted-foreground">최대 동시 작업: {defaultStats.maxConcurrentJobs}</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>작업 목록</CardTitle>
          <CardDescription>현재 대기 중이거나 실행 중인 작업</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="text-center py-8 text-muted-foreground">로딩 중...</div>
          ) : jobs.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <ListTodo className="h-12 w-12 mx-auto mb-4 opacity-30" />
              <p>실행 중인 작업이 없습니다</p>
            </div>
          ) : (
            <ScrollArea className="h-[400px]">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[100px]">상태</TableHead>
                    <TableHead>작업명</TableHead>
                    <TableHead className="w-[80px]">유형</TableHead>
                    <TableHead className="w-[200px]">진행률</TableHead>
                    <TableHead className="w-[100px]">소요시간</TableHead>
                    <TableHead className="w-[150px]">시작시간</TableHead>
                    <TableHead className="w-[100px]">작업</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {jobs.map((job) => (
                    <TableRow key={job.id}>
                      <TableCell>{getStatusBadge(job.status)}</TableCell>
                      <TableCell className="font-medium">
                        {job.name}
                        {job.error && (
                          <p className="text-xs text-red-500 mt-1">{job.error}</p>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">{getTypeLabel(job.type)}</Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Progress value={job.progress} className="h-2 flex-1" />
                          <span className="text-xs text-muted-foreground w-10">{job.progress}%</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-sm">
                        {job.startedAt ? formatDuration(job.startedAt, job.completedAt) : "-"}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {job.startedAt 
                          ? new Date(job.startedAt).toLocaleString("ko-KR")
                          : new Date(job.createdAt).toLocaleString("ko-KR")
                        }
                      </TableCell>
                      <TableCell>
                        <div className="flex gap-1">
                          {(job.status === "pending" || job.status === "running") && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              onClick={() => cancelJob.mutate(job.id)}
                              data-testid={`button-cancel-job-${job.id}`}
                            >
                              <StopCircle className="h-4 w-4 text-red-500" />
                            </Button>
                          )}
                          {job.status === "failed" && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              onClick={() => retryJob.mutate(job.id)}
                              data-testid={`button-retry-job-${job.id}`}
                            >
                              <RefreshCw className="h-4 w-4 text-blue-500" />
                            </Button>
                          )}
                        </div>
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
