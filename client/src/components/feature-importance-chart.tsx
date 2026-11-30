/**
 * 변수 중요도 분석 결과 시각화 컴포넌트
 * Decision Tree 기반 EDA 분석 결과를 차트와 인사이트로 표시
 */

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from "recharts";
import { TrendingUp, Target, Lightbulb, GitBranch } from "lucide-react";

interface FeatureImportance {
  feature: string;
  importance: number;
  importance_pct: number;
  rank: number;
}

interface DecisionRule {
  conditions: string[];
  prediction: string | number;
  n_samples: number;
  confidence: number;
}

interface FeatureImportanceData {
  success: boolean;
  analysis_type?: string;
  task?: string;
  task_korean?: string;
  target_column?: string;
  n_features?: number;
  n_samples?: number;
  performance?: {
    metric_name: string;
    score: number;
    interpretation: string;
  };
  feature_importance?: FeatureImportance[];
  decision_rules?: DecisionRule[];
  key_insights?: string[];
  error?: string;
}

interface FeatureImportanceChartProps {
  data: FeatureImportanceData;
}

const CHART_COLORS = [
  'hsl(var(--chart-1))',
  'hsl(var(--chart-2))',
  'hsl(var(--chart-3))',
  'hsl(var(--chart-4))',
  'hsl(var(--chart-5))',
];

export function FeatureImportanceChart({ data }: FeatureImportanceChartProps) {
  if (!data || !data.success) {
    return (
      <Card className="mt-4" data-testid="card-feature-importance-error">
        <CardContent className="pt-4">
          <p className="text-sm text-destructive">
            변수 중요도 분석에 실패했습니다: {data?.error || "알 수 없는 오류"}
          </p>
        </CardContent>
      </Card>
    );
  }

  const { 
    target_column, 
    task_korean, 
    n_samples, 
    performance, 
    feature_importance = [], 
    decision_rules = [], 
    key_insights = [] 
  } = data;

  const chartData = feature_importance.slice(0, 10).map((f, idx) => ({
    name: f.feature.length > 12 ? f.feature.substring(0, 12) + '...' : f.feature,
    fullName: f.feature,
    importance: f.importance_pct,
    rank: f.rank,
  }));

  return (
    <Card className="mt-4" data-testid="card-feature-importance">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <CardTitle className="text-base flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-primary" />
            변수 중요도 분석 결과
          </CardTitle>
          <div className="flex items-center gap-2 flex-wrap">
            {task_korean && (
              <Badge variant="secondary" data-testid="badge-task-type">
                {task_korean} 분석
              </Badge>
            )}
            {target_column && (
              <Badge variant="outline" data-testid="badge-target-column">
                <Target className="h-3 w-3 mr-1" />
                타겟: {target_column}
              </Badge>
            )}
          </div>
        </div>
      </CardHeader>
      
      <CardContent className="space-y-4">
        {performance && (
          <div className="p-3 rounded-md bg-muted/50" data-testid="section-performance">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-medium">{performance.metric_name}</span>
              <span className="text-sm font-bold text-primary">
                {(performance.score * 100).toFixed(1)}%
              </span>
            </div>
            <Progress value={performance.score * 100} className="h-2" />
            <p className="text-xs text-muted-foreground mt-2">
              {performance.interpretation}
            </p>
          </div>
        )}

        {chartData.length > 0 && (
          <div className="h-64" data-testid="chart-feature-importance">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                layout="vertical"
                margin={{ top: 5, right: 30, left: 80, bottom: 5 }}
              >
                <CartesianGrid strokeDasharray="3 3" horizontal={true} vertical={false} />
                <XAxis type="number" domain={[0, 100]} tickFormatter={(v) => `${v}%`} />
                <YAxis 
                  type="category" 
                  dataKey="name" 
                  width={75}
                  tick={{ fontSize: 12 }}
                />
                <Tooltip 
                  formatter={(value: number, name: string, props: any) => [
                    `${value.toFixed(1)}%`,
                    props.payload.fullName
                  ]}
                  labelFormatter={() => '중요도'}
                />
                <Bar dataKey="importance" radius={[0, 4, 4, 0]}>
                  {chartData.map((entry, index) => (
                    <Cell 
                      key={`cell-${index}`} 
                      fill={CHART_COLORS[index % CHART_COLORS.length]} 
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}

        {feature_importance.length > 0 && (
          <div data-testid="section-feature-list">
            <h4 className="text-sm font-medium mb-2">주요 변수 순위</h4>
            <div className="space-y-2">
              {feature_importance.slice(0, 5).map((f, idx) => (
                <div 
                  key={idx} 
                  className="flex items-center justify-between text-sm"
                  data-testid={`feature-item-${idx}`}
                >
                  <div className="flex items-center gap-2">
                    <Badge 
                      variant={idx === 0 ? "default" : "secondary"} 
                      className="w-6 h-6 rounded-full p-0 flex items-center justify-center text-xs"
                    >
                      {f.rank}
                    </Badge>
                    <span className={idx === 0 ? "font-medium" : ""}>
                      {f.feature}
                    </span>
                  </div>
                  <span className="text-muted-foreground">
                    {f.importance_pct.toFixed(1)}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {decision_rules.length > 0 && (
          <div data-testid="section-decision-rules">
            <h4 className="text-sm font-medium mb-2 flex items-center gap-2">
              <GitBranch className="h-4 w-4" />
              주요 분할 규칙
            </h4>
            <div className="space-y-2">
              {decision_rules.slice(0, 3).map((rule, idx) => (
                <div 
                  key={idx} 
                  className="p-2 rounded-md bg-muted/30 text-sm"
                  data-testid={`rule-item-${idx}`}
                >
                  <div className="flex flex-wrap gap-1 mb-1">
                    {rule.conditions.map((cond, i) => (
                      <Badge key={i} variant="outline" className="text-xs">
                        {cond}
                      </Badge>
                    ))}
                  </div>
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>
                      결과: <span className="font-medium text-foreground">{rule.prediction}</span>
                    </span>
                    <span>{rule.n_samples}개 샘플</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {key_insights.length > 0 && (
          <div className="p-3 rounded-md border border-primary/20 bg-primary/5" data-testid="section-insights">
            <h4 className="text-sm font-medium mb-2 flex items-center gap-2">
              <Lightbulb className="h-4 w-4 text-primary" />
              핵심 인사이트
            </h4>
            <ul className="space-y-1">
              {key_insights.map((insight, idx) => (
                <li key={idx} className="text-sm flex items-start gap-2">
                  <span className="text-primary mt-0.5">•</span>
                  <span>{insight}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {n_samples && (
          <p className="text-xs text-muted-foreground text-right">
            분석 샘플 수: {n_samples.toLocaleString()}개
          </p>
        )}
      </CardContent>
    </Card>
  );
}
