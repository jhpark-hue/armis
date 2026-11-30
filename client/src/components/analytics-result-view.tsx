import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TrendingUp, TrendingDown, GitBranch, Activity, Sparkles, Loader2, RefreshCw } from "lucide-react";
import { 
  AnalyticsResult, 
  DifferencingResult, 
  ClusteringResult, 
  TimeseriesResult,
  GapFillingResult,
  formatNumber,
  formatPercent 
} from "@/lib/analytics-transform";
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  Cell,
  ReferenceLine,
} from "recharts";

const CLUSTER_COLORS = [
  "#3b82f6", "#ef4444", "#22c55e", "#f59e0b", "#8b5cf6", 
  "#ec4899", "#06b6d4", "#84cc16", "#f97316", "#6366f1"
];

interface AnalyticsResultViewProps {
  result: AnalyticsResult;
  onRequestDetailedAnalysis?: (result: AnalyticsResult) => void;
  isRequestingAnalysis?: boolean;
}

function DifferencingView({ result }: { result: DifferencingResult }) {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <TrendingUp className="h-5 w-5 text-primary" />
        <h3 className="font-semibold">차분법 분석 (Order {result.order})</h3>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {Object.entries(result.columns).map(([col, stats]) => (
          <Card key={col}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">{col}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">평균 변화:</span>
                <span className="font-medium">{formatNumber(stats.mean_diff)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">표준편차:</span>
                <span className="font-medium">{formatNumber(stats.std_diff)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">최소 변화:</span>
                <span className="font-medium">{formatNumber(stats.min_diff)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">최대 변화:</span>
                <span className="font-medium">{formatNumber(stats.max_diff)}</span>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {result.data && result.data.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">샘플 데이터 (상위 {Math.min(10, result.data.length)}개)</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    {Object.keys(result.data[0]).slice(0, 6).map(key => (
                      <TableHead key={key}>{key}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.data.slice(0, 10).map((row, idx) => (
                    <TableRow key={idx}>
                      {Object.keys(result.data[0]).slice(0, 6).map(key => (
                        <TableCell key={key} className="font-mono text-xs">
                          {typeof row[key] === 'number' ? formatNumber(row[key]) : row[key]}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function ClusteringView({ result }: { result: ClusteringResult }) {
  const clusterSizeData = result.cluster_statistics.map((cluster, idx) => ({
    name: `군집 ${cluster.cluster_id}`,
    count: cluster.count,
    clusterId: cluster.cluster_id,
    colorIndex: idx,
  }));

  const clusterIds = result.cluster_statistics.map(c => c.cluster_id);
  
  const featureCompareData = result.features.slice(0, 4).map((feature) => {
    const data: Record<string, any> = { feature };
    result.cluster_statistics.forEach((cluster) => {
      data[`cluster_${cluster.cluster_id}`] = cluster[`${feature}_mean`] || 0;
    });
    return data;
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <GitBranch className="h-5 w-5 text-primary" />
        <h3 className="font-semibold">군집 분석 ({result.method.toUpperCase()})</h3>
        <Badge variant="outline">{result.n_clusters}개 군집</Badge>
      </div>

      {clusterSizeData.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">군집별 데이터 분포</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-[200px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={clusterSizeData} margin={{ top: 5, right: 30, left: 20, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(value: number) => `${value}개`} />
                  <Bar dataKey="count" name="데이터 수">
                    {clusterSizeData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={CLUSTER_COLORS[entry.colorIndex % CLUSTER_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      )}

      {featureCompareData.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">군집별 특성 비교</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-[250px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={featureCompareData} margin={{ top: 5, right: 30, left: 20, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                  <XAxis dataKey="feature" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 11 }} tickFormatter={(val) => formatNumber(val)} />
                  <Tooltip formatter={(value: number) => formatNumber(value)} />
                  <Legend />
                  {result.cluster_statistics.map((cluster, idx) => (
                    <Bar 
                      key={cluster.cluster_id}
                      dataKey={`cluster_${cluster.cluster_id}`}
                      name={`군집 ${cluster.cluster_id}`}
                      fill={CLUSTER_COLORS[idx % CLUSTER_COLORS.length]}
                    />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {result.cluster_statistics.map((cluster, idx) => (
          <Card key={cluster.cluster_id}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <span 
                  className="h-3 w-3 rounded-full" 
                  style={{ backgroundColor: CLUSTER_COLORS[idx % CLUSTER_COLORS.length] }}
                />
                군집 {cluster.cluster_id}
              </CardTitle>
              <CardDescription>{cluster.count}개 데이터 포인트</CardDescription>
            </CardHeader>
            <CardContent className="space-y-1 text-xs">
              {result.features.map(feature => {
                const meanKey = `${feature}_mean`;
                return (
                  <div key={feature} className="flex justify-between">
                    <span className="text-muted-foreground">{feature}:</span>
                    <span className="font-medium font-mono">
                      {formatNumber(cluster[meanKey] || 0)}
                    </span>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        ))}
      </div>

      {result.cluster_centers && result.cluster_centers.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">군집 중심점</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>군집</TableHead>
                  {result.features.map(f => (
                    <TableHead key={f}>{f}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.cluster_centers.map((center, idx) => (
                  <TableRow key={idx}>
                    <TableCell>군집 {idx}</TableCell>
                    {result.features.map(f => (
                      <TableCell key={f} className="font-mono text-xs">
                        {formatNumber(center[f] || 0)}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function parseNumeric(val: any): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number') return isNaN(val) ? null : val;
  if (typeof val === 'string') {
    // 모든 공백 문자, 통화 기호, 천단위 구분자 제거
    const cleaned = val.trim()
      .replace(/[\s\u00A0\u202F₩$€원,]/g, '') // 공백, 좁은 공백, 통화 기호, 콤마 제거
      .trim();
    if (cleaned === '' || cleaned === '-') return null;
    const parsed = parseFloat(cleaned);
    return isNaN(parsed) ? null : parsed;
  }
  return null;
}

function safeFormatNumber(val: any): string {
  const num = parseNumeric(val);
  if (num === null) return '-';
  return formatNumber(num);
}

function TimeseriesView({ result }: { result: TimeseriesResult }) {
  const { statistics } = result;
  const trendDirection = statistics.trend_slope > 0;
  
  const chartData = (result.data || []).map((row, idx) => ({
    index: idx,
    date: row[result.date_column] || `${idx}`,
    value: parseNumeric(row[result.value_column]),
    movingAvg: parseNumeric(row.moving_average),
    trend: parseNumeric(row.trend),
  })).filter(d => d.value !== null);
  
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Activity className="h-5 w-5 text-primary" />
        <h3 className="font-semibold">시계열 분석</h3>
        <Badge variant="outline">이동평균 윈도우: {result.window}</Badge>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">평균값</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-xl font-semibold font-mono">
              {formatNumber(statistics.mean)}
            </p>
          </CardContent>
        </Card>
        
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">표준편차</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-xl font-semibold font-mono">
              {formatNumber(statistics.std)}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">추세 기울기</CardDescription>
          </CardHeader>
          <CardContent className="flex items-center gap-2">
            {trendDirection ? (
              <TrendingUp className="h-5 w-5 text-green-500" />
            ) : (
              <TrendingDown className="h-5 w-5 text-red-500" />
            )}
            <p className="text-xl font-semibold font-mono">
              {formatNumber(statistics.trend_slope)}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">R² (적합도)</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-xl font-semibold font-mono">
              {formatPercent(statistics.trend_r_squared)}
            </p>
          </CardContent>
        </Card>
      </div>

      {chartData.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">시계열 추이 그래프</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-[300px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 5, right: 30, left: 20, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                  <XAxis 
                    dataKey="date" 
                    tick={{ fontSize: 11 }}
                    tickFormatter={(val) => typeof val === 'string' ? val.slice(0, 10) : String(val)}
                  />
                  <YAxis tick={{ fontSize: 11 }} tickFormatter={(val) => formatNumber(val)} />
                  <Tooltip 
                    formatter={(value: number) => formatNumber(value)}
                    labelFormatter={(val) => typeof val === 'string' ? val : String(val)}
                  />
                  <Legend />
                  <Line 
                    type="monotone" 
                    dataKey="value" 
                    name="실제값" 
                    stroke="#3b82f6" 
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line 
                    type="monotone" 
                    dataKey="movingAvg" 
                    name="이동평균" 
                    stroke="#22c55e" 
                    strokeWidth={2}
                    strokeDasharray="5 5"
                    dot={false}
                  />
                  <Line 
                    type="monotone" 
                    dataKey="trend" 
                    name="추세선" 
                    stroke="#f59e0b" 
                    strokeWidth={1}
                    strokeDasharray="3 3"
                    dot={false}
                  />
                  <ReferenceLine y={statistics.mean} stroke="#8b5cf6" strokeDasharray="3 3" label="평균" />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="py-8 text-center text-muted-foreground">
            <Activity className="h-8 w-8 mx-auto mb-2 opacity-50" />
            <p className="text-sm">시계열 그래프를 표시할 수 있는 데이터가 없습니다.</p>
            <p className="text-xs mt-1">값 컬럼의 숫자 데이터를 확인해주세요.</p>
          </CardContent>
        </Card>
      )}

      {result.data && result.data.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">시계열 데이터 (상위 10개)</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{result.date_column}</TableHead>
                    <TableHead>{result.value_column}</TableHead>
                    <TableHead>이동평균</TableHead>
                    <TableHead>추세</TableHead>
                    <TableHead>잔차</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.data.slice(0, 10).map((row, idx) => (
                    <TableRow key={idx}>
                      <TableCell className="text-xs">{row[result.date_column]}</TableCell>
                      <TableCell className="font-mono text-xs">
                        {safeFormatNumber(row[result.value_column])}
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {safeFormatNumber(row.moving_average)}
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {safeFormatNumber(row.trend)}
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {safeFormatNumber(row.residual)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function GapFillingView({ result }: { result: GapFillingResult }) {
  const methodNames: Record<string, string> = {
    'linear': '선형 보간',
    'ffill': '전방 채우기',
    'bfill': '후방 채우기',
    'nearest': '최근접 보간',
  };
  
  const freqNames: Record<string, string> = {
    'h': '시간별',
    'H': '시간별',
    'D': '일별',
    'W': '주별',
    'ME': '월별',
    'M': '월별',
  };

  const chartData = result.data.slice(0, 100).map((row) => ({
    date: row[result.date_column]?.split('T')[0] || row[result.date_column],
    value: parseNumeric(row[result.value_column]),
    isInterpolated: row.is_interpolated,
  })).filter(d => d.value !== null);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <RefreshCw className="h-5 w-5 text-primary" />
        <h3 className="font-semibold">시계열 갭 채우기 ({methodNames[result.method] || result.method})</h3>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card>
          <CardContent className="pt-4">
            <div className="text-2xl font-bold text-primary">{result.original_count}</div>
            <div className="text-xs text-muted-foreground">원본 데이터 수</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <div className="text-2xl font-bold text-green-600">{result.gaps_filled}</div>
            <div className="text-xs text-muted-foreground">채워진 갭 수</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <div className="text-2xl font-bold">{result.filled_count}</div>
            <div className="text-xs text-muted-foreground">최종 데이터 수</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <div className="text-2xl font-bold text-blue-600">
              {result.summary.fill_percentage}%
            </div>
            <div className="text-xs text-muted-foreground">보간 비율</div>
          </CardContent>
        </Card>
      </div>

      <div className="flex gap-2 flex-wrap">
        <Badge variant="secondary">보간 방법: {methodNames[result.method] || result.method}</Badge>
        <Badge variant="secondary">시간 간격: {freqNames[result.frequency] || result.frequency}</Badge>
      </div>

      {chartData.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">시계열 데이터 (보간 포함)</CardTitle>
            <CardDescription className="text-xs">
              파란색: 원본 데이터, 녹색: 보간된 데이터
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300}>
              <LineChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                <XAxis 
                  dataKey="date" 
                  tick={{ fontSize: 10 }} 
                  angle={-45}
                  textAnchor="end"
                  height={60}
                />
                <YAxis 
                  tick={{ fontSize: 10 }} 
                  tickFormatter={(v) => safeFormatNumber(v)}
                />
                <Tooltip 
                  formatter={(value: number, name: string) => [
                    safeFormatNumber(value), 
                    '값'
                  ]}
                  labelFormatter={(label) => `날짜: ${label}`}
                />
                <Line 
                  type="monotone" 
                  dataKey="value" 
                  stroke="#3b82f6"
                  strokeWidth={2}
                  dot={(props: any) => {
                    const { cx, cy, payload } = props;
                    if (payload.isInterpolated) {
                      return (
                        <circle cx={cx} cy={cy} r={4} fill="#22c55e" stroke="#16a34a" strokeWidth={1} />
                      );
                    }
                    return (
                      <circle cx={cx} cy={cy} r={3} fill="#3b82f6" stroke="#2563eb" strokeWidth={1} />
                    );
                  }}
                />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="pt-6">
            <div className="text-center text-muted-foreground py-4">
              시각화할 수 있는 데이터가 없습니다.
            </div>
          </CardContent>
        </Card>
      )}

      {result.data && result.data.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">샘플 데이터 (상위 15개)</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>날짜</TableHead>
                    <TableHead>값</TableHead>
                    <TableHead>상태</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.data.slice(0, 15).map((row, idx) => (
                    <TableRow key={idx} className={row.is_interpolated ? 'bg-green-50 dark:bg-green-950/20' : ''}>
                      <TableCell className="text-xs">{row[result.date_column]}</TableCell>
                      <TableCell className="font-mono text-xs">
                        {safeFormatNumber(row[result.value_column])}
                      </TableCell>
                      <TableCell>
                        {row.is_interpolated ? (
                          <Badge variant="default" className="bg-green-600 text-xs">보간됨</Badge>
                        ) : (
                          <Badge variant="secondary" className="text-xs">원본</Badge>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export function AnalyticsResultView({ 
  result, 
  onRequestDetailedAnalysis,
  isRequestingAnalysis 
}: AnalyticsResultViewProps) {
  const analysisTypeName = result.type === 'differencing' ? '차분법' :
                           result.type === 'clustering' ? '군집' :
                           result.type === 'timeseries' ? '시계열' :
                           result.type === 'gap_filling' ? '갭 채우기' : '분석';
  
  return (
    <Card className="w-full" data-testid="analytics-result-view">
      <CardContent className="pt-6 space-y-4">
        {result.type === 'differencing' && <DifferencingView result={result} />}
        {result.type === 'clustering' && <ClusteringView result={result} />}
        {result.type === 'timeseries' && <TimeseriesView result={result} />}
        {result.type === 'gap_filling' && <GapFillingView result={result} />}
        
        {onRequestDetailedAnalysis && (
          <div className="border-t pt-4 space-y-3">
            {isRequestingAnalysis ? (
              <div className="bg-primary/5 border border-primary/20 rounded-lg p-4">
                <div className="flex items-center gap-3 mb-3">
                  <div className="relative">
                    <Loader2 className="h-5 w-5 animate-spin text-primary" />
                  </div>
                  <div>
                    <p className="font-medium text-foreground">
                      AI가 {analysisTypeName} 분석 결과를 해석하고 있습니다
                    </p>
                    <p className="text-sm text-muted-foreground">
                      비즈니스 관점의 인사이트를 생성 중입니다...
                    </p>
                  </div>
                </div>
                <div className="w-full bg-muted rounded-full h-1.5 overflow-hidden">
                  <div className="bg-primary h-1.5 rounded-full animate-pulse" style={{ width: '60%' }} />
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-4 flex-wrap">
                <p className="text-sm text-muted-foreground">
                  {analysisTypeName} 분석 결과에 대한 상세 해석이 필요하신가요?
                </p>
                <Button
                  onClick={() => onRequestDetailedAnalysis(result)}
                  variant="default"
                  size="sm"
                  data-testid="button-request-detailed-analysis"
                >
                  <Sparkles className="mr-2 h-4 w-4" />
                  상세 분석 요청
                </Button>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
