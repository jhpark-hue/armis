import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { 
  TrendingUp, Calendar, Users, AlertTriangle, 
  CheckCircle, Target, Cpu, Bot, ChevronRight
} from "lucide-react";

interface SystemProgress {
  name: string;
  rate: number;
  target?: number;
}

interface TeamReport {
  teamName: string;
  tasks: string[];
  issues?: string[];
  nextWeekPlan?: string[];
}

interface QuarterlyData {
  weekRange: string;
  projectName: string;
  reportDate?: string;
  overallProgress: {
    actual: number;
    planned: number;
  };
  systemProgress: SystemProgress[];
  keyMilestones: string[];
  teamHighlights: { team: string; highlight: string }[];
  mainIssues: string[];
  nextPlanItems: string[];
  teamCount: number;
  taskCount: number;
  issueCount: number;
  teamReports?: TeamReport[];
}

interface QuarterlyInfographicProps {
  data: QuarterlyData;
  variant?: "primary" | "secondary";
}

export function QuarterlyInfographic({ data, variant = "primary" }: QuarterlyInfographicProps) {
  const {
    weekRange,
    projectName,
    reportDate,
    overallProgress,
    systemProgress,
    keyMilestones,
    teamHighlights,
    mainIssues,
    nextPlanItems,
    teamReports = [],
  } = data;

  const clamp = (val: number) => Math.min(100, Math.max(0, val || 0));
  const actualClamped = clamp(overallProgress.actual);
  const plannedClamped = clamp(overallProgress.planned);
  const achievementRate = plannedClamped > 0 ? ((actualClamped / plannedClamped) * 100).toFixed(1) : "0";

  const headerGradient = variant === "primary" 
    ? "from-cyan-500 via-blue-600 to-blue-700"
    : "from-slate-600 via-slate-700 to-slate-800";

  return (
    <Card className="overflow-hidden shadow-lg" data-testid={`quarterly-infographic-${weekRange}`}>
      <div className={`bg-gradient-to-r ${headerGradient} p-6 text-white relative overflow-hidden`}>
        <div className="absolute top-0 right-0 w-64 h-64 bg-white/5 rounded-full -translate-y-1/2 translate-x-1/4" />
        <div className="absolute bottom-0 left-0 w-32 h-32 bg-white/5 rounded-full translate-y-1/2 -translate-x-1/4" />
        
        <div className="relative z-10">
          <div className="flex items-center justify-between mb-2">
            <h1 className="text-2xl md:text-3xl font-bold" data-testid={`text-project-name-${weekRange}`}>
              {projectName}
            </h1>
            <Badge variant="secondary" className="bg-white/20 text-white border-0 text-lg px-4 py-1" data-testid={`badge-week-range-${weekRange}`}>
              {weekRange} 현황 리포트
            </Badge>
          </div>
          <p className="text-white/80 text-sm mt-2" data-testid="text-report-subtitle">
            {reportDate || "최신 데이터 기준"} | 프로젝트 진행 현황을 담고 있습니다.
          </p>
        </div>
      </div>

      <div className="p-6 bg-gradient-to-br from-slate-50 to-slate-100 dark:from-slate-900 dark:to-slate-800">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-6">
            <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
              <div className="flex items-center gap-2 mb-4">
                <Target className="h-5 w-5 text-blue-600" />
                <h3 className="font-semibold text-lg">프로젝트 전체 공정 및 현황</h3>
              </div>
              
              <div className="flex items-center gap-6">
                <div className="relative w-32 h-32 flex-shrink-0">
                  <svg className="w-full h-full transform -rotate-90" viewBox="0 0 100 100">
                    <circle cx="50" cy="50" r="40" fill="none" stroke="#e5e7eb" strokeWidth="10" />
                    <circle
                      cx="50" cy="50" r="40"
                      fill="none"
                      stroke="#3b82f6"
                      strokeWidth="10"
                      strokeLinecap="round"
                      strokeDasharray={`${actualClamped * 2.51} 251`}
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-3xl font-bold text-blue-600" data-testid={`text-actual-progress-${weekRange}`}>{actualClamped.toFixed(1)}%</span>
                    <span className="text-xs text-muted-foreground">달성</span>
                  </div>
                </div>
                
                <div className="flex-1 space-y-3">
                  <div className="flex items-center justify-between p-3 bg-blue-50 dark:bg-blue-950 rounded-lg" data-testid={`box-overall-rate-${weekRange}`}>
                    <span className="text-sm font-medium">종합 실적 공정률</span>
                    <span className="text-xl font-bold text-blue-600" data-testid={`text-overall-rate-${weekRange}`}>{actualClamped.toFixed(1)}%</span>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    계획({plannedClamped.toFixed(1)}%) 대비 <span className="font-semibold text-blue-600">{achievementRate}%</span>의 달성률을 보이며 정상 진행 중입니다.
                  </p>
                </div>
              </div>
              
              {keyMilestones.length > 0 && (
                <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-700">
                  <h4 className="text-sm font-medium text-muted-foreground mb-2">핵심 마일스톤</h4>
                  <div className="flex flex-wrap gap-2">
                    {keyMilestones.slice(0, 3).map((milestone, idx) => (
                      <Badge key={idx} variant="secondary" className="bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300">
                        {milestone}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
              <div className="flex items-center gap-2 mb-4">
                <Calendar className="h-5 w-5 text-green-600" />
                <h3 className="font-semibold text-lg" data-testid={`title-system-progress-${weekRange}`}>시스템별 진척 현황</h3>
              </div>
              
              <div className="space-y-3">
                {systemProgress.slice(0, 4).map((sys, idx) => {
                  const rate = clamp(sys.rate);
                  const target = clamp(sys.target || 100);
                  return (
                    <div key={idx} className="flex items-center gap-3" data-testid={`system-progress-${idx}`}>
                      <div className="w-28 text-sm font-medium truncate flex-shrink-0">{sys.name}</div>
                      <div className="flex-1 h-6 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden relative">
                        <div 
                          className="h-full bg-gradient-to-r from-blue-500 to-cyan-500 rounded-full transition-all"
                          style={{ width: `${rate}%` }}
                        />
                        <span className="absolute inset-0 flex items-center justify-center text-xs font-medium">
                          {rate.toFixed(1)}%
                        </span>
                      </div>
                      <span className="text-xs text-muted-foreground w-16 text-right">목표 {target}%</span>
                    </div>
                  );
                })}
                {systemProgress.length === 0 && (
                  <p className="text-sm text-muted-foreground text-center py-2">시스템 데이터 없음</p>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-6">
            <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
              <div className="flex items-center gap-2 mb-4">
                <Cpu className="h-5 w-5 text-purple-600" />
                <h3 className="font-semibold text-lg" data-testid={`title-highlights-${weekRange}`}>주요 진행 사항</h3>
              </div>
              
              <div className="space-y-3">
                {teamHighlights.slice(0, 4).map((item, idx) => (
                  <div key={idx} className="flex items-start gap-2 p-3 bg-purple-50 dark:bg-purple-950/50 rounded-lg" data-testid={`highlight-item-${weekRange}-${idx}`}>
                    <CheckCircle className="h-4 w-4 text-green-500 mt-0.5 flex-shrink-0" />
                    <div>
                      <span className="text-xs text-purple-600 dark:text-purple-400 font-medium">{item.team}</span>
                      <p className="text-sm text-foreground">{item.highlight}</p>
                    </div>
                  </div>
                ))}
                {teamHighlights.length === 0 && (
                  <p className="text-sm text-muted-foreground text-center py-2">진행 사항 데이터 없음</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
                <div className="flex items-center gap-2 mb-3">
                  <AlertTriangle className="h-5 w-5 text-orange-500" />
                  <h3 className="font-semibold">리스크 및 이슈</h3>
                </div>
                <div className="space-y-2">
                  {mainIssues.slice(0, 3).map((issue, idx) => (
                    <div key={idx} className="flex items-start gap-2 text-sm">
                      <ChevronRight className="h-4 w-4 text-orange-500 mt-0.5 flex-shrink-0" />
                      <span className="text-muted-foreground line-clamp-2">{issue}</span>
                    </div>
                  ))}
                  {mainIssues.length === 0 && (
                    <p className="text-sm text-muted-foreground">이슈 없음</p>
                  )}
                </div>
              </div>

              <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
                <div className="flex items-center gap-2 mb-3">
                  <Bot className="h-5 w-5 text-cyan-500" />
                  <h3 className="font-semibold">향후 계획</h3>
                </div>
                <div className="space-y-2">
                  {nextPlanItems.slice(0, 3).map((plan, idx) => (
                    <div key={idx} className="flex items-start gap-2 text-sm">
                      <TrendingUp className="h-4 w-4 text-cyan-500 mt-0.5 flex-shrink-0" />
                      <span className="text-muted-foreground line-clamp-2">{plan}</span>
                    </div>
                  ))}
                  {nextPlanItems.length === 0 && (
                    <p className="text-sm text-muted-foreground">계획 데이터 없음</p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {teamReports.length > 0 && (
          <div className="mt-6 bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
            <div className="flex items-center gap-2 mb-4">
              <Users className="h-5 w-5 text-indigo-600" />
              <h3 className="font-semibold text-lg" data-testid={`title-team-reports-${weekRange}`}>팀별 업무 현황</h3>
              <Badge variant="secondary" className="ml-auto">{teamReports.length}개 팀</Badge>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {teamReports.slice(0, 6).map((team, idx) => (
                <div 
                  key={idx} 
                  className="bg-slate-50 dark:bg-slate-900 rounded-lg p-4 border border-slate-200 dark:border-slate-700"
                  data-testid={`team-report-${weekRange}-${idx}`}
                >
                  <div className="flex items-center gap-2 mb-3">
                    <div className="w-8 h-8 rounded-full bg-indigo-100 dark:bg-indigo-900 flex items-center justify-center">
                      <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400">{idx + 1}</span>
                    </div>
                    <h4 className="font-medium text-sm truncate" data-testid={`team-name-${weekRange}-${idx}`}>{team.teamName}</h4>
                  </div>
                  
                  {team.tasks && team.tasks.length > 0 && (
                    <div className="mb-2">
                      <span className="text-xs font-medium text-green-600 dark:text-green-400">진행 업무</span>
                      <ul className="mt-1 space-y-1">
                        {team.tasks.slice(0, 3).map((task, tIdx) => (
                          <li key={tIdx} className="text-xs text-muted-foreground flex items-start gap-1">
                            <CheckCircle className="h-3 w-3 text-green-500 mt-0.5 flex-shrink-0" />
                            <span className="line-clamp-2">{task}</span>
                          </li>
                        ))}
                        {team.tasks.length > 3 && (
                          <li className="text-xs text-muted-foreground">... 외 {team.tasks.length - 3}건</li>
                        )}
                      </ul>
                    </div>
                  )}
                  
                  {team.issues && team.issues.length > 0 && (
                    <div className="mb-2">
                      <span className="text-xs font-medium text-orange-600 dark:text-orange-400">이슈</span>
                      <ul className="mt-1 space-y-1">
                        {team.issues.slice(0, 2).map((issue, iIdx) => (
                          <li key={iIdx} className="text-xs text-muted-foreground flex items-start gap-1">
                            <AlertTriangle className="h-3 w-3 text-orange-500 mt-0.5 flex-shrink-0" />
                            <span className="line-clamp-2">{issue}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  
                  {team.nextWeekPlan && team.nextWeekPlan.length > 0 && (
                    <div>
                      <span className="text-xs font-medium text-cyan-600 dark:text-cyan-400">차주 계획</span>
                      <ul className="mt-1 space-y-1">
                        {team.nextWeekPlan.slice(0, 2).map((plan, pIdx) => (
                          <li key={pIdx} className="text-xs text-muted-foreground flex items-start gap-1">
                            <TrendingUp className="h-3 w-3 text-cyan-500 mt-0.5 flex-shrink-0" />
                            <span className="line-clamp-2">{plan}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ))}
            </div>
            
            {teamReports.length > 6 && (
              <div className="mt-3 text-center text-sm text-muted-foreground">
                ... 외 {teamReports.length - 6}개 팀 데이터
              </div>
            )}
          </div>
        )}

        <div className="mt-6 pt-4 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between">
          <div className="flex items-center gap-4 flex-wrap">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm text-muted-foreground">참여 팀: <span className="font-medium text-foreground">{data.teamCount}팀</span></span>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm text-muted-foreground">업무 항목: <span className="font-medium text-foreground">{data.taskCount}건</span></span>
            </div>
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm text-muted-foreground">이슈: <span className="font-medium text-foreground">{data.issueCount}건</span></span>
            </div>
          </div>
          <span className="text-xs text-muted-foreground">AI 빅데이터 플랫폼</span>
        </div>
      </div>
    </Card>
  );
}

export function aggregateWeeklyToQuarterly(
  documents: any[],
  startWeek: number,
  endWeek: number,
  projectName: string
): QuarterlyData | null {
  const filteredDocs = documents.filter(doc => {
    const weekNum = doc.weekNumber || 0;
    return weekNum >= startWeek && weekNum <= endWeek && doc.structuredData;
  });

  if (filteredDocs.length === 0) return null;

  const sortedDocs = filteredDocs.sort((a, b) => (b.weekNumber || 0) - (a.weekNumber || 0));
  const latestDoc = sortedDocs[0];
  const latestData = latestDoc.structuredData as any;

  let totalActual = 0;
  let totalPlanned = 0;
  let docCount = 0;
  const systemMap = new Map<string, { total: number; count: number }>();
  const allTasks: string[] = [];
  const allIssues: string[] = [];
  const allNextPlans: string[] = [];
  const teamHighlights: { team: string; highlight: string }[] = [];
  const teamSet = new Set<string>();
  const teamReportsMap = new Map<string, TeamReport>();

  filteredDocs.forEach(doc => {
    const data = doc.structuredData as any;
    if (!data) return;

    if (data.overallProgress) {
      const actual = typeof data.overallProgress === 'number' 
        ? data.overallProgress 
        : (data.overallProgress.actual || 0);
      const planned = typeof data.overallProgress === 'number' 
        ? 100 
        : (data.overallProgress.planned || 100);
      totalActual += actual;
      totalPlanned += planned;
      docCount++;
    }

    if (data.systemProgress && Array.isArray(data.systemProgress)) {
      data.systemProgress.forEach((sys: any) => {
        const name = sys.name || "시스템";
        const rate = sys.rate || sys.current || 0;
        const existing = systemMap.get(name) || { total: 0, count: 0 };
        systemMap.set(name, { total: existing.total + rate, count: existing.count + 1 });
      });
    }

    if (data.teamReports && Array.isArray(data.teamReports)) {
      data.teamReports.forEach((team: any) => {
        const teamName = team.teamName || "팀";
        teamSet.add(teamName);
        
        const existingTeam = teamReportsMap.get(teamName) || {
          teamName,
          tasks: [] as string[],
          issues: [] as string[],
          nextWeekPlan: [] as string[]
        };
        
        if (team.tasks && Array.isArray(team.tasks)) {
          team.tasks.forEach((task: string) => {
            allTasks.push(task);
            if (existingTeam.tasks) existingTeam.tasks.push(task);
            if (teamHighlights.length < 6) {
              teamHighlights.push({ team: teamName, highlight: task });
            }
          });
        }
        
        if (team.issues && Array.isArray(team.issues)) {
          team.issues.forEach((issue: string) => {
            allIssues.push(issue);
            if (existingTeam.issues) existingTeam.issues.push(issue);
          });
        }
        
        if (team.nextWeekPlan && Array.isArray(team.nextWeekPlan)) {
          team.nextWeekPlan.forEach((plan: string) => {
            allNextPlans.push(plan);
            if (existingTeam.nextWeekPlan) existingTeam.nextWeekPlan.push(plan);
          });
        }
        
        teamReportsMap.set(teamName, existingTeam);
      });
    }

    if (data.issues && Array.isArray(data.issues)) {
      data.issues.forEach((issue: any) => {
        const issueText = typeof issue === 'string' ? issue : (issue.title || issue.description || "");
        if (issueText) allIssues.push(issueText);
      });
    }
  });

  const avgActual = docCount > 0 ? totalActual / docCount : 0;
  const avgPlanned = docCount > 0 ? totalPlanned / docCount : 100;

  const systemProgress: SystemProgress[] = [];
  systemMap.forEach((value, name) => {
    systemProgress.push({
      name,
      rate: value.count > 0 ? value.total / value.count : 0,
      target: 100
    });
  });

  if (systemProgress.length === 0 && latestData?.systemProgress) {
    latestData.systemProgress.forEach((sys: any) => {
      systemProgress.push({
        name: sys.name || "시스템",
        rate: sys.rate || sys.current || 0,
        target: 100
      });
    });
  }

  const keyMilestones: string[] = [];
  if (latestData?.milestones && Array.isArray(latestData.milestones)) {
    latestData.milestones.slice(0, 3).forEach((m: any) => {
      keyMilestones.push(typeof m === 'string' ? m : (m.title || m.name || ""));
    });
  }

  const teamReportsArray: TeamReport[] = Array.from(teamReportsMap.values()).map(team => ({
    teamName: team.teamName,
    tasks: [...new Set(team.tasks)].slice(0, 5),
    issues: [...new Set(team.issues)].slice(0, 3),
    nextWeekPlan: [...new Set(team.nextWeekPlan)].slice(0, 3)
  }));

  return {
    weekRange: `${startWeek}~${endWeek}주차`,
    projectName,
    reportDate: latestDoc.createdAt ? new Date(latestDoc.createdAt).toLocaleDateString("ko-KR") : undefined,
    overallProgress: {
      actual: avgActual,
      planned: avgPlanned
    },
    systemProgress: systemProgress.slice(0, 6),
    keyMilestones,
    teamHighlights: teamHighlights.slice(0, 4),
    mainIssues: [...new Set(allIssues)].slice(0, 5),
    nextPlanItems: [...new Set(allNextPlans)].slice(0, 5),
    teamCount: teamSet.size,
    taskCount: allTasks.length,
    issueCount: allIssues.length,
    teamReports: teamReportsArray
  };
}

export type { QuarterlyData, QuarterlyInfographicProps };
