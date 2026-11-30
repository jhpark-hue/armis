import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { TrendingUp, TrendingDown, Minus, Calendar, AlertCircle, CheckCircle, Clock, GitBranch, X, ChevronRight, ChevronDown, ExternalLink } from "lucide-react";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from "recharts";
import { useMemo, useRef, useEffect, useState, useCallback } from "react";

interface ProgressData {
  weekNumber: number;
  planned: number;
  actual: number;
}

interface ChangeData {
  changeType: string;
  entityName: string;
  previousValue: string;
  currentValue: string;
  significance: "low" | "medium" | "high" | "critical";
}

interface WeekChanges {
  weekNumber: number;
  changes: ChangeData[];
}

interface SubPart {
  partName: string;
  tasks: string[];
  nextWeekPlan: string[];
  issues: string[];
}

interface TeamReport {
  teamName: string;
  tasks: string[];
  nextWeekPlan: string[];
  issues: string[];
  subParts?: SubPart[];
}

interface WeekTeamReports {
  weekNumber: number | null;
  teamReports: TeamReport[];
  systemProgress: Array<{ name: string; planned: number; actual: number; rate: number }>;
}

interface TaskContinuityAnalysis {
  teamName: string;
  continuedTasks: string[];
  newTasks: string[];
  completedTasks: string[];
}

interface DocumentTrackingVisualizationProps {
  fromWeek: number;
  toWeek: number;
  isMonthlyMode?: boolean;
  progressTrend: ProgressData[];
  changesByWeek: WeekChanges[];
  teamReportsData?: WeekTeamReports[];
  taskContinuityAnalysis?: TaskContinuityAnalysis[];
}

// YYMM 코드를 "YY년 MM월" 형식으로 변환하는 헬퍼 함수
function formatYearMonth(yearMonth: number): string {
  const yy = Math.floor(yearMonth / 100);
  const mm = yearMonth % 100;
  return `${yy}년${mm}월`;
}

export function DocumentTrackingVisualization({
  fromWeek,
  toWeek,
  isMonthlyMode = false,
  progressTrend,
  changesByWeek,
  teamReportsData = [],
  taskContinuityAnalysis = [],
}: DocumentTrackingVisualizationProps) {
  const [expandedTeams, setExpandedTeams] = useState<Record<string, boolean>>({});
  const [expandedTasks, setExpandedTasks] = useState<Record<string, boolean>>({});
  
  const toggleTeamExpand = (key: string) => {
    setExpandedTeams(prev => ({ ...prev, [key]: !prev[key] }));
  };
  
  const toggleTaskExpand = (key: string) => {
    setExpandedTasks(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const getSignificanceColor = (significance: string) => {
    switch (significance) {
      case "critical": return "bg-red-500";
      case "high": return "bg-orange-500";
      case "medium": return "bg-yellow-500";
      default: return "bg-green-500";
    }
  };

  const getSignificanceBadge = (significance: string) => {
    switch (significance) {
      case "critical": return <Badge variant="destructive">Critical</Badge>;
      case "high": return <Badge className="bg-orange-500">High</Badge>;
      case "medium": return <Badge className="bg-yellow-500 text-black">Medium</Badge>;
      default: return <Badge variant="secondary">Low</Badge>;
    }
  };

  const getTrendIcon = (current: number, previous: number) => {
    const diff = current - previous;
    if (diff > 0.5) return <TrendingUp className="h-4 w-4 text-green-500" />;
    if (diff < -0.5) return <TrendingDown className="h-4 w-4 text-red-500" />;
    return <Minus className="h-4 w-4 text-muted-foreground" />;
  };

  const chartData = useMemo(() => {
    return progressTrend.map(d => ({
      name: isMonthlyMode ? formatYearMonth(d.weekNumber) : `${d.weekNumber}주차`,
      weekNumber: d.weekNumber,
      계획: d.planned,
      실적: d.actual,
      차이: parseFloat((d.actual - d.planned).toFixed(2)),
    }));
  }, [progressTrend, isMonthlyMode]);

  const showLineChart = progressTrend.length >= 3;

  return (
    <div className="space-y-6">
      <Card data-testid="card-progress-trend">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <TrendingUp className="h-5 w-5" />
            공정률 추이 ({isMonthlyMode ? `${formatYearMonth(fromWeek)} ~ ${formatYearMonth(toWeek)}` : `${fromWeek}주차 ~ ${toWeek}주차`})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {progressTrend.length === 0 ? (
            <p className="text-muted-foreground text-center py-4">데이터가 없습니다.</p>
          ) : (
            <div className="space-y-6">
              {showLineChart && (
                <div className="h-80 w-full" data-testid="progress-line-chart">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData} margin={{ top: 5, right: 30, left: 20, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                      <XAxis 
                        dataKey="name" 
                        tick={{ fontSize: 12 }}
                        className="text-muted-foreground"
                      />
                      <YAxis 
                        domain={['auto', 'auto']}
                        tick={{ fontSize: 12 }}
                        tickFormatter={(value) => `${value}%`}
                        className="text-muted-foreground"
                      />
                      <Tooltip 
                        formatter={(value: number) => [`${value.toFixed(1)}%`, '']}
                        contentStyle={{ 
                          backgroundColor: 'hsl(var(--card))', 
                          border: '1px solid hsl(var(--border))',
                          borderRadius: '8px'
                        }}
                      />
                      <Legend />
                      <Line 
                        type="monotone" 
                        dataKey="계획" 
                        stroke="hsl(var(--muted-foreground))" 
                        strokeWidth={2}
                        strokeDasharray="5 5"
                        dot={{ fill: 'hsl(var(--muted-foreground))', r: 4 }}
                        activeDot={{ r: 6 }}
                      />
                      <Line 
                        type="monotone" 
                        dataKey="실적" 
                        stroke="hsl(var(--primary))" 
                        strokeWidth={2}
                        dot={{ fill: 'hsl(var(--primary))', r: 4 }}
                        activeDot={{ r: 6 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {progressTrend.map((data, index) => {
                  const prevData = index > 0 ? progressTrend[index - 1] : null;
                  const gap = data.actual - data.planned;
                  
                  return (
                    <Card key={data.weekNumber} className="border" data-testid={`card-week-${data.weekNumber}`}>
                      <CardContent className="pt-4">
                        <div className="flex items-center justify-between mb-2">
                          <span className="font-medium">{isMonthlyMode ? formatYearMonth(data.weekNumber) : `${data.weekNumber}주차`}</span>
                          {prevData && getTrendIcon(data.actual, prevData.actual)}
                        </div>
                        <div className="space-y-2">
                          <div className="flex justify-between text-sm">
                            <span className="text-muted-foreground">계획</span>
                            <span>{data.planned.toFixed(1)}%</span>
                          </div>
                          <Progress value={data.planned} className="h-2" />
                          <div className="flex justify-between text-sm">
                            <span className="text-muted-foreground">실적</span>
                            <span className={gap >= 0 ? "text-green-600" : "text-red-600"}>
                              {data.actual.toFixed(1)}%
                            </span>
                          </div>
                          <Progress 
                            value={data.actual} 
                            className={`h-2 ${gap >= 0 ? "[&>div]:bg-green-500" : "[&>div]:bg-red-500"}`}
                          />
                          <div className="text-xs text-muted-foreground text-right">
                            차이: <span className={gap >= 0 ? "text-green-600" : "text-red-600"}>
                              {gap >= 0 ? "+" : ""}{gap.toFixed(1)}%
                            </span>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
              
              <div className="mt-4 p-4 bg-muted rounded-lg">
                <h4 className="font-medium mb-2">요약</h4>
                {progressTrend.length >= 2 && (
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                    <div>
                      <span className="text-muted-foreground">시작 공정률</span>
                      <p className="font-medium">{progressTrend[0].actual.toFixed(1)}%</p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">종료 공정률</span>
                      <p className="font-medium">{progressTrend[progressTrend.length - 1].actual.toFixed(1)}%</p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">진척</span>
                      <p className="font-medium text-green-600">
                        +{(progressTrend[progressTrend.length - 1].actual - progressTrend[0].actual).toFixed(1)}%
                      </p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">주간 평균</span>
                      <p className="font-medium">
                        {((progressTrend[progressTrend.length - 1].actual - progressTrend[0].actual) / 
                          (progressTrend.length - 1)).toFixed(2)}%
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
      
      <Card data-testid="card-team-reports">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Calendar className="h-5 w-5" />
            팀별 주간 업무 현황
          </CardTitle>
        </CardHeader>
        <CardContent>
          {teamReportsData.length === 0 ? (
            <p className="text-muted-foreground text-center py-4">팀별 보고 데이터가 없습니다.</p>
          ) : (
            <div className="space-y-6">
              {teamReportsData.slice(-2).map((weekData, weekIdx) => (
                <div key={weekIdx} data-testid={`team-reports-week-${weekData.weekNumber}`}>
                  <Badge variant="outline" className="mb-4">
                    {isMonthlyMode ? formatYearMonth(weekData.weekNumber ?? 0) : `${weekData.weekNumber}주차`}
                  </Badge>
                  
                  <div className="space-y-4">
                    {(() => {
                      // 팀과 subParts를 플랫하게 펼침: "응용1팀 - 예약발매서버" 형식
                      const flattenedItems: Array<{
                        displayName: string;
                        teamName: string;
                        partName?: string;
                        tasks: string[];
                        issues: string[];
                        nextWeekPlan: string[];
                      }> = [];
                      
                      for (const team of weekData.teamReports) {
                        // 기술팀은 subParts 없이 표시
                        if (team.teamName === "기술팀" || !team.subParts || team.subParts.length === 0) {
                          flattenedItems.push({
                            displayName: team.teamName,
                            teamName: team.teamName,
                            tasks: team.tasks || [],
                            issues: team.issues || [],
                            nextWeekPlan: team.nextWeekPlan || [],
                          });
                        } else {
                          // subParts가 있는 팀은 각 파트를 별도 항목으로 표시
                          for (const part of team.subParts) {
                            flattenedItems.push({
                              displayName: `${team.teamName} - ${part.partName}`,
                              teamName: team.teamName,
                              partName: part.partName,
                              tasks: part.tasks || [],
                              issues: part.issues || [],
                              nextWeekPlan: part.nextWeekPlan || [],
                            });
                          }
                        }
                      }
                      
                      const itemsToShow = expandedTeams[`week-${weekData.weekNumber}`] 
                        ? flattenedItems 
                        : flattenedItems.slice(0, 5);
                      
                      return itemsToShow.map((item, idx) => {
                        const stableKey = `${weekData.weekNumber}-${item.displayName.replace(/\s/g, '')}`;
                        const taskKey = `tasks-${stableKey}`;
                        const planKey = `plan-${stableKey}`;
                        const tasksExpanded = expandedTasks[taskKey];
                        const plansExpanded = expandedTasks[planKey];
                        
                        return (
                          <div key={stableKey} className="border rounded-lg p-4" data-testid={`team-report-${stableKey}`}>
                            <h4 className="font-medium mb-3 flex items-center gap-2" data-testid={`team-name-${stableKey}`}>
                              <GitBranch className="h-4 w-4 text-primary" />
                              {item.displayName}
                            </h4>
                          
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div className="bg-blue-50 dark:bg-blue-950 rounded-lg p-3 border border-blue-200 dark:border-blue-800" data-testid={`current-week-tasks-${stableKey}`}>
                              <h5 className="text-sm font-medium text-blue-700 dark:text-blue-300 mb-2">
                                금주 계획 및 실적
                              </h5>
                              <ul className="space-y-1 text-sm">
                                {(tasksExpanded ? item.tasks : item.tasks.slice(0, 5)).map((task, i) => (
                                  <li key={i} className="flex items-start gap-2" data-testid={`task-item-${stableKey}-${i}`}>
                                    <CheckCircle className="h-3 w-3 mt-1 text-green-500 flex-shrink-0" />
                                    <span className="text-muted-foreground">{task}</span>
                                  </li>
                                ))}
                                {item.tasks.length > 5 && (
                                  <li>
                                    <button 
                                      onClick={() => toggleTaskExpand(taskKey)}
                                      className="text-blue-600 dark:text-blue-400 text-xs hover:underline cursor-pointer"
                                      data-testid={`expand-tasks-${stableKey}`}
                                    >
                                      {tasksExpanded 
                                        ? "접기" 
                                        : `+${item.tasks.length - 5}개 더 보기`
                                      }
                                    </button>
                                  </li>
                                )}
                                {item.tasks.length === 0 && (
                                  <li className="text-muted-foreground text-xs italic">업무 데이터 없음</li>
                                )}
                              </ul>
                            </div>
                            
                            <div className="bg-purple-50 dark:bg-purple-950 rounded-lg p-3 border border-purple-200 dark:border-purple-800" data-testid={`next-week-plan-${stableKey}`}>
                              <h5 className="text-sm font-medium text-purple-700 dark:text-purple-300 mb-2">
                                차주 계획
                              </h5>
                              <ul className="space-y-1 text-sm">
                                {(plansExpanded ? item.nextWeekPlan : item.nextWeekPlan.slice(0, 5)).map((plan, i) => (
                                  <li key={i} className="flex items-start gap-2" data-testid={`plan-item-${stableKey}-${i}`}>
                                    <Clock className="h-3 w-3 mt-1 text-purple-500 flex-shrink-0" />
                                    <span className="text-muted-foreground">{plan}</span>
                                  </li>
                                ))}
                                {item.nextWeekPlan.length > 5 && (
                                  <li>
                                    <button 
                                      onClick={() => toggleTaskExpand(planKey)}
                                      className="text-purple-600 dark:text-purple-400 text-xs hover:underline cursor-pointer"
                                      data-testid={`expand-plans-${stableKey}`}
                                    >
                                      {plansExpanded 
                                        ? "접기" 
                                        : `+${item.nextWeekPlan.length - 5}개 더 보기`
                                      }
                                    </button>
                                  </li>
                                )}
                                {item.nextWeekPlan.length === 0 && (
                                  <li className="text-muted-foreground text-xs italic">계획 데이터 없음</li>
                                )}
                              </ul>
                            </div>
                          </div>
                          
                          {item.issues.length > 0 && (
                            <div className="mt-3 p-2 bg-orange-50 dark:bg-orange-950 rounded border border-orange-200 dark:border-orange-800" data-testid={`team-issues-${stableKey}`}>
                              <span className="text-xs font-medium text-orange-700 dark:text-orange-300">이슈: </span>
                              <span className="text-xs text-muted-foreground">
                                {item.issues.slice(0, 2).join(", ")}
                                {item.issues.length > 2 && ` 외 ${item.issues.length - 2}건`}
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    });
                    })()}
                    {(() => {
                      // flattenedItems 개수 계산
                      let total = 0;
                      for (const team of weekData.teamReports) {
                        if (team.teamName === "기술팀" || !team.subParts || team.subParts.length === 0) {
                          total++;
                        } else {
                          total += team.subParts.length;
                        }
                      }
                      return total > 5 ? (
                        <button 
                          onClick={() => toggleTeamExpand(`week-${weekData.weekNumber}`)}
                          className="w-full text-sm text-primary hover:underline cursor-pointer py-2"
                          data-testid={`expand-teams-${weekData.weekNumber}`}
                        >
                          {expandedTeams[`week-${weekData.weekNumber}`] 
                            ? "팀 목록 접기" 
                            : `+${total - 5}개 더 보기`
                          }
                        </button>
                      ) : null;
                    })()}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
      
      {taskContinuityAnalysis.length > 0 && (
        <Card data-testid="card-continuity-analysis">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <GitBranch className="h-5 w-5" />
              업무 연속성 분석
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {taskContinuityAnalysis.slice(0, 6).map((analysis, idx) => (
                <div key={idx} className="border rounded-lg p-4" data-testid={`continuity-card-${idx}`}>
                  <h4 className="font-medium mb-3" data-testid={`continuity-team-${idx}`}>{analysis.teamName}</h4>
                  
                  <div className="space-y-3">
                    <div data-testid={`continued-tasks-${idx}`}>
                      <div className="flex items-center gap-2 text-sm text-blue-600 dark:text-blue-400">
                        <ChevronRight className="h-3 w-3" />
                        <span className="font-medium">연속 업무</span>
                        <Badge variant="secondary" className="text-xs" data-testid={`continued-count-${idx}`}>{(analysis.continuedTasks || []).length}</Badge>
                      </div>
                      {(analysis.continuedTasks || []).length > 0 && (
                        <ul className="mt-1 ml-5 text-xs text-muted-foreground">
                          {(analysis.continuedTasks || []).slice(0, 2).map((t, i) => (
                            <li key={i} className="truncate">{t.substring(0, 40)}...</li>
                          ))}
                        </ul>
                      )}
                    </div>
                    
                    <div data-testid={`new-tasks-${idx}`}>
                      <div className="flex items-center gap-2 text-sm text-green-600 dark:text-green-400">
                        <TrendingUp className="h-3 w-3" />
                        <span className="font-medium">신규 업무</span>
                        <Badge variant="secondary" className="text-xs" data-testid={`new-count-${idx}`}>{(analysis.newTasks || []).length}</Badge>
                      </div>
                      {(analysis.newTasks || []).length > 0 && (
                        <ul className="mt-1 ml-5 text-xs text-muted-foreground">
                          {(analysis.newTasks || []).slice(0, 2).map((t, i) => (
                            <li key={i} className="truncate">{t.substring(0, 40)}...</li>
                          ))}
                        </ul>
                      )}
                    </div>
                    
                    <div data-testid={`completed-tasks-${idx}`}>
                      <div className="flex items-center gap-2 text-sm text-orange-600 dark:text-orange-400">
                        <CheckCircle className="h-3 w-3" />
                        <span className="font-medium">완료 업무</span>
                        <Badge variant="secondary" className="text-xs" data-testid={`completed-count-${idx}`}>{(analysis.completedTasks || []).length}</Badge>
                      </div>
                      {(analysis.completedTasks || []).length > 0 && (
                        <ul className="mt-1 ml-5 text-xs text-muted-foreground">
                          {(analysis.completedTasks || []).slice(0, 2).map((t, i) => (
                            <li key={i} className="truncate">{t.substring(0, 40)}...</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
      
      <Card data-testid="card-timeline">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Calendar className="h-5 w-5" />
            변경사항 타임라인
          </CardTitle>
        </CardHeader>
        <CardContent>
          {changesByWeek.length === 0 ? (
            <p className="text-muted-foreground text-center py-4">변경사항이 없습니다.</p>
          ) : (
            <div className="relative">
              <div className="absolute left-4 top-0 bottom-0 w-0.5 bg-border" />
              
              <div className="space-y-6">
                {changesByWeek.map((week) => (
                  <div key={week.weekNumber} className="relative pl-10" data-testid={`timeline-week-${week.weekNumber}`}>
                    <div className="absolute left-2.5 w-3 h-3 rounded-full bg-primary border-2 border-background" />
                    
                    <div className="mb-2">
                      <Badge variant="outline" className="text-sm">
                        {isMonthlyMode ? formatYearMonth(week.weekNumber) : `${week.weekNumber}주차`}
                      </Badge>
                      <span className="ml-2 text-sm text-muted-foreground">
                        {week.changes.length}건 변경
                      </span>
                    </div>
                    
                    <div className="space-y-2">
                      {week.changes.map((change, idx) => (
                        <div 
                          key={idx}
                          className="flex items-start gap-3 p-3 rounded-lg border bg-card"
                          data-testid={`change-${week.weekNumber}-${idx}`}
                        >
                          <div className={`w-2 h-2 rounded-full mt-2 ${getSignificanceColor(change.significance)}`} />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-medium">{change.entityName}</span>
                              {getSignificanceBadge(change.significance)}
                              <Badge variant="secondary" className="text-xs">
                                {change.changeType}
                              </Badge>
                            </div>
                            <div className="mt-1 text-sm text-muted-foreground">
                              <span className="line-through">{change.previousValue}</span>
                              <span className="mx-2">→</span>
                              <span className="text-foreground">{change.currentValue}</span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
      
      <Card data-testid="card-summary">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <AlertCircle className="h-5 w-5" />
            변경사항 요약
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="p-4 rounded-lg bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800">
              <div className="flex items-center gap-2 text-red-600 dark:text-red-400">
                <AlertCircle className="h-4 w-4" />
                <span className="text-sm font-medium">Critical</span>
              </div>
              <p className="text-2xl font-bold mt-1 text-red-700 dark:text-red-300">
                {changesByWeek.reduce((sum, w) => 
                  sum + w.changes.filter(c => c.significance === "critical").length, 0)}
              </p>
            </div>
            <div className="p-4 rounded-lg bg-orange-50 dark:bg-orange-950 border border-orange-200 dark:border-orange-800">
              <div className="flex items-center gap-2 text-orange-600 dark:text-orange-400">
                <Clock className="h-4 w-4" />
                <span className="text-sm font-medium">High</span>
              </div>
              <p className="text-2xl font-bold mt-1 text-orange-700 dark:text-orange-300">
                {changesByWeek.reduce((sum, w) => 
                  sum + w.changes.filter(c => c.significance === "high").length, 0)}
              </p>
            </div>
            <div className="p-4 rounded-lg bg-yellow-50 dark:bg-yellow-950 border border-yellow-200 dark:border-yellow-800">
              <div className="flex items-center gap-2 text-yellow-600 dark:text-yellow-400">
                <Minus className="h-4 w-4" />
                <span className="text-sm font-medium">Medium</span>
              </div>
              <p className="text-2xl font-bold mt-1 text-yellow-700 dark:text-yellow-300">
                {changesByWeek.reduce((sum, w) => 
                  sum + w.changes.filter(c => c.significance === "medium").length, 0)}
              </p>
            </div>
            <div className="p-4 rounded-lg bg-green-50 dark:bg-green-950 border border-green-200 dark:border-green-800">
              <div className="flex items-center gap-2 text-green-600 dark:text-green-400">
                <CheckCircle className="h-4 w-4" />
                <span className="text-sm font-medium">Low</span>
              </div>
              <p className="text-2xl font-bold mt-1 text-green-700 dark:text-green-300">
                {changesByWeek.reduce((sum, w) => 
                  sum + w.changes.filter(c => c.significance === "low").length, 0)}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

interface GraphNode {
  id: string;
  nodeType: string;
  name: string;
  properties: Record<string, any>;
  weekNumber: number | null;
}

interface GraphEdge {
  sourceNodeId: string;
  targetNodeId: string;
  relationshipType: string;
}

interface GraphVisualizationProps {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

interface TreeNode {
  id: string;
  name: string;
  nodeType: string;
  properties: Record<string, any>;
  weekNumber: number | null;
  children: TreeNode[];
  x: number;
  y: number;
  expanded: boolean;
}

function getCategoryName(type: string): string {
  switch (type) {
    case "system": return "시스템";
    case "team": return "팀";
    case "task": return "업무";
    case "issue": return "이슈";
    case "metric": return "지표";
    case "milestone": return "마일스톤";
    case "project": return "프로젝트";
    default: return type;
  }
}

function getPropertyLabel(key: string): string {
  const labels: Record<string, string> = {
    rate: "달성률",
    actual: "실적",
    planned: "계획",
    progress: "진척률",
    status: "상태",
    description: "설명",
    priority: "우선순위",
    assignee: "담당자",
    dueDate: "마감일",
    startDate: "시작일",
    endDate: "종료일",
    count: "수량",
    value: "값",
    type: "유형",
    category: "카테고리",
    name: "이름",
    title: "제목",
    content: "내용",
    risk: "위험",
    issue: "이슈",
    task: "업무",
    team: "팀",
    system: "시스템",
  };
  return labels[key] || key;
}

function formatPropertyValue(key: string, value: any): string {
  if (typeof value === 'object') {
    return JSON.stringify(value);
  }
  
  const numericKeys = ['rate', 'actual', 'planned', 'progress'];
  if (numericKeys.includes(key) && typeof value === 'number') {
    return `${value.toFixed(1)}%`;
  }
  
  return String(value);
}

function getNodeColor(nodeType: string): string {
  switch (nodeType) {
    case "project": return "#8b5cf6";
    case "team": return "#3b82f6";
    case "system": return "#22c55e";
    case "task": return "#06b6d4";
    case "issue": return "#ef4444";
    case "metric": return "#f59e0b";
    case "milestone": return "#ec4899";
    default: return "#6b7280";
  }
}

function getNodeBgColor(nodeType: string): string {
  switch (nodeType) {
    case "project": return "#ddd6fe";
    case "team": return "#bfdbfe";
    case "system": return "#bbf7d0";
    case "task": return "#a5f3fc";
    case "issue": return "#fecaca";
    case "metric": return "#fde68a";
    case "milestone": return "#fbcfe8";
    default: return "#e5e7eb";
  }
}

function getNodeColorClass(nodeType: string): string {
  switch (nodeType) {
    case "project": return "bg-purple-500";
    case "team": return "bg-blue-500";
    case "system": return "bg-green-500";
    case "task": return "bg-cyan-500";
    case "issue": return "bg-red-500";
    case "metric": return "bg-yellow-500";
    case "milestone": return "bg-pink-500";
    default: return "bg-gray-500";
  }
}

export function GraphVisualization({ nodes, edges }: GraphVisualizationProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [dimensions, setDimensions] = useState({ width: 1200, height: 600 });
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set(['root']));
  const [transform, setTransform] = useState({ x: 50, y: 0, scale: 1 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });

  const groupedByType = useMemo(() => {
    return nodes.reduce((acc, node) => {
      if (!acc[node.nodeType]) acc[node.nodeType] = [];
      acc[node.nodeType].push(node);
      return acc;
    }, {} as Record<string, GraphNode[]>);
  }, [nodes]);

  const treeData = useMemo(() => {
    if (nodes.length === 0) return null;

    const typeOrder = ["project", "system", "team", "task", "issue", "metric", "milestone"];
    const sortedTypes = Object.keys(groupedByType).sort((a, b) => {
      const aIndex = typeOrder.indexOf(a);
      const bIndex = typeOrder.indexOf(b);
      return (aIndex === -1 ? 999 : aIndex) - (bIndex === -1 ? 999 : bIndex);
    });

    const projectNodes = groupedByType["project"] || [];
    const rootName = projectNodes.length > 0 ? projectNodes[0].name : "프로젝트";

    const nodeHeight = 40;
    const levelWidth = 200;
    const verticalGap = 10;

    const root: TreeNode = {
      id: 'root',
      name: rootName,
      nodeType: 'project',
      properties: projectNodes[0]?.properties || {},
      weekNumber: projectNodes[0]?.weekNumber || null,
      children: [],
      x: 0,
      y: 0,
      expanded: true,
    };

    let currentY = 0;

    sortedTypes.filter(t => t !== 'project').forEach((type) => {
      const typeNodes = groupedByType[type];
      if (!typeNodes || typeNodes.length === 0) return;

      const categoryNode: TreeNode = {
        id: `category-${type}`,
        name: getCategoryName(type),
        nodeType: type,
        properties: {},
        weekNumber: null,
        children: [],
        x: levelWidth,
        y: currentY,
        expanded: expandedNodes.has(`category-${type}`),
      };

      let childY = currentY;
      typeNodes.slice(0, 50).forEach((node) => {
        const childNode: TreeNode = {
          id: node.id,
          name: node.name,
          nodeType: node.nodeType,
          properties: node.properties,
          weekNumber: node.weekNumber,
          children: [],
          x: levelWidth * 2,
          y: childY,
          expanded: false,
        };
        categoryNode.children.push(childNode);
        childY += nodeHeight + verticalGap;
      });

      if (categoryNode.expanded && categoryNode.children.length > 0) {
        categoryNode.y = categoryNode.children[0].y + 
          ((categoryNode.children.length - 1) * (nodeHeight + verticalGap)) / 2;
      }

      root.children.push(categoryNode);
      currentY = childY + 20;
    });

    if (root.children.length > 0) {
      root.y = root.children[0].y + 
        ((root.children.length - 1) * (root.children[1]?.y - root.children[0].y || 50)) / 2;
    }

    return root;
  }, [nodes, groupedByType, expandedNodes]);

  const flattenedNodes = useMemo(() => {
    if (!treeData) return [];

    const result: TreeNode[] = [];
    const nodeHeight = 40;
    const levelWidth = 200;
    const verticalGap = 15;

    let currentY = 50;

    result.push({ ...treeData, x: 50, y: dimensions.height / 2 });

    treeData.children.forEach((category, catIdx) => {
      const isExpanded = expandedNodes.has(category.id);
      
      if (isExpanded && category.children.length > 0) {
        const childrenHeight = category.children.length * (nodeHeight + verticalGap);
        const categoryY = currentY + childrenHeight / 2 - nodeHeight / 2;
        
        result.push({ ...category, x: 50 + levelWidth, y: categoryY });

        category.children.forEach((child, childIdx) => {
          result.push({
            ...child,
            x: 50 + levelWidth * 2,
            y: currentY + childIdx * (nodeHeight + verticalGap),
          });
        });

        currentY += childrenHeight + 30;
      } else {
        result.push({ ...category, x: 50 + levelWidth, y: currentY });
        currentY += nodeHeight + verticalGap;
      }
    });

    const rootNode = result[0];
    if (result.length > 1) {
      const categories = result.filter(n => n.id.startsWith('category-'));
      if (categories.length > 0) {
        const minY = Math.min(...categories.map(c => c.y));
        const maxY = Math.max(...categories.map(c => c.y));
        rootNode.y = (minY + maxY) / 2;
      }
    }

    return result;
  }, [treeData, expandedNodes, dimensions]);

  useEffect(() => {
    const updateDimensions = () => {
      if (containerRef.current) {
        setDimensions({
          width: Math.max(containerRef.current.clientWidth, 1200),
          height: Math.max(flattenedNodes.length * 50, 500),
        });
      }
    };

    updateDimensions();
    window.addEventListener('resize', updateDimensions);
    return () => window.removeEventListener('resize', updateDimensions);
  }, [flattenedNodes.length]);

  const handleNodeClick = useCallback((node: TreeNode) => {
    if (node.id.startsWith('category-') || node.id === 'root') {
      setExpandedNodes(prev => {
        const next = new Set(prev);
        if (next.has(node.id)) {
          next.delete(node.id);
        } else {
          next.add(node.id);
        }
        return next;
      });
    } else {
      const originalNode = nodes.find(n => n.id === node.id);
      setSelectedNode(originalNode || null);
    }
  }, [nodes]);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('.mindmap-node')) return;
    setIsDragging(true);
    setDragStart({ x: e.clientX - transform.x, y: e.clientY - transform.y });
  }, [transform]);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (!isDragging) return;
    setTransform(prev => ({
      ...prev,
      x: e.clientX - dragStart.x,
      y: e.clientY - dragStart.y,
    }));
  }, [isDragging, dragStart]);

  const handleMouseUp = useCallback(() => {
    setIsDragging(false);
  }, []);

  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? 0.9 : 1.1;
    setTransform(prev => ({
      ...prev,
      scale: Math.max(0.3, Math.min(2, prev.scale * delta)),
    }));
  }, []);

  const getCurvePath = (x1: number, y1: number, x2: number, y2: number) => {
    const midX = (x1 + x2) / 2;
    return `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`;
  };

  if (nodes.length === 0) {
    return (
      <Card data-testid="card-graph">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <GitBranch className="h-5 w-5" />
            Graph RAG 노드 현황
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground text-center py-8">그래프 노드가 없습니다.</p>
        </CardContent>
      </Card>
    );
  }

  // 새창에서 마인드맵 형태로 그래프 열기
  const openGraphInNewWindow = () => {
    const graphWindow = window.open('', '_blank', 'width=1400,height=900,scrollbars=yes,resizable=yes');
    if (graphWindow) {
      const nodeData = nodes.map((node: GraphNode) => ({
        id: node.id,
        name: node.name,
        nodeType: node.nodeType,
        weekNumber: node.weekNumber,
        properties: node.properties,
      }));
      
      graphWindow.document.write(`
        <!DOCTYPE html>
        <html lang="ko">
        <head>
          <meta charset="UTF-8">
          <title>Graph RAG 마인드맵</title>
          <style>
            * { margin: 0; padding: 0; box-sizing: border-box; }
            body { 
              font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
              background: linear-gradient(135deg, #1e293b 0%, #0f172a 100%);
              color: #e2e8f0;
              height: 100vh;
              overflow: hidden;
            }
            .header { 
              position: fixed;
              top: 0;
              left: 0;
              right: 0;
              display: flex; 
              justify-content: space-between; 
              align-items: center;
              padding: 12px 20px;
              background: rgba(15, 23, 42, 0.95);
              border-bottom: 1px solid #334155;
              z-index: 100;
            }
            h1 { font-size: 1.25rem; font-weight: 600; }
            .controls { display: flex; gap: 12px; align-items: center; }
            .stats { display: flex; gap: 8px; flex-wrap: wrap; }
            .stat-badge {
              padding: 4px 10px;
              border-radius: 4px;
              font-size: 0.75rem;
              font-weight: 500;
              cursor: pointer;
              opacity: 0.7;
              transition: opacity 0.2s;
            }
            .stat-badge:hover, .stat-badge.active { opacity: 1; }
            .stat-project { background: #3b82f6; }
            .stat-metric { background: #22c55e; }
            .stat-system { background: #a855f7; }
            .stat-team { background: #f97316; }
            .stat-task { background: #06b6d4; }
            .stat-issue { background: #ef4444; }
            .stat-milestone { background: #8b5cf6; }
            .mindmap-container {
              position: absolute;
              top: 60px;
              left: 0;
              right: 0;
              bottom: 0;
              overflow: hidden;
              cursor: grab;
            }
            .mindmap-container.dragging { cursor: grabbing; }
            #mindmapSvg {
              width: 100%;
              height: 100%;
            }
            .node-group { cursor: pointer; }
            .node-group:hover .node-circle { filter: brightness(1.2); }
            .node-circle { transition: filter 0.2s; }
            .node-text { 
              font-size: 11px; 
              fill: #e2e8f0; 
              pointer-events: none;
              text-anchor: middle;
            }
            .category-text {
              font-size: 13px;
              font-weight: 600;
              fill: #fff;
              pointer-events: none;
            }
            .link { 
              stroke: #475569; 
              stroke-width: 1.5; 
              fill: none;
              opacity: 0.6;
            }
            .root-node { font-size: 16px; font-weight: bold; fill: #f8fafc; }
            .tooltip {
              position: fixed;
              background: #1e293b;
              border: 1px solid #475569;
              border-radius: 8px;
              padding: 12px;
              max-width: 300px;
              font-size: 12px;
              z-index: 1000;
              pointer-events: none;
              box-shadow: 0 10px 25px rgba(0,0,0,0.3);
              display: none;
            }
            .tooltip-title { font-weight: 600; color: #f1f5f9; margin-bottom: 6px; }
            .tooltip-type { 
              display: inline-block;
              padding: 2px 6px; 
              border-radius: 3px; 
              font-size: 10px; 
              margin-bottom: 8px;
            }
            .tooltip-props { color: #94a3b8; line-height: 1.5; }
            .tooltip-props strong { color: #60a5fa; }
            .zoom-controls {
              position: fixed;
              bottom: 20px;
              right: 20px;
              display: flex;
              flex-direction: column;
              gap: 8px;
              z-index: 100;
            }
            .zoom-btn {
              width: 36px;
              height: 36px;
              border: 1px solid #475569;
              background: #1e293b;
              color: #e2e8f0;
              border-radius: 6px;
              cursor: pointer;
              font-size: 18px;
              display: flex;
              align-items: center;
              justify-content: center;
            }
            .zoom-btn:hover { background: #334155; }
          </style>
        </head>
        <body>
          <div class="header">
            <h1>Graph RAG 마인드맵</h1>
            <div class="controls">
              <div class="stats" id="stats"></div>
            </div>
          </div>
          <div class="mindmap-container" id="container">
            <svg id="mindmapSvg"></svg>
          </div>
          <div class="tooltip" id="tooltip"></div>
          <div class="zoom-controls">
            <button class="zoom-btn" id="zoomIn">+</button>
            <button class="zoom-btn" id="zoomOut">-</button>
            <button class="zoom-btn" id="zoomReset">R</button>
          </div>
          <script>
            const nodes = ${JSON.stringify(nodeData)};
            const svg = document.getElementById('mindmapSvg');
            const container = document.getElementById('container');
            const tooltip = document.getElementById('tooltip');
            
            const typeColors = {
              project: '#3b82f6',
              metric: '#22c55e',
              system: '#a855f7',
              team: '#f97316',
              task: '#06b6d4',
              issue: '#ef4444',
              milestone: '#8b5cf6'
            };
            
            const typeNames = {
              project: '프로젝트',
              metric: '지표',
              system: '시스템',
              team: '팀',
              task: '업무',
              issue: '이슈',
              milestone: '마일스톤'
            };
            
            // 통계 표시
            const stats = {};
            nodes.forEach(n => {
              stats[n.nodeType] = (stats[n.nodeType] || 0) + 1;
            });
            document.getElementById('stats').innerHTML = Object.entries(stats)
              .map(([type, count]) => 
                '<span class="stat-badge stat-' + type + ' active" data-type="' + type + '">' + 
                (typeNames[type] || type) + ': ' + count + '</span>'
              ).join('');
            
            // 카테고리별 그룹화
            const grouped = {};
            nodes.forEach(n => {
              if (!grouped[n.nodeType]) grouped[n.nodeType] = [];
              grouped[n.nodeType].push(n);
            });
            
            // 마인드맵 레이아웃 계산
            const width = container.clientWidth;
            const height = container.clientHeight;
            const centerX = width / 2;
            const centerY = height / 2;
            
            const categories = Object.keys(grouped);
            const categoryRadius = 180;
            const nodeRadius = 120;
            
            let transform = { x: 0, y: 0, scale: 1 };
            let isDragging = false;
            let lastPos = { x: 0, y: 0 };
            
            function renderMindmap() {
              const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
              g.setAttribute('id', 'mindmapGroup');
              g.setAttribute('transform', 'translate(' + transform.x + ',' + transform.y + ') scale(' + transform.scale + ')');
              
              // 중심 노드
              const rootGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
              rootGroup.innerHTML = 
                '<circle cx="' + centerX + '" cy="' + centerY + '" r="50" fill="#1e40af" stroke="#3b82f6" stroke-width="3"/>' +
                '<text x="' + centerX + '" y="' + centerY + '" class="root-node" text-anchor="middle" dy="5">Graph RAG</text>';
              g.appendChild(rootGroup);
              
              // 카테고리와 노드 배치
              categories.forEach((cat, catIdx) => {
                const angle = (2 * Math.PI * catIdx) / categories.length - Math.PI / 2;
                const catX = centerX + Math.cos(angle) * categoryRadius;
                const catY = centerY + Math.sin(angle) * categoryRadius;
                
                // 중심에서 카테고리로 연결선
                const catLine = document.createElementNS('http://www.w3.org/2000/svg', 'path');
                catLine.setAttribute('class', 'link');
                catLine.setAttribute('d', 'M' + centerX + ',' + centerY + ' Q' + 
                  ((centerX + catX) / 2 + Math.cos(angle + Math.PI/4) * 30) + ',' + 
                  ((centerY + catY) / 2 + Math.sin(angle + Math.PI/4) * 30) + ' ' + 
                  catX + ',' + catY);
                g.appendChild(catLine);
                
                // 카테고리 노드
                const catGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
                catGroup.setAttribute('class', 'node-group');
                catGroup.innerHTML = 
                  '<circle class="node-circle" cx="' + catX + '" cy="' + catY + '" r="35" fill="' + (typeColors[cat] || '#475569') + '" stroke="' + (typeColors[cat] || '#475569') + '" stroke-width="2" opacity="0.9"/>' +
                  '<text x="' + catX + '" y="' + catY + '" class="category-text" text-anchor="middle" dy="5">' + (typeNames[cat] || cat) + '</text>';
                g.appendChild(catGroup);
                
                // 하위 노드들 (최대 8개만 표시)
                const catNodes = grouped[cat].slice(0, 8);
                const nodeAngleSpread = Math.min(Math.PI / 2, Math.PI / 4 * (catNodes.length / 4));
                
                catNodes.forEach((node, nodeIdx) => {
                  const nodeAngle = angle + (nodeIdx - (catNodes.length - 1) / 2) * (nodeAngleSpread / Math.max(catNodes.length - 1, 1));
                  const nodeX = catX + Math.cos(nodeAngle) * nodeRadius;
                  const nodeY = catY + Math.sin(nodeAngle) * nodeRadius;
                  
                  // 카테고리에서 노드로 연결선
                  const nodeLine = document.createElementNS('http://www.w3.org/2000/svg', 'path');
                  nodeLine.setAttribute('class', 'link');
                  nodeLine.setAttribute('d', 'M' + catX + ',' + catY + ' L' + nodeX + ',' + nodeY);
                  nodeLine.style.strokeWidth = '1';
                  g.appendChild(nodeLine);
                  
                  // 노드
                  const nodeGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
                  nodeGroup.setAttribute('class', 'node-group');
                  nodeGroup.setAttribute('data-node', JSON.stringify(node));
                  
                  const displayName = node.name.length > 12 ? node.name.substring(0, 12) + '...' : node.name;
                  nodeGroup.innerHTML = 
                    '<circle class="node-circle" cx="' + nodeX + '" cy="' + nodeY + '" r="22" fill="' + (typeColors[cat] || '#475569') + '" opacity="0.7" stroke="#334155" stroke-width="1"/>' +
                    '<text x="' + nodeX + '" y="' + nodeY + '" class="node-text" dy="4">' + displayName + '</text>';
                  
                  nodeGroup.addEventListener('mouseenter', showTooltip);
                  nodeGroup.addEventListener('mouseleave', hideTooltip);
                  g.appendChild(nodeGroup);
                });
                
                // 더 많은 노드가 있을 경우 표시
                if (grouped[cat].length > 8) {
                  const moreAngle = angle + Math.PI / 6;
                  const moreX = catX + Math.cos(moreAngle) * (nodeRadius + 30);
                  const moreY = catY + Math.sin(moreAngle) * (nodeRadius + 30);
                  
                  const moreGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
                  moreGroup.innerHTML = 
                    '<circle cx="' + moreX + '" cy="' + moreY + '" r="16" fill="#334155" stroke="#475569"/>' +
                    '<text x="' + moreX + '" y="' + moreY + '" class="node-text" dy="4">+' + (grouped[cat].length - 8) + '</text>';
                  g.appendChild(moreGroup);
                }
              });
              
              svg.innerHTML = '';
              svg.appendChild(g);
            }
            
            function showTooltip(e) {
              const nodeData = JSON.parse(e.currentTarget.getAttribute('data-node'));
              if (!nodeData) return;
              
              let propsHtml = '';
              if (nodeData.properties) {
                Object.entries(nodeData.properties).slice(0, 5).forEach(([k, v]) => {
                  if (v != null && typeof v !== 'object') {
                    propsHtml += '<div><strong>' + k + ':</strong> ' + v + '</div>';
                  }
                });
              }
              
              tooltip.innerHTML = 
                '<div class="tooltip-title">' + nodeData.name + '</div>' +
                '<span class="tooltip-type" style="background:' + (typeColors[nodeData.nodeType] || '#475569') + '">' + 
                  (typeNames[nodeData.nodeType] || nodeData.nodeType) + '</span>' +
                (nodeData.weekNumber ? '<div style="color:#94a3b8;font-size:11px;margin-bottom:6px">' + nodeData.weekNumber + '주차</div>' : '') +
                '<div class="tooltip-props">' + propsHtml + '</div>';
              
              tooltip.style.display = 'block';
              tooltip.style.left = (e.clientX + 15) + 'px';
              tooltip.style.top = (e.clientY + 15) + 'px';
            }
            
            function hideTooltip() {
              tooltip.style.display = 'none';
            }
            
            // 드래그 & 줌
            container.addEventListener('mousedown', (e) => {
              isDragging = true;
              lastPos = { x: e.clientX, y: e.clientY };
              container.classList.add('dragging');
            });
            
            document.addEventListener('mousemove', (e) => {
              if (!isDragging) return;
              transform.x += e.clientX - lastPos.x;
              transform.y += e.clientY - lastPos.y;
              lastPos = { x: e.clientX, y: e.clientY };
              document.getElementById('mindmapGroup').setAttribute('transform', 
                'translate(' + transform.x + ',' + transform.y + ') scale(' + transform.scale + ')');
            });
            
            document.addEventListener('mouseup', () => {
              isDragging = false;
              container.classList.remove('dragging');
            });
            
            container.addEventListener('wheel', (e) => {
              e.preventDefault();
              const delta = e.deltaY > 0 ? 0.9 : 1.1;
              transform.scale = Math.min(Math.max(transform.scale * delta, 0.3), 3);
              document.getElementById('mindmapGroup').setAttribute('transform', 
                'translate(' + transform.x + ',' + transform.y + ') scale(' + transform.scale + ')');
            });
            
            document.getElementById('zoomIn').onclick = () => {
              transform.scale = Math.min(transform.scale * 1.2, 3);
              document.getElementById('mindmapGroup').setAttribute('transform', 
                'translate(' + transform.x + ',' + transform.y + ') scale(' + transform.scale + ')');
            };
            
            document.getElementById('zoomOut').onclick = () => {
              transform.scale = Math.max(transform.scale * 0.8, 0.3);
              document.getElementById('mindmapGroup').setAttribute('transform', 
                'translate(' + transform.x + ',' + transform.y + ') scale(' + transform.scale + ')');
            };
            
            document.getElementById('zoomReset').onclick = () => {
              transform = { x: 0, y: 0, scale: 1 };
              document.getElementById('mindmapGroup').setAttribute('transform', 
                'translate(0,0) scale(1)');
            };
            
            renderMindmap();
            window.addEventListener('resize', renderMindmap);
          </script>
        </body>
        </html>
      `);
      graphWindow.document.close();
    }
  };

  return (
    <Card data-testid="card-graph">
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <GitBranch className="h-5 w-5" />
            Graph RAG 노드 현황 (마인드맵)
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={openGraphInNewWindow}
            data-testid="button-open-graph-popup"
          >
            <ExternalLink className="h-4 w-4 mr-1" />
            새창에서 보기
          </Button>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          <div className="flex gap-2 flex-wrap">
            {Object.entries(groupedByType).map(([type, typeNodes]) => (
              <Badge key={type} className={`${getNodeColorClass(type)} text-white`}>
                {getCategoryName(type)}: {typeNodes.length}
              </Badge>
            ))}
          </div>

          <div className="flex gap-4">
            <div 
              ref={containerRef}
              className="flex-1 border rounded-lg overflow-hidden bg-gradient-to-br from-slate-50 to-slate-100 dark:from-slate-900 dark:to-slate-800"
              style={{ 
                height: '550px', 
                cursor: isDragging ? 'grabbing' : 'grab',
                minWidth: 0,
              }}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onMouseLeave={handleMouseUp}
              onWheel={handleWheel}
            >
              <svg
                ref={svgRef}
                width="100%"
                height="100%"
                viewBox={`0 0 ${dimensions.width} ${dimensions.height}`}
                style={{ overflow: 'visible' }}
              >
                <g transform={`translate(${transform.x}, ${transform.y}) scale(${transform.scale})`}>
                  {flattenedNodes.map((node) => {
                    if (node.id === 'root') return null;
                    
                    const parent = node.id.startsWith('category-')
                      ? flattenedNodes.find(n => n.id === 'root')
                      : flattenedNodes.find(n => n.id === `category-${node.nodeType}`);
                    
                    if (!parent) return null;
                    
                    const isParentExpanded = expandedNodes.has(parent.id);
                    if (!node.id.startsWith('category-') && !isParentExpanded) return null;

                    return (
                      <path
                        key={`edge-${node.id}`}
                        d={getCurvePath(parent.x + 80, parent.y + 18, node.x, node.y + 18)}
                        fill="none"
                        stroke={getNodeColor(node.nodeType)}
                        strokeWidth={2}
                        opacity={0.5}
                      />
                    );
                  })}

                  {flattenedNodes.map((node) => {
                    const isCategory = node.id.startsWith('category-') || node.id === 'root';
                    const isExpanded = expandedNodes.has(node.id);
                    const hasChildren = isCategory && (node.id === 'root' ? treeData?.children.length : 
                      treeData?.children.find(c => c.id === node.id)?.children.length);

                    if (!node.id.startsWith('category-') && node.id !== 'root') {
                      const parentId = `category-${node.nodeType}`;
                      if (!expandedNodes.has(parentId)) return null;
                    }

                    const nodeWidth = Math.min(Math.max(node.name.length * 8 + 40, 100), 180);

                    return (
                      <g
                        key={node.id}
                        className="mindmap-node"
                        style={{ cursor: 'pointer' }}
                        onClick={() => handleNodeClick(node)}
                      >
                        <rect
                          x={node.x}
                          y={node.y}
                          width={nodeWidth}
                          height={36}
                          rx={18}
                          fill={getNodeBgColor(node.nodeType)}
                          stroke={getNodeColor(node.nodeType)}
                          strokeWidth={2}
                        />
                        
                        {isCategory && hasChildren && (
                          <circle
                            cx={node.x}
                            cy={node.y + 18}
                            r={10}
                            fill={getNodeColor(node.nodeType)}
                          />
                        )}
                        {isCategory && hasChildren && (
                          <text
                            x={node.x}
                            y={node.y + 22}
                            textAnchor="middle"
                            fill="white"
                            fontSize={12}
                            fontWeight="bold"
                          >
                            {isExpanded ? '−' : '+'}
                          </text>
                        )}

                        <text
                          x={node.x + (isCategory && hasChildren ? 20 : 10)}
                          y={node.y + 23}
                          fill={node.id === 'root' ? '#6b21a8' : '#374151'}
                          fontSize={node.id === 'root' ? 13 : 12}
                          fontWeight={isCategory ? 600 : 400}
                        >
                          {node.name.length > 18 ? node.name.substring(0, 18) + '...' : node.name}
                        </text>

                        {node.weekNumber && !isCategory && (
                          <text
                            x={node.x + nodeWidth + 5}
                            y={node.y + 23}
                            className="fill-foreground"
                            fontSize={10}
                          >
                            {node.weekNumber}주차
                          </text>
                        )}
                      </g>
                    );
                  })}
                </g>
              </svg>
            </div>

            {selectedNode && (
              <div 
                className="w-80 border rounded-lg p-4 bg-card overflow-y-auto"
                style={{ maxHeight: '550px' }}
              >
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-semibold text-lg">노드 상세 정보</h3>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setSelectedNode(null)}
                    data-testid="button-close-detail"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>

                <div className="space-y-4">
                  <div>
                    <Badge className={`${getNodeColorClass(selectedNode.nodeType)} text-white mb-2`}>
                      {getCategoryName(selectedNode.nodeType)}
                    </Badge>
                    <h4 className="font-medium text-base">{selectedNode.name}</h4>
                  </div>

                  {selectedNode.weekNumber && (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Calendar className="h-4 w-4" />
                      <span>{selectedNode.weekNumber}주차</span>
                    </div>
                  )}

                  {selectedNode.nodeType === 'team' && selectedNode.properties.tasks && (
                    <div className="space-y-3">
                      <div className="bg-blue-50 dark:bg-blue-950 rounded-lg p-3 border border-blue-200 dark:border-blue-800">
                        <h5 className="text-sm font-medium text-blue-700 dark:text-blue-300 mb-2">
                          금주 업무 ({selectedNode.properties.taskCount || 0}건)
                        </h5>
                        <ul className="space-y-1">
                          {(selectedNode.properties.tasks as string[] || []).map((task: string, i: number) => (
                            <li key={i} className="text-xs text-muted-foreground flex items-start gap-1">
                              <CheckCircle className="h-3 w-3 mt-0.5 text-green-500 flex-shrink-0" />
                              <span>{task}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                      
                      <div className="bg-purple-50 dark:bg-purple-950 rounded-lg p-3 border border-purple-200 dark:border-purple-800">
                        <h5 className="text-sm font-medium text-purple-700 dark:text-purple-300 mb-2">
                          차주 계획 ({selectedNode.properties.nextPlanCount || 0}건)
                        </h5>
                        <ul className="space-y-1">
                          {(selectedNode.properties.nextWeekPlan as string[] || []).map((plan: string, i: number) => (
                            <li key={i} className="text-xs text-muted-foreground flex items-start gap-1">
                              <Clock className="h-3 w-3 mt-0.5 text-purple-500 flex-shrink-0" />
                              <span>{plan}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                      
                      {selectedNode.properties.issues && (selectedNode.properties.issues as string[]).length > 0 && (
                        <div className="bg-orange-50 dark:bg-orange-950 rounded-lg p-3 border border-orange-200 dark:border-orange-800">
                          <h5 className="text-sm font-medium text-orange-700 dark:text-orange-300 mb-2">
                            이슈 ({selectedNode.properties.issueCount || 0}건)
                          </h5>
                          <ul className="space-y-1">
                            {(selectedNode.properties.issues as string[]).map((issue: string, i: number) => (
                              <li key={i} className="text-xs text-muted-foreground flex items-start gap-1">
                                <AlertCircle className="h-3 w-3 mt-0.5 text-orange-500 flex-shrink-0" />
                                <span>{issue}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}

                  {selectedNode.nodeType !== 'team' && Object.keys(selectedNode.properties).length > 0 && (
                    <div className="space-y-2">
                      <h5 className="text-sm font-medium text-muted-foreground">공정 정보</h5>
                      <div className="space-y-1">
                        {Object.entries(selectedNode.properties).map(([key, value]) => {
                          if (Array.isArray(value)) return null;
                          const koreanKey = getPropertyLabel(key);
                          const formattedValue = formatPropertyValue(key, value);
                          return (
                            <div key={key} className="flex justify-between text-sm py-1 border-b border-border/50">
                              <span className="text-muted-foreground">{koreanKey}</span>
                              <span className="font-medium text-right max-w-[150px] truncate">
                                {formattedValue}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {edges.filter(e => e.sourceNodeId === selectedNode.id || e.targetNodeId === selectedNode.id).length > 0 && (
                    <div className="space-y-2">
                      <h5 className="text-sm font-medium text-muted-foreground">연결</h5>
                      <div className="space-y-1">
                        {edges
                          .filter(e => e.sourceNodeId === selectedNode.id || e.targetNodeId === selectedNode.id)
                          .slice(0, 5)
                          .map((edge, idx) => {
                            const isSource = edge.sourceNodeId === selectedNode.id;
                            const relatedId = isSource ? edge.targetNodeId : edge.sourceNodeId;
                            const relatedNode = nodes.find(n => n.id === relatedId);
                            return (
                              <div key={idx} className="text-sm py-1 border-b border-border/50">
                                <div className="flex items-center gap-1">
                                  <ChevronRight className="h-3 w-3 text-muted-foreground" />
                                  <span className="text-muted-foreground">{edge.relationshipType}</span>
                                </div>
                                <span className="ml-4 font-medium">
                                  {relatedNode?.name || relatedId.substring(0, 8)}
                                </span>
                              </div>
                            );
                          })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="text-xs text-muted-foreground text-center">
            마우스 드래그로 이동, 휠로 확대/축소, 카테고리 클릭으로 확장/축소, 노드 클릭으로 상세 정보 확인
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
