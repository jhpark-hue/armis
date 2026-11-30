import { 
  CheckCircle, Clock, AlertTriangle, TrendingUp, Calendar, 
  Target, Zap, Users, FileText, ArrowRight, BarChart3
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

interface ProgressItem {
  label: string;
  current: number;
  target: number;
  unit?: string;
}

interface GaugeData {
  value: number;
  label: string;
  description?: string;
}

interface TaskItem {
  title: string;
  status: "completed" | "in_progress" | "planned";
  progress?: number;
}

interface IssueItem {
  title: string;
  severity: "high" | "medium" | "low";
  action?: string;
}

interface ManpowerChange {
  name: string;
  team: string;
  action: 'join' | 'leave';
  date: string;
}

interface ManpowerData {
  planned: number;
  actual: number;
  changes: ManpowerChange[];
}

interface InfographicSection {
  type: "gauge" | "progress" | "tasks" | "issues" | "stats" | "timeline" | "text" | "manpower";
  title: string;
  icon?: string;
  data: GaugeData | ProgressItem[] | TaskItem[] | IssueItem[] | { key: string; value: string | number }[] | string | ManpowerData;
}

interface WeeklyInfographicProps {
  weekNumber: number;
  projectName: string;
  date?: string;
  subtitle?: string;
  sections: InfographicSection[];
  primaryColor?: string;
  isMonthlyMode?: boolean;
}

// YYMM 코드를 "YY년 MM월" 형식으로 변환하는 헬퍼 함수
function formatYearMonth(yearMonth: number): string {
  const yy = Math.floor(yearMonth / 100);
  const mm = yearMonth % 100;
  return `${yy}년${mm}월`;
}

const iconMap: Record<string, React.ElementType> = {
  target: Target,
  zap: Zap,
  users: Users,
  file: FileText,
  chart: BarChart3,
  calendar: Calendar,
  trending: TrendingUp,
  check: CheckCircle,
  clock: Clock,
  alert: AlertTriangle,
};

function GaugeChart({ value, label, description, testId }: GaugeData & { testId?: string }) {
  const percentage = Math.min(100, Math.max(0, value));
  const circumference = 2 * Math.PI * 45;
  const strokeDashoffset = circumference - (percentage / 100) * circumference;
  
  const getColorClass = (val: number) => {
    if (val >= 80) return "text-green-600 dark:text-green-400";
    if (val >= 50) return "text-blue-600 dark:text-blue-400";
    if (val >= 30) return "text-amber-600 dark:text-amber-400";
    return "text-red-600 dark:text-red-400";
  };

  const getStrokeColor = (val: number) => {
    if (val >= 80) return "stroke-green-500 dark:stroke-green-400";
    if (val >= 50) return "stroke-blue-500 dark:stroke-blue-400";
    if (val >= 30) return "stroke-amber-500 dark:stroke-amber-400";
    return "stroke-red-500 dark:stroke-red-400";
  };

  return (
    <div className="flex flex-col items-center" data-testid={testId || "gauge-chart"}>
      <div className="relative w-32 h-32">
        <svg className="w-full h-full transform -rotate-90" viewBox="0 0 100 100">
          <circle
            cx="50"
            cy="50"
            r="45"
            fill="none"
            stroke="currentColor"
            strokeWidth="8"
            className="text-muted/20"
          />
          <circle
            cx="50"
            cy="50"
            r="45"
            fill="none"
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            className={getStrokeColor(percentage)}
            style={{ transition: "stroke-dashoffset 0.5s ease-in-out" }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className={`text-2xl font-bold ${getColorClass(percentage)}`} data-testid="text-gauge-value">
            {percentage.toFixed(1)}%
          </span>
          <span className="text-xs text-muted-foreground">{label}</span>
        </div>
      </div>
      {description && (
        <p className="text-xs text-muted-foreground mt-2 text-center max-w-[150px]">
          {description}
        </p>
      )}
    </div>
  );
}

function ProgressBar({ item, index }: { item: ProgressItem; index: number }) {
  const percentage = item.target > 0 ? (item.current / item.target) * 100 : 0;
  const displayPercentage = Math.min(100, percentage);
  
  const getBarColorClass = (val: number) => {
    if (val >= 80) return "bg-green-500 dark:bg-green-400";
    if (val >= 50) return "bg-blue-500 dark:bg-blue-400";
    if (val >= 30) return "bg-amber-500 dark:bg-amber-400";
    return "bg-red-500 dark:bg-red-400";
  };

  return (
    <div className="space-y-1" data-testid={`progress-item-${index}`}>
      <div className="flex justify-between text-sm">
        <span className="font-medium truncate max-w-[60%]">{item.label}</span>
        <span className="text-muted-foreground">
          {item.current}{item.unit || ""} / {item.target}{item.unit || ""} ({displayPercentage.toFixed(1)}%)
        </span>
      </div>
      <div className="h-2 bg-muted/30 rounded-full overflow-hidden">
        <div
          className={`h-full ${getBarColorClass(displayPercentage)} rounded-full transition-all duration-500`}
          style={{ width: `${displayPercentage}%` }}
        />
      </div>
    </div>
  );
}

function TaskList({ tasks }: { tasks: TaskItem[] }) {
  const getStatusIcon = (status: TaskItem["status"]) => {
    switch (status) {
      case "completed":
        return <CheckCircle className="h-4 w-4 text-green-600 dark:text-green-400" />;
      case "in_progress":
        return <Clock className="h-4 w-4 text-blue-600 dark:text-blue-400" />;
      case "planned":
        return <Target className="h-4 w-4 text-muted-foreground" />;
    }
  };

  const getStatusBadge = (status: TaskItem["status"]) => {
    switch (status) {
      case "completed":
        return <Badge variant="secondary">완료</Badge>;
      case "in_progress":
        return <Badge variant="default">진행중</Badge>;
      case "planned":
        return <Badge variant="outline">예정</Badge>;
    }
  };

  return (
    <div className="space-y-2" data-testid="task-list">
      {tasks.map((task, idx) => (
        <div key={idx} className="flex items-center gap-2 p-2 bg-muted/20 rounded-md" data-testid={`task-item-${idx}`}>
          {getStatusIcon(task.status)}
          <span className="flex-1 text-sm truncate">{task.title}</span>
          {getStatusBadge(task.status)}
          {task.progress !== undefined && (
            <span className="text-xs text-muted-foreground">{task.progress}%</span>
          )}
        </div>
      ))}
    </div>
  );
}

function IssueList({ issues }: { issues: IssueItem[] }) {
  const getSeverityBadge = (severity: IssueItem["severity"]) => {
    switch (severity) {
      case "high":
        return <Badge variant="destructive">긴급</Badge>;
      case "medium":
        return <Badge variant="secondary">보통</Badge>;
      case "low":
        return <Badge variant="outline">낮음</Badge>;
    }
  };

  return (
    <div className="space-y-2" data-testid="issue-list">
      {issues.map((issue, idx) => (
        <div 
          key={idx} 
          className="p-2 rounded-md bg-muted/30"
          data-testid={`issue-item-${idx}`}
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className={`h-4 w-4 mt-0.5 ${
              issue.severity === "high" ? "text-destructive" : 
              issue.severity === "medium" ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground"
            }`} />
            <div className="flex-1">
              <div className="flex items-center gap-2">
                <p className="text-sm font-medium flex-1">{issue.title}</p>
                {getSeverityBadge(issue.severity)}
              </div>
              {issue.action && (
                <p className="text-xs text-muted-foreground mt-1">
                  <ArrowRight className="h-3 w-3 inline mr-1" />
                  {issue.action}
                </p>
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function StatsList({ stats }: { stats: { key: string; value: string | number }[] }) {
  return (
    <div className="grid grid-cols-2 gap-3" data-testid="stats-list">
      {stats.map((stat, idx) => (
        <div key={idx} className="text-center p-3 bg-muted/20 rounded-lg" data-testid={`stat-item-${idx}`}>
          <div className="text-xl font-bold text-foreground">{stat.value}</div>
          <div className="text-xs text-muted-foreground">{stat.key}</div>
        </div>
      ))}
    </div>
  );
}

function ManpowerSection({ data }: { data: ManpowerData }) {
  const { planned, actual, changes } = data;
  const diff = actual - planned;
  const diffText = diff > 0 ? `+${diff}` : diff === 0 ? '±0' : `${diff}`;
  const diffColor = diff >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400';
  
  return (
    <div className="space-y-3" data-testid="manpower-section">
      {(planned > 0 || actual > 0) && (
        <div className="flex items-center justify-between p-3 bg-muted/20 rounded-lg" data-testid="manpower-stats">
          <div className="flex items-center gap-4">
            <div className="text-center">
              <div className="text-lg font-bold text-foreground">{planned}</div>
              <div className="text-xs text-muted-foreground">계획</div>
            </div>
            <ArrowRight className="h-4 w-4 text-muted-foreground" />
            <div className="text-center">
              <div className="text-lg font-bold text-foreground">{actual}</div>
              <div className="text-xs text-muted-foreground">실제</div>
            </div>
          </div>
          <Badge variant={diff >= 0 ? "default" : "destructive"} className="ml-2">
            {diffText}명
          </Badge>
        </div>
      )}
      
      {changes.length > 0 && (
        <div className="space-y-2" data-testid="manpower-changes">
          <div className="text-xs font-medium text-muted-foreground mb-1">인력 변동</div>
          {changes.slice(0, 4).map((change, idx) => (
            <div 
              key={idx} 
              className="flex items-center justify-between text-sm p-2 rounded bg-muted/10"
              data-testid={`manpower-change-${idx}`}
            >
              <div className="flex items-center gap-2">
                <Badge 
                  variant={change.action === 'join' ? 'default' : 'secondary'}
                  className="text-xs"
                >
                  {change.action === 'join' ? '투입' : '철수'}
                </Badge>
                <span className="font-medium">{change.name}</span>
                {change.team && (
                  <span className="text-muted-foreground text-xs">({change.team})</span>
                )}
              </div>
              <span className="text-xs text-muted-foreground">{change.date}</span>
            </div>
          ))}
        </div>
      )}
      
      {planned === 0 && actual === 0 && changes.length === 0 && (
        <p className="text-sm text-muted-foreground">인력 정보가 없습니다.</p>
      )}
    </div>
  );
}

function SectionContent({ section, sectionIndex }: { section: InfographicSection; sectionIndex: number }) {
  const IconComponent = section.icon ? iconMap[section.icon] || Target : Target;

  const renderContent = () => {
    switch (section.type) {
      case "gauge":
        return <GaugeChart {...(section.data as GaugeData)} testId={`section-${sectionIndex}-gauge`} />;
      case "progress":
        return (
          <div className="space-y-3">
            {(section.data as ProgressItem[]).map((item, idx) => (
              <ProgressBar key={idx} item={item} index={idx} />
            ))}
          </div>
        );
      case "tasks":
        return <TaskList tasks={section.data as TaskItem[]} />;
      case "issues":
        return <IssueList issues={section.data as IssueItem[]} />;
      case "stats":
        return <StatsList stats={section.data as { key: string; value: string | number }[]} />;
      case "text":
        return <p className="text-sm text-muted-foreground">{section.data as string}</p>;
      case "timeline":
        return (
          <div className="space-y-2" data-testid="timeline-list">
            {(section.data as { key: string; value: string }[]).map((item, idx) => (
              <div key={idx} className="flex items-center gap-2" data-testid={`timeline-item-${idx}`}>
                <div className="w-2 h-2 rounded-full bg-muted-foreground" />
                <span className="text-sm font-medium">{item.key}:</span>
                <span className="text-sm text-muted-foreground">{item.value}</span>
              </div>
            ))}
          </div>
        );
      case "manpower":
        return <ManpowerSection data={section.data as ManpowerData} />;
      default:
        return null;
    }
  };

  return (
    <div className="h-full" data-testid={`infographic-section-${sectionIndex}`}>
      <div className="flex items-center gap-2 mb-3">
        <IconComponent className="h-4 w-4 text-muted-foreground" data-testid={`section-icon-${sectionIndex}`} />
        <h3 className="font-semibold text-sm" data-testid={`section-title-${sectionIndex}`}>{section.title}</h3>
      </div>
      {renderContent()}
    </div>
  );
}

export function WeeklyInfographic({
  weekNumber,
  projectName,
  date,
  subtitle,
  sections,
  primaryColor = "from-cyan-600 to-blue-700",
  isMonthlyMode = false,
}: WeeklyInfographicProps) {
  const gridCols = sections.length <= 2 ? "grid-cols-1 md:grid-cols-2" :
                   sections.length === 3 ? "grid-cols-1 md:grid-cols-3" :
                   "grid-cols-1 md:grid-cols-2 lg:grid-cols-3";

  // 월간 모드면 년월, 주간 모드면 주차로 표시
  const periodLabel = isMonthlyMode ? formatYearMonth(weekNumber) : `${weekNumber}주차`;

  return (
    <Card 
      className="overflow-hidden"
      data-testid="weekly-infographic"
    >
      <div className={`bg-gradient-to-r ${primaryColor} p-6 text-white`}>
        <div className="flex items-center justify-between mb-2">
          <Badge variant="secondary" className="bg-white/20 text-white border-0" data-testid="badge-week-number">
            {periodLabel}
          </Badge>
          {date && (
            <span className="text-sm text-white/80" data-testid="text-infographic-date">{date}</span>
          )}
        </div>
        <h1 className="text-xl md:text-2xl font-bold mb-1" data-testid="text-infographic-title">
          {projectName}
        </h1>
        {subtitle && (
          <p className="text-sm text-white/80">{subtitle}</p>
        )}
      </div>
      
      <CardContent className="p-4">
        <div className={`grid ${gridCols} gap-4`}>
          {sections.map((section, idx) => (
            <div key={idx} className="h-full" data-testid={`section-wrapper-${idx}`}>
              <SectionContent section={section} sectionIndex={idx} />
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

export function generateInfographicFromReport(report: any): WeeklyInfographicProps | null {
  if (!report) return null;

  const sections: InfographicSection[] = [];

  if (report.overallProgress !== undefined) {
    sections.push({
      type: "gauge",
      title: "종합 공정률",
      icon: "target",
      data: {
        value: report.overallProgress,
        label: "달성률",
        description: `계획 대비 ${report.planProgress || 100}% 수준으로 진행 중`
      }
    });
  }

  if (report.systemProgress && Array.isArray(report.systemProgress)) {
    sections.push({
      type: "progress",
      title: "시스템별 진척도",
      icon: "chart",
      data: report.systemProgress.map((sys: any) => ({
        label: sys.name,
        current: sys.current || 0,
        target: sys.target || 100,
        unit: "%"
      }))
    });
  }

  if (report.teamReports && Array.isArray(report.teamReports)) {
    const allTasks: TaskItem[] = [];
    report.teamReports.forEach((team: any) => {
      if (team.tasks && Array.isArray(team.tasks)) {
        team.tasks.slice(0, 2).forEach((task: string) => {
          allTasks.push({
            title: `[${team.teamName}] ${task}`,
            status: "in_progress"
          });
        });
      }
    });
    
    if (allTasks.length > 0) {
      sections.push({
        type: "tasks",
        title: "금주 주요 업무",
        icon: "check",
        data: allTasks.slice(0, 6)
      });
    }
  }

  if (report.issues && Array.isArray(report.issues) && report.issues.length > 0) {
    sections.push({
      type: "issues",
      title: "주요 이슈",
      icon: "alert",
      data: report.issues.slice(0, 4).map((issue: any) => ({
        title: typeof issue === "string" ? issue : issue.title || issue.description,
        severity: issue.severity || "medium",
        action: issue.action || issue.resolution
      }))
    });
  }

  if (report.teamReports && Array.isArray(report.teamReports)) {
    const stats: { key: string; value: string | number }[] = [
      { key: "참여 팀", value: `${report.teamReports.length}팀` },
      { key: "업무 항목", value: report.teamReports.reduce((sum: number, t: any) => sum + (t.tasks?.length || 0), 0) },
    ];
    
    if (report.issues) {
      stats.push({ key: "이슈", value: report.issues.length });
    }
    
    if (report.nextWeekPlan) {
      stats.push({ key: "차주 계획", value: Array.isArray(report.nextWeekPlan) ? report.nextWeekPlan.length : 1 });
    }

    if (stats.length >= 2) {
      sections.push({
        type: "stats",
        title: "주간 현황 요약",
        icon: "trending",
        data: stats
      });
    }
  }

  if (sections.length === 0) {
    sections.push({
      type: "text",
      title: "주간 보고",
      icon: "file",
      data: "주간 보고 데이터를 분석 중입니다. 문서에서 추출된 상세 정보가 없습니다."
    });
  }

  return {
    weekNumber: report.weekNumber || 1,
    projectName: report.projectName || "주간 현황 리포트",
    date: report.date || new Date().toLocaleDateString("ko-KR"),
    subtitle: report.subtitle || `${report.weekNumber || 1}주차 진행 현황을 담고 있습니다.`,
    sections
  };
}

export type { InfographicSection, WeeklyInfographicProps, GaugeData, ProgressItem, TaskItem, IssueItem };
