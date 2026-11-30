/**
 * 데이터 품질 분석 결과 시각화 컴포넌트
 * 결측값, 이상값, 품질 점수, 정제 추천을 차트와 인사이트로 표시
 */

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell, PieChart, Pie } from "recharts";
import { AlertTriangle, CheckCircle2, Database, FileWarning, Sparkles, ClipboardList } from "lucide-react";

interface MissingColumnDetail {
  column: string;
  missing_count: number;
  missing_pct: number;
  severity: string;
}

interface OutlierColumnDetail {
  column: string;
  outlier_count: number;
  outlier_pct: number;
  lower_bound: number;
  upper_bound: number;
  severity: string;
}

interface CleaningRecommendation {
  column: string;
  issue_type: string;
  issue_type_korean: string;
  strategy: string;
  strategy_korean: string;
  reason: string;
  priority: string;
}

interface DataQualityData {
  success: boolean;
  type?: string;
  datasetName?: string;
  dataset_shape?: {
    rows: number;
    columns: number;
    total_cells: number;
  };
  quality_score?: {
    overall_score: number;
    grade: string;
    grade_korean: string;
    component_scores: {
      missing_data_score: number;
      completeness_score: number;
      consistency_score: number;
    };
  };
  missing_values?: {
    total_missing: number;
    total_cells: number;
    missing_ratio_pct: number;
    columns_with_missing: number;
    column_details: MissingColumnDetail[];
    complete_rows: number;
    rows_with_missing: number;
    complete_rows_pct: number;
  };
  outliers?: {
    total_outliers: number;
    columns_with_outliers: number;
    numeric_columns_analyzed: number;
    column_details: OutlierColumnDetail[];
  };
  cleaning_recommendations?: CleaningRecommendation[];
  error?: string;
}

interface DataQualityChartProps {
  data: DataQualityData;
}

const CHART_COLORS = [
  'hsl(var(--chart-1))',
  'hsl(var(--chart-2))',
  'hsl(var(--chart-3))',
  'hsl(var(--chart-4))',
  'hsl(var(--chart-5))',
];

const SEVERITY_COLORS: Record<string, string> = {
  critical: 'hsl(0, 72%, 51%)',
  high: 'hsl(25, 95%, 53%)',
  medium: 'hsl(45, 93%, 47%)',
  low: 'hsl(142, 71%, 45%)',
  none: 'hsl(var(--muted))',
};

const GRADE_COLORS: Record<string, string> = {
  A: 'hsl(142, 71%, 45%)',
  B: 'hsl(88, 50%, 53%)',
  C: 'hsl(45, 93%, 47%)',
  D: 'hsl(25, 95%, 53%)',
  F: 'hsl(0, 72%, 51%)',
};

export function DataQualityChart({ data }: DataQualityChartProps) {
  if (!data || !data.success) {
    return (
      <Card className="mt-4" data-testid="card-data-quality-error">
        <CardContent className="pt-4">
          <p className="text-sm text-destructive">
            데이터 품질 분석에 실패했습니다: {data?.error || "알 수 없는 오류"}
          </p>
        </CardContent>
      </Card>
    );
  }

  const { 
    datasetName,
    dataset_shape, 
    quality_score, 
    missing_values, 
    outliers,
    cleaning_recommendations = []
  } = data;

  const missingChartData = (missing_values?.column_details || []).slice(0, 8).map((col, idx) => ({
    name: col.column.length > 10 ? col.column.substring(0, 10) + '...' : col.column,
    fullName: col.column,
    value: col.missing_pct,
    severity: col.severity,
  }));

  const outlierChartData = (outliers?.column_details || []).slice(0, 8).map((col, idx) => ({
    name: col.column.length > 10 ? col.column.substring(0, 10) + '...' : col.column,
    fullName: col.column,
    value: col.outlier_pct,
    severity: col.severity,
  }));

  const scoreData = quality_score?.component_scores ? [
    { name: '결측 점수', value: quality_score.component_scores.missing_data_score, color: CHART_COLORS[0] },
    { name: '완전성', value: quality_score.component_scores.completeness_score, color: CHART_COLORS[1] },
    { name: '일관성', value: quality_score.component_scores.consistency_score, color: CHART_COLORS[2] },
  ] : [];

  const gradeColor = quality_score ? GRADE_COLORS[quality_score.grade] || 'hsl(var(--muted))' : 'hsl(var(--muted))';

  return (
    <Card className="mt-4" data-testid="card-data-quality">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <CardTitle className="text-base flex items-center gap-2">
            <Database className="h-4 w-4 text-primary" />
            데이터 품질 분석 결과
          </CardTitle>
          <div className="flex items-center gap-2 flex-wrap">
            {datasetName && (
              <Badge variant="outline" data-testid="badge-dataset-name">
                {datasetName}
              </Badge>
            )}
            {quality_score && (
              <Badge 
                style={{ backgroundColor: gradeColor, color: 'white' }}
                data-testid="badge-quality-grade"
              >
                {quality_score.overall_score.toFixed(0)}점 ({quality_score.grade_korean})
              </Badge>
            )}
          </div>
        </div>
      </CardHeader>
      
      <CardContent className="space-y-4">
        {dataset_shape && (
          <div className="grid grid-cols-3 gap-3" data-testid="section-dataset-shape">
            <div className="text-center p-2 bg-muted/50 rounded">
              <div className="text-lg font-semibold">{dataset_shape.rows.toLocaleString('ko-KR')}</div>
              <div className="text-xs text-muted-foreground">행</div>
            </div>
            <div className="text-center p-2 bg-muted/50 rounded">
              <div className="text-lg font-semibold">{dataset_shape.columns}</div>
              <div className="text-xs text-muted-foreground">열</div>
            </div>
            <div className="text-center p-2 bg-muted/50 rounded">
              <div className="text-lg font-semibold">{missing_values?.complete_rows_pct?.toFixed(1) || 100}%</div>
              <div className="text-xs text-muted-foreground">완전 행</div>
            </div>
          </div>
        )}

        {quality_score && (
          <div className="space-y-2" data-testid="section-quality-scores">
            <h4 className="text-sm font-medium flex items-center gap-1">
              <Sparkles className="h-3 w-3" />
              품질 점수 구성
            </h4>
            <div className="space-y-2">
              {scoreData.map((item) => (
                <div key={item.name} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span>{item.name}</span>
                    <span>{item.value.toFixed(0)}점</span>
                  </div>
                  <Progress value={item.value} className="h-2" />
                </div>
              ))}
            </div>
          </div>
        )}

        {missingChartData.length > 0 && (
          <div className="space-y-2" data-testid="section-missing-chart">
            <h4 className="text-sm font-medium flex items-center gap-1">
              <FileWarning className="h-3 w-3" />
              결측값 현황 (상위 컬럼)
            </h4>
            <div className="h-40">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={missingChartData} layout="vertical" margin={{ left: 0, right: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" domain={[0, 100]} tickFormatter={(v) => `${v}%`} fontSize={10} />
                  <YAxis type="category" dataKey="name" width={70} fontSize={10} />
                  <Tooltip 
                    formatter={(value: number) => [`${value.toFixed(1)}%`, '결측 비율']}
                    labelFormatter={(label) => {
                      const item = missingChartData.find(d => d.name === label);
                      return item?.fullName || label;
                    }}
                  />
                  <Bar dataKey="value" radius={[0, 4, 4, 0]}>
                    {missingChartData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={SEVERITY_COLORS[entry.severity] || CHART_COLORS[index % CHART_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {outlierChartData.length > 0 && (
          <div className="space-y-2" data-testid="section-outlier-chart">
            <h4 className="text-sm font-medium flex items-center gap-1">
              <AlertTriangle className="h-3 w-3" />
              이상값 현황 (상위 컬럼)
            </h4>
            <div className="h-40">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={outlierChartData} layout="vertical" margin={{ left: 0, right: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" domain={[0, 'auto']} tickFormatter={(v) => `${v}%`} fontSize={10} />
                  <YAxis type="category" dataKey="name" width={70} fontSize={10} />
                  <Tooltip 
                    formatter={(value: number) => [`${value.toFixed(1)}%`, '이상값 비율']}
                    labelFormatter={(label) => {
                      const item = outlierChartData.find(d => d.name === label);
                      return item?.fullName || label;
                    }}
                  />
                  <Bar dataKey="value" radius={[0, 4, 4, 0]}>
                    {outlierChartData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={SEVERITY_COLORS[entry.severity] || CHART_COLORS[index % CHART_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {cleaning_recommendations.length > 0 && (
          <div className="space-y-2" data-testid="section-recommendations">
            <h4 className="text-sm font-medium flex items-center gap-1">
              <ClipboardList className="h-3 w-3" />
              데이터 정제 추천
            </h4>
            <div className="space-y-2">
              {cleaning_recommendations.slice(0, 5).map((rec, idx) => (
                <div 
                  key={idx} 
                  className="p-2 bg-muted/50 rounded text-sm border-l-2"
                  style={{ borderLeftColor: rec.priority === 'high' ? SEVERITY_COLORS.high : (rec.priority === 'medium' ? SEVERITY_COLORS.medium : SEVERITY_COLORS.low) }}
                >
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge variant="secondary" className="text-xs">
                      {rec.column}
                    </Badge>
                    <Badge variant="outline" className="text-xs">
                      {rec.issue_type_korean}
                    </Badge>
                    <span className="font-medium text-xs">{rec.strategy_korean}</span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">{rec.reason}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {missingChartData.length === 0 && outlierChartData.length === 0 && (
          <div className="flex items-center gap-2 text-sm text-green-600 dark:text-green-400" data-testid="text-data-clean">
            <CheckCircle2 className="h-4 w-4" />
            데이터가 깨끗합니다. 결측값과 이상값이 발견되지 않았습니다.
          </div>
        )}
      </CardContent>
    </Card>
  );
}
