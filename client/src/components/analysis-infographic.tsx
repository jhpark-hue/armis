import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { 
  TrendingUp, Calendar, Users, AlertTriangle, 
  CheckCircle, Target, Cpu, Bot, ChevronRight,
  Building2, Clipboard, Monitor, Shield, Wrench,
  Ticket, Smartphone, Clock, FileText, Layers,
  MapPin, Briefcase, ClipboardList
} from "lucide-react";

interface SystemProgressItem {
  name: string;
  rate: number;
  target?: number;
  stage?: string;
}

interface TeamInfo {
  totalCount: number;
  description: string;
  teams?: string[];
}

interface IssueAlert {
  title: string;
  description: string;
  action?: string;
}

interface KeySystemInfo {
  name: string;
  rate: number;
  details?: string;
}

interface MilestoneInfo {
  title: string;
  description: string;
}

export interface AnalysisInfographicData {
  projectName: string;
  currentWeek: number;
  totalWeeks: number;
  reportDate?: string;
  overallProgress: {
    actual: number;
    planned: number;
    description?: string;
  };
  milestone?: MilestoneInfo;
  systemProgress: SystemProgressItem[];
  teamInfo?: TeamInfo;
  issueAlert?: IssueAlert;
  keySystem?: KeySystemInfo;
}

interface AnalysisInfographicProps {
  data: AnalysisInfographicData;
}

const systemIcons: Record<string, typeof Monitor> = {
  "역무지원": Clipboard,
  "안전관리시스템": Shield,
  "시설물관리시스템": Wrench,
  "예약발매": Ticket,
  "키오스크": Monitor,
  "모바일": Smartphone,
  default: Cpu,
};

export function AnalysisInfographic({ data }: AnalysisInfographicProps) {
  const {
    projectName,
    currentWeek,
    totalWeeks,
    reportDate,
    overallProgress,
    milestone,
    systemProgress,
    teamInfo,
    issueAlert,
    keySystem,
  } = data;

  const clamp = (val: number) => Math.min(100, Math.max(0, val || 0));
  const actualClamped = clamp(overallProgress.actual);
  const plannedClamped = clamp(overallProgress.planned);
  const achievementRate = plannedClamped > 0 
    ? ((actualClamped / plannedClamped) * 100).toFixed(1) 
    : "0";

  const circumference = 2 * Math.PI * 42;
  const strokeDashoffset = circumference - (actualClamped / 100) * circumference;

  const getProgressColor = (rate: number) => {
    if (rate >= 80) return "bg-green-500";
    if (rate >= 60) return "bg-blue-500";
    if (rate >= 40) return "bg-amber-500";
    return "bg-red-500";
  };

  const getProgressBgColor = (rate: number) => {
    if (rate >= 80) return "bg-green-100 dark:bg-green-900/30";
    if (rate >= 60) return "bg-blue-100 dark:bg-blue-900/30";
    if (rate >= 40) return "bg-amber-100 dark:bg-amber-900/30";
    return "bg-red-100 dark:bg-red-900/30";
  };

  return (
    <Card className="overflow-hidden shadow-xl border-0" data-testid="analysis-infographic">
      <div className="bg-gradient-to-r from-sky-100 via-blue-50 to-sky-100 dark:from-slate-800 dark:via-slate-900 dark:to-slate-800">
        <div className="bg-gradient-to-r from-blue-600 to-blue-800 text-white p-4 text-center">
          <h1 className="text-xl md:text-2xl font-bold tracking-wide" data-testid="text-project-title">
            {projectName} ({currentWeek}/{totalWeeks}주차)
          </h1>
        </div>

        <div className="p-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="space-y-4">
              {milestone && (
                <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
                  <div className="flex items-start gap-3">
                    <div className="p-2 bg-blue-100 dark:bg-blue-900/30 rounded-lg">
                      <MapPin className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                    </div>
                    <div>
                      <h3 className="font-bold text-blue-700 dark:text-blue-400" data-testid="text-milestone-title">
                        {milestone.title}
                      </h3>
                      <p className="text-sm text-muted-foreground mt-1" data-testid="text-milestone-desc">
                        {milestone.description}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {teamInfo && (
                <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
                  <div className="flex items-center gap-4">
                    <div className="flex -space-x-2">
                      <div className="w-10 h-10 rounded-full bg-blue-500 flex items-center justify-center text-white border-2 border-white">
                        <Users className="w-5 h-5" />
                      </div>
                      <div className="w-10 h-10 rounded-full bg-green-500 flex items-center justify-center text-white border-2 border-white">
                        <Briefcase className="w-5 h-5" />
                      </div>
                      <div className="w-10 h-10 rounded-full bg-purple-500 flex items-center justify-center text-white border-2 border-white">
                        <ClipboardList className="w-5 h-5" />
                      </div>
                    </div>
                    <div>
                      <div className="font-bold text-lg" data-testid="text-team-count">
                        총 <span className="text-blue-600 dark:text-blue-400">{teamInfo.totalCount}명</span>의 전문 인력 상주
                      </div>
                      <p className="text-xs text-muted-foreground" data-testid="text-team-desc">
                        {teamInfo.description}
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-col items-center justify-center">
              <div className="relative">
                <svg className="w-48 h-48 transform -rotate-90" viewBox="0 0 100 100">
                  <circle
                    cx="50"
                    cy="50"
                    r="42"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="8"
                    className="text-slate-200 dark:text-slate-700"
                  />
                  <circle
                    cx="50"
                    cy="50"
                    r="42"
                    fill="none"
                    strokeWidth="8"
                    strokeLinecap="round"
                    className="text-blue-600 dark:text-blue-500 transition-all duration-1000"
                    style={{
                      strokeDasharray: circumference,
                      strokeDashoffset: strokeDashoffset,
                      stroke: "currentColor",
                    }}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-4xl font-bold text-blue-700 dark:text-blue-400" data-testid="text-overall-progress">
                    {actualClamped.toFixed(1)}%
                  </span>
                </div>
              </div>
              <div className="mt-4 text-center max-w-xs">
                <p className="text-sm text-muted-foreground" data-testid="text-progress-desc">
                  {overallProgress.description || `계획 대비 ${achievementRate}%의 높은 실적 달성률을 보이며 안정적으로 진행 중입니다.`}
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
                <div className="flex items-center gap-2 mb-4">
                  <div className="p-2 bg-green-100 dark:bg-green-900/30 rounded-lg">
                    <Layers className="w-5 h-5 text-green-600 dark:text-green-400" />
                  </div>
                  <h3 className="font-bold text-green-700 dark:text-green-400">
                    시스템별 구현 현황
                  </h3>
                </div>
                <div className="space-y-3">
                  {systemProgress.map((system, idx) => {
                    const IconComp = systemIcons[system.name] || systemIcons.default;
                    const rate = clamp(system.rate);
                    
                    return (
                      <div key={idx} className="space-y-1" data-testid={`system-progress-${idx}`}>
                        <div className="flex items-center justify-between text-sm">
                          <div className="flex items-center gap-2">
                            <IconComp className="w-4 h-4 text-muted-foreground" />
                            <span className="font-medium">{system.name}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className={`font-bold ${rate >= 60 ? 'text-green-600' : 'text-amber-600'}`}>
                              {rate.toFixed(1)}%
                            </span>
                            {system.stage && (
                              <Badge variant="outline" className="text-xs">
                                {system.stage}
                              </Badge>
                            )}
                          </div>
                        </div>
                        <div className={`h-2 rounded-full ${getProgressBgColor(rate)}`}>
                          <div 
                            className={`h-full rounded-full transition-all duration-500 ${getProgressColor(rate)}`}
                            style={{ width: `${rate}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-6">
            {issueAlert && (
              <div className="bg-amber-50 dark:bg-amber-900/20 rounded-xl p-4 border border-amber-200 dark:border-amber-800">
                <div className="flex items-start gap-3">
                  <div className="p-2 bg-amber-100 dark:bg-amber-900/40 rounded-lg flex-shrink-0">
                    <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                  </div>
                  <div>
                    <h4 className="font-bold text-amber-700 dark:text-amber-400" data-testid="text-issue-title">
                      {issueAlert.title}
                    </h4>
                    <p className="text-sm text-amber-600 dark:text-amber-300 mt-1" data-testid="text-issue-desc">
                      {issueAlert.description}
                    </p>
                    {issueAlert.action && (
                      <p className="text-xs text-amber-500 mt-2 flex items-center gap-1">
                        <ChevronRight className="w-3 h-3" />
                        {issueAlert.action}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )}

            {keySystem && (
              <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="p-2 bg-blue-100 dark:bg-blue-900/30 rounded-lg">
                      <Ticket className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                    </div>
                    <div>
                      <h4 className="font-bold" data-testid="text-key-system-name">
                        {keySystem.name} 공정률
                      </h4>
                      {keySystem.details && (
                        <p className="text-xs text-muted-foreground mt-1">
                          {keySystem.details}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-3xl font-bold text-blue-600 dark:text-blue-400" data-testid="text-key-system-rate">
                      {clamp(keySystem.rate).toFixed(1)}%
                    </div>
                    <div className="w-32 h-2 bg-slate-200 dark:bg-slate-700 rounded-full mt-2">
                      <div 
                        className="h-full bg-blue-500 rounded-full transition-all duration-500"
                        style={{ width: `${clamp(keySystem.rate)}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {reportDate && (
            <div className="mt-4 text-right">
              <span className="text-xs text-muted-foreground flex items-center justify-end gap-1">
                <Clock className="w-3 h-3" />
                {reportDate} 기준
              </span>
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}

export function transformToAnalysisData(
  projectName: string,
  weekNumber: number,
  totalWeeks: number,
  overallProgress: { actual: number; planned: number },
  systemProgress: { name: string; rate: number; target?: number }[],
  teamCount?: number,
  mainIssues?: string[],
  keyMilestones?: string[]
): AnalysisInfographicData {
  const achievementRate = overallProgress.planned > 0 
    ? ((overallProgress.actual / overallProgress.planned) * 100)
    : 0;

  return {
    projectName,
    currentWeek: weekNumber,
    totalWeeks,
    overallProgress: {
      actual: overallProgress.actual,
      planned: overallProgress.planned,
      description: achievementRate >= 95 
        ? `계획 대비 ${achievementRate.toFixed(1)}%의 높은 실적 달성률을 보이며 안정적으로 진행 중입니다.`
        : achievementRate >= 80
        ? `계획 대비 ${achievementRate.toFixed(1)}%의 달성률로 양호하게 진행 중입니다.`
        : `계획 대비 ${achievementRate.toFixed(1)}%로 일부 지연이 있으나 만회 중입니다.`,
    },
    milestone: keyMilestones && keyMilestones.length > 0 ? {
      title: "주요 마일스톤",
      description: keyMilestones[0],
    } : undefined,
    systemProgress: systemProgress.map(s => ({
      name: s.name,
      rate: s.rate,
      stage: s.rate >= 80 ? "완료 단계" : s.rate >= 50 ? "구현 단계" : "개발 단계",
    })),
    teamInfo: teamCount ? {
      totalCount: teamCount,
      description: "PMO, 개발팀, 기술 및 지원팀 등 대규모 인력이 투입되었습니다.",
    } : undefined,
    issueAlert: mainIssues && mainIssues.length > 0 ? {
      title: "주요 이슈 및 대책",
      description: mainIssues[0],
      action: mainIssues.length > 1 ? `외 ${mainIssues.length - 1}건의 이슈 관리 중` : undefined,
    } : undefined,
    keySystem: systemProgress.length > 0 ? {
      name: systemProgress[0].name,
      rate: systemProgress[0].rate,
      details: `${systemProgress[0].name} 구현 작업이 본격화되었습니다.`,
    } : undefined,
  };
}
