import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Search, Clock, Target, TrendingUp, MessageSquare } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useQuery } from "@tanstack/react-query";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { format } from "date-fns";

interface SearchStats {
  totalSearches: number;
  avgExecutionTime: number;
  avgResultCount: number;
  avgSimilarityScore: number;
  keywordMatchRate: number;
}

interface SearchLog {
  id: string;
  conversationId: string | null;
  query: string;
  searchType: string;
  resultCount: number;
  topK: number;
  executionTimeMs: number;
  keywordMatchCount: number;
  semanticMatchCount: number;
  avgSimilarityScore: string;
  maxSimilarityScore: string;
  minSimilarityScore: string;
  resultsMetadata: any;
  createdAt: string;
}

interface FeedbackStats {
  totalFeedback: number;
  avgRelevanceScore: number;
  avgAccuracyScore: number;
  feedbackDistribution: Record<string, number>;
}

export function SearchMonitoring() {
  const { data: stats, isLoading: statsLoading } = useQuery<SearchStats>({
    queryKey: ["/api/admin/search-stats"],
    refetchInterval: 10000,
  });

  const { data: logs, isLoading: logsLoading } = useQuery<SearchLog[]>({
    queryKey: ["/api/admin/search-logs?limit=20"],
    refetchInterval: 10000,
  });

  const { data: feedbackStats } = useQuery<FeedbackStats>({
    queryKey: ["/api/admin/feedback-stats"],
    refetchInterval: 10000,
  });

  const searchMetrics = stats ? [
    {
      title: "총 검색 수",
      value: (stats.totalSearches || 0).toLocaleString(),
      icon: Search,
      description: "누적 검색 쿼리 수"
    },
    {
      title: "평균 응답 속도",
      value: `${Math.round(stats.avgExecutionTime || 0)}ms`,
      icon: Clock,
      description: "검색 실행 시간"
    },
    {
      title: "평균 유사도",
      value: isNaN(stats.avgSimilarityScore) ? 'N/A' : `${(stats.avgSimilarityScore * 100).toFixed(1)}%`,
      icon: Target,
      description: "검색 결과 정확도"
    },
    {
      title: "키워드 매칭률",
      value: isNaN(stats.keywordMatchRate) ? 'N/A' : `${stats.keywordMatchRate.toFixed(1)}%`,
      icon: TrendingUp,
      description: "키워드 기반 매칭"
    },
  ] : null;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold mb-2" data-testid="text-search-monitoring-title">
          검색 성능 모니터링
        </h2>
        <p className="text-sm text-muted-foreground">
          pgvector 기반 RAG 검색 성능 및 정확도 추적
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {statsLoading ? (
          <div className="col-span-4 text-center text-muted-foreground py-8" data-testid="loading-stats">
            검색 통계를 불러오는 중...
          </div>
        ) : searchMetrics ? (
          searchMetrics.map((metric, index) => (
            <Card key={index} data-testid={`card-search-metric-${index}`}>
              <CardHeader className="flex flex-row items-center justify-between gap-4 space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">{metric.title}</CardTitle>
                <metric.icon className="h-4 w-4 text-muted-foreground" data-testid={`icon-search-metric-${index}`} />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold" data-testid={`text-search-metric-value-${index}`}>
                  {metric.value}
                </div>
                <p className="text-xs text-muted-foreground mt-1">{metric.description}</p>
              </CardContent>
            </Card>
          ))
        ) : (
          <div className="col-span-4 text-center text-muted-foreground py-8" data-testid="empty-stats">
            검색 데이터가 없습니다
          </div>
        )}
      </div>

      {feedbackStats && feedbackStats.totalFeedback > 0 && (
        <Card data-testid="card-feedback-stats">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <MessageSquare className="h-5 w-5" />
              사용자 피드백 통계
            </CardTitle>
            <CardDescription>검색 결과에 대한 사용자 평가</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-4 md:grid-cols-3">
              <div>
                <div className="text-sm text-muted-foreground">총 피드백 수</div>
                <div className="text-2xl font-bold" data-testid="text-feedback-total">{feedbackStats.totalFeedback || 0}</div>
              </div>
              <div>
                <div className="text-sm text-muted-foreground">평균 관련성</div>
                <div className="text-2xl font-bold" data-testid="text-feedback-relevance">
                  {isNaN(feedbackStats.avgRelevanceScore) ? 'N/A' : feedbackStats.avgRelevanceScore.toFixed(1)}
                </div>
              </div>
              <div>
                <div className="text-sm text-muted-foreground">평균 정확도</div>
                <div className="text-2xl font-bold" data-testid="text-feedback-accuracy">
                  {isNaN(feedbackStats.avgAccuracyScore) ? 'N/A' : feedbackStats.avgAccuracyScore.toFixed(1)}
                </div>
              </div>
            </div>
            {feedbackStats.feedbackDistribution && Object.keys(feedbackStats.feedbackDistribution).length > 0 && (
              <div className="mt-4 flex gap-2 flex-wrap">
                {Object.entries(feedbackStats.feedbackDistribution).map(([type, count]) => (
                  <Badge key={type} variant="outline" data-testid={`badge-feedback-${type}`}>
                    {type}: {count}
                  </Badge>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card data-testid="card-recent-searches">
        <CardHeader>
          <CardTitle>최근 검색 로그</CardTitle>
          <CardDescription>최근 20개의 검색 쿼리 및 성능 데이터</CardDescription>
        </CardHeader>
        <CardContent>
          {logsLoading ? (
            <div className="text-center text-muted-foreground py-8">
              검색 로그를 불러오는 중...
            </div>
          ) : logs && logs.length > 0 ? (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[200px]">시간</TableHead>
                    <TableHead>검색 유형</TableHead>
                    <TableHead>쿼리</TableHead>
                    <TableHead className="text-right">결과 수</TableHead>
                    <TableHead className="text-right">실행 시간</TableHead>
                    <TableHead className="text-right">평균 유사도</TableHead>
                    <TableHead className="text-center">키워드/시맨틱</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {logs.map((log) => (
                    <TableRow key={log.id} data-testid={`row-search-log-${log.id}`}>
                      <TableCell className="font-mono text-xs">
                        {format(new Date(log.createdAt), "yyyy-MM-dd HH:mm:ss")}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">
                          {log.searchType === 'conversation' ? '대화' : '지식베이스'}
                        </Badge>
                      </TableCell>
                      <TableCell className="max-w-[300px] truncate" title={log.query}>
                        {log.query}
                      </TableCell>
                      <TableCell className="text-right" data-testid={`text-result-count-${log.id}`}>{log.resultCount || 0}</TableCell>
                      <TableCell className="text-right" data-testid={`text-execution-time-${log.id}`}>
                        {log.executionTimeMs || 0}ms
                      </TableCell>
                      <TableCell className="text-right" data-testid={`text-similarity-${log.id}`}>
                        {(() => {
                          const score = parseFloat(log.avgSimilarityScore || '0');
                          return isNaN(score) ? 'N/A' : `${(score * 100).toFixed(1)}%`;
                        })()}
                      </TableCell>
                      <TableCell className="text-center">
                        <div className="flex gap-1 justify-center">
                          {log.keywordMatchCount > 0 && (
                            <Badge variant="secondary" className="text-xs" data-testid={`badge-keyword-${log.id}`}>
                              K:{log.keywordMatchCount}
                            </Badge>
                          )}
                          {log.semanticMatchCount > 0 && (
                            <Badge variant="secondary" className="text-xs" data-testid={`badge-semantic-${log.id}`}>
                              S:{log.semanticMatchCount}
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <div className="text-center text-muted-foreground py-8">
              검색 로그가 없습니다
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
