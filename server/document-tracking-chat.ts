/**
 * 문서 추적관리 - 채팅 연동 모듈
 * 사용자 질문에서 주차 범위 변경사항 조회 의도를 감지하고 처리합니다.
 */

import { storage } from "./storage";
import { compareWeeklyReports, WeeklyReportData } from "./document-tracking-parser";
import { MultiAgentResearchCoordinator, getMultiAgentCoordinator, type MultiAgentResearchResult } from "./multi-agent-research";

export interface DocumentTrackingIntent {
  type: "week_range_changes" | "document_comparison" | "progress_trend" | "issue_summary" | "prediction" | "team_status" | "general_status";
  fromWeek?: number;
  toWeek?: number;
  documentIds?: string[];
  categoryId?: string;
  teamName?: string;
}

/**
 * 사용자 메시지에서 문서 추적 관련 의도를 감지합니다.
 */
export function detectDocumentTrackingIntent(message: string): DocumentTrackingIntent | null {
  const normalized = message.toLowerCase().replace(/\s+/g, " ").trim();
  
  // 주차 범위 변경사항 조회 패턴
  const weekRangePatterns = [
    /(\d+)\s*주차(?:에서|부터|~|-)?\s*(\d+)\s*주차(?:까지)?\s*(변경|차이|비교|변화)/,
    /(변경|차이|비교|변화).*?(\d+)\s*주차(?:에서|부터)?\s*(\d+)\s*주차/,
    /(\d+)\s*~\s*(\d+)\s*주차\s*(변경|차이|비교|변화)/,
    /(\d+)\s*주차\s*(?:와|과)\s*(\d+)\s*주차\s*(비교|차이)/,
  ];
  
  for (const pattern of weekRangePatterns) {
    const match = message.match(pattern);
    if (match) {
      let fromWeek: number, toWeek: number;
      
      if (match[1] && match[2] && !isNaN(parseInt(match[1])) && !isNaN(parseInt(match[2]))) {
        fromWeek = parseInt(match[1]);
        toWeek = parseInt(match[2]);
        if (fromWeek > toWeek) [fromWeek, toWeek] = [toWeek, fromWeek];
        
        return {
          type: "week_range_changes",
          fromWeek,
          toWeek,
        };
      }
      
      if (match[2] && match[3] && !isNaN(parseInt(match[2])) && !isNaN(parseInt(match[3]))) {
        fromWeek = parseInt(match[2]);
        toWeek = parseInt(match[3]);
        if (fromWeek > toWeek) [fromWeek, toWeek] = [toWeek, fromWeek];
        
        return {
          type: "week_range_changes",
          fromWeek,
          toWeek,
        };
      }
    }
  }
  
  // 진척률 추이 조회 패턴
  const progressPatterns = [
    /진척률?\s*(추이|변화|현황)/,
    /공정률?\s*(추이|변화|현황)/,
    /(\d+)\s*주차.*진척|공정/,
  ];
  
  for (const pattern of progressPatterns) {
    if (pattern.test(normalized)) {
      const weekMatch = message.match(/(\d+)\s*주차.*?(\d+)\s*주차/);
      if (weekMatch) {
        return {
          type: "progress_trend",
          fromWeek: parseInt(weekMatch[1]),
          toWeek: parseInt(weekMatch[2]),
        };
      }
      return { type: "progress_trend" };
    }
  }
  
  // 이슈 요약 패턴
  const issuePatterns = [
    /이슈\s*(요약|정리|현황)/,
    /(\d+)\s*주차.*이슈/,
    /문제점\s*(요약|정리)/,
  ];
  
  for (const pattern of issuePatterns) {
    if (pattern.test(normalized)) {
      const weekMatch = message.match(/(\d+)\s*주차.*?(\d+)\s*주차/);
      if (weekMatch) {
        return {
          type: "issue_summary",
          fromWeek: parseInt(weekMatch[1]),
          toWeek: parseInt(weekMatch[2]),
        };
      }
      return { type: "issue_summary" };
    }
  }
  
  // 예측 패턴
  const predictionPatterns = [
    /향후\s*(\d+)\s*주?\s*(예측|예상|전망)/,
    /다음\s*주\s*(예측|예상|이슈)/,
    /앞으로\s*(예측|예상|전망)/,
  ];
  
  for (const pattern of predictionPatterns) {
    if (pattern.test(normalized)) {
      return { type: "prediction" };
    }
  }
  
  // 팀별 현황 패턴
  const teamStatusPatterns = [
    /(.+팀)\s*(현황|진행|업무|상황)/,
    /(현황|진행|업무|상황).*?(.+팀)/,
  ];
  
  for (const pattern of teamStatusPatterns) {
    const match = message.match(pattern);
    if (match) {
      const teamName = match[1]?.includes('팀') ? match[1] : match[2];
      if (teamName) {
        return { type: "team_status", teamName };
      }
    }
  }
  
  // 일반 현황 패턴 (주간보고, 프로젝트 현황 등)
  const generalStatusPatterns = [
    /주간\s*보고\s*(현황|요약|조회|내용|확인)/,
    /월간\s*보고\s*(현황|요약|조회|내용|확인)/,
    /프로젝트\s*(현황|요약|상황|진척)/,
    /전체\s*(현황|요약|진척|공정)/,
    /최근\s*(보고|현황|진척|공정)/,
    /(현황|상황|진척)\s*어떻게/,
    /(\d+)\s*주차\s*(보고|현황|요약)/,
  ];
  
  for (const pattern of generalStatusPatterns) {
    if (pattern.test(normalized)) {
      const weekMatch = message.match(/(\d+)\s*주차/);
      if (weekMatch) {
        const week = parseInt(weekMatch[1]);
        return { type: "general_status", fromWeek: week, toWeek: week };
      }
      return { type: "general_status" };
    }
  }
  
  return null;
}

/**
 * 주차 범위 변경사항을 조회하고 요약 텍스트를 생성합니다.
 */
export async function getWeekRangeChanges(
  fromWeek: number,
  toWeek: number,
  categoryId?: string
): Promise<{
  summary: string;
  details: string;
  progressTrend: Array<{ weekNumber: number; planned: number; actual: number }>;
  changesByWeek: Array<{ weekNumber: number; changes: any[] }>;
}> {
  const documents = await storage.getTrackedDocumentsByWeekRange(fromWeek, toWeek, categoryId);
  documents.sort((a, b) => (a.weekNumber || 0) - (b.weekNumber || 0));
  
  if (documents.length === 0) {
    return {
      summary: `${fromWeek}주차부터 ${toWeek}주차까지 등록된 문서가 없습니다.`,
      details: "",
      progressTrend: [],
      changesByWeek: [],
    };
  }
  
  const changesByWeek: Array<{ weekNumber: number; changes: any[] }> = [];
  
  for (let i = 1; i < documents.length; i++) {
    const prevDoc = documents[i - 1];
    const currDoc = documents[i];
    
    if (prevDoc.structuredData && currDoc.structuredData) {
      const changes = compareWeeklyReports(
        prevDoc.structuredData as WeeklyReportData,
        currDoc.structuredData as WeeklyReportData
      );
      
      changesByWeek.push({
        weekNumber: currDoc.weekNumber || 0,
        changes,
      });
    }
  }
  
  // 진척률 추이
  const progressTrend = documents.map(doc => {
    const data = doc.structuredData as WeeklyReportData | null;
    return {
      weekNumber: doc.weekNumber || 0,
      planned: data?.overallProgress?.planned || 0,
      actual: data?.overallProgress?.actual || 0,
    };
  });
  
  // 요약 텍스트 생성
  const totalChanges = changesByWeek.reduce((sum, w) => sum + w.changes.length, 0);
  const highPriorityChanges = changesByWeek.flatMap(w => 
    w.changes.filter(c => c.significance === "high" || c.significance === "critical")
  );
  
  let summary = `## ${fromWeek}주차 ~ ${toWeek}주차 변경사항 요약\n\n`;
  summary += `- 분석 대상 문서: ${documents.length}개\n`;
  summary += `- 총 변경사항: ${totalChanges}건\n`;
  
  if (progressTrend.length >= 2) {
    const first = progressTrend[0];
    const last = progressTrend[progressTrend.length - 1];
    const delta = last.actual - first.actual;
    summary += `- 공정률 변화: ${first.actual.toFixed(1)}% → ${last.actual.toFixed(1)}% (${delta >= 0 ? "+" : ""}${delta.toFixed(1)}%)\n`;
  }
  
  if (highPriorityChanges.length > 0) {
    summary += `\n### 주요 변경사항 (High Priority)\n`;
    for (const change of highPriorityChanges.slice(0, 5)) {
      summary += `- ${change.entityName}: ${change.previousValue} → ${change.currentValue}\n`;
    }
  }
  
  // 상세 내용
  let details = "";
  for (const week of changesByWeek) {
    if (week.changes.length > 0) {
      details += `\n### ${week.weekNumber}주차 변경사항\n`;
      for (const change of week.changes) {
        const badge = change.significance === "critical" ? "🔴" :
                      change.significance === "high" ? "🟠" :
                      change.significance === "medium" ? "🟡" : "🟢";
        details += `${badge} ${change.entityName}: ${change.previousValue} → ${change.currentValue}\n`;
      }
    }
  }
  
  return {
    summary,
    details,
    progressTrend,
    changesByWeek,
  };
}

/**
 * 진척률 추이를 조회합니다.
 */
export async function getProgressTrend(
  fromWeek?: number,
  toWeek?: number
): Promise<{
  summary: string;
  trend: Array<{ weekNumber: number; planned: number; actual: number; gap: number }>;
}> {
  let documents;
  
  if (fromWeek && toWeek) {
    documents = await storage.getTrackedDocumentsByWeekRange(fromWeek, toWeek);
  } else {
    documents = await storage.getTrackedDocuments();
  }
  
  documents.sort((a, b) => (a.weekNumber || 0) - (b.weekNumber || 0));
  
  const trend = documents
    .filter(doc => doc.structuredData && doc.weekNumber)
    .map(doc => {
      const data = doc.structuredData as WeeklyReportData;
      const planned = data?.overallProgress?.planned || 0;
      const actual = data?.overallProgress?.actual || 0;
      return {
        weekNumber: doc.weekNumber!,
        planned,
        actual,
        gap: actual - planned,
      };
    });
  
  let summary = "## 공정률 추이\n\n";
  
  if (trend.length === 0) {
    summary += "등록된 진척률 데이터가 없습니다.";
  } else {
    summary += "| 주차 | 계획 | 실적 | 차이 |\n";
    summary += "|------|------|------|------|\n";
    for (const t of trend) {
      const gapStr = t.gap >= 0 ? `+${t.gap.toFixed(1)}` : t.gap.toFixed(1);
      summary += `| ${t.weekNumber}주차 | ${t.planned.toFixed(1)}% | ${t.actual.toFixed(1)}% | ${gapStr}% |\n`;
    }
    
    // 추세 분석
    if (trend.length >= 3) {
      const recentGaps = trend.slice(-3).map(t => t.gap);
      const avgGap = recentGaps.reduce((a, b) => a + b, 0) / recentGaps.length;
      
      summary += "\n### 추세 분석\n";
      if (avgGap > 1) {
        summary += "- 최근 3주간 계획 대비 실적이 양호합니다.\n";
      } else if (avgGap < -1) {
        summary += "- 최근 3주간 계획 대비 지연되고 있습니다. 주의가 필요합니다.\n";
      } else {
        summary += "- 계획 대비 실적이 정상 범위 내에 있습니다.\n";
      }
    }
  }
  
  return { summary, trend };
}

/**
 * 이슈 요약을 생성합니다.
 */
export async function getIssueSummary(
  fromWeek?: number,
  toWeek?: number
): Promise<{
  summary: string;
  issues: Array<{ weekNumber: number; issue: string }>;
}> {
  let documents;
  
  if (fromWeek && toWeek) {
    documents = await storage.getTrackedDocumentsByWeekRange(fromWeek, toWeek);
  } else {
    documents = await storage.getTrackedDocuments();
  }
  
  const allIssues: Array<{ weekNumber: number; issue: string }> = [];
  
  for (const doc of documents) {
    if (doc.structuredData && doc.weekNumber) {
      const data = doc.structuredData as WeeklyReportData;
      for (const issue of data.issues || []) {
        allIssues.push({ weekNumber: doc.weekNumber, issue });
      }
    }
  }
  
  let summary = "## 이슈 현황 요약\n\n";
  
  if (allIssues.length === 0) {
    summary += "등록된 이슈가 없습니다.";
  } else {
    summary += `총 ${allIssues.length}건의 이슈가 확인되었습니다.\n\n`;
    
    const groupedByWeek = new Map<number, string[]>();
    for (const item of allIssues) {
      if (!groupedByWeek.has(item.weekNumber)) {
        groupedByWeek.set(item.weekNumber, []);
      }
      groupedByWeek.get(item.weekNumber)!.push(item.issue);
    }
    
    const sortedWeeks = Array.from(groupedByWeek.keys()).sort((a, b) => b - a);
    for (const week of sortedWeeks.slice(0, 5)) {
      const issues = groupedByWeek.get(week)!;
      summary += `### ${week}주차\n`;
      for (const issue of issues.slice(0, 3)) {
        summary += `- ${issue}\n`;
      }
    }
  }
  
  return { summary, issues: allIssues };
}

/**
 * LLM 기반 향후 이슈 예측을 수행합니다.
 */
export async function predictFutureIssues(
  weeksAhead: number = 3
): Promise<{
  summary: string;
  predictions: Array<{
    weekNumber: number;
    predictedIssues: string[];
    confidence: "low" | "medium" | "high";
    rationale: string;
  }>;
  progressForecast: Array<{
    weekNumber: number;
    predictedActual: number;
    predictedPlanned: number;
  }>;
}> {
  const documents = await storage.getTrackedDocuments();
  documents.sort((a, b) => (a.weekNumber || 0) - (b.weekNumber || 0));
  
  if (documents.length < 3) {
    return {
      summary: "예측을 위해 최소 3개 이상의 주간보고 데이터가 필요합니다.",
      predictions: [],
      progressForecast: [],
    };
  }
  
  // 최근 데이터 수집
  const recentDocs = documents.slice(-5);
  const lastWeek = recentDocs[recentDocs.length - 1].weekNumber || 0;
  
  // 진척률 추세 분석 (선형 회귀)
  const progressData = recentDocs
    .filter(d => d.structuredData && d.weekNumber)
    .map(d => {
      const data = d.structuredData as WeeklyReportData;
      return {
        week: d.weekNumber!,
        actual: data?.overallProgress?.actual || 0,
        planned: data?.overallProgress?.planned || 0,
      };
    });
  
  // 간단한 선형 회귀로 예측
  const n = progressData.length;
  if (n < 2) {
    return {
      summary: "예측을 위한 충분한 진척률 데이터가 없습니다.",
      predictions: [],
      progressForecast: [],
    };
  }
  
  const sumX = progressData.reduce((s, d) => s + d.week, 0);
  const sumY = progressData.reduce((s, d) => s + d.actual, 0);
  const sumXY = progressData.reduce((s, d) => s + d.week * d.actual, 0);
  const sumX2 = progressData.reduce((s, d) => s + d.week * d.week, 0);
  
  const slope = (n * sumXY - sumX * sumY) / (n * sumX2 - sumX * sumX);
  const intercept = (sumY - slope * sumX) / n;
  
  // 향후 주차 예측
  const progressForecast: Array<{
    weekNumber: number;
    predictedActual: number;
    predictedPlanned: number;
  }> = [];
  
  for (let i = 1; i <= weeksAhead; i++) {
    const predictedWeek = lastWeek + i;
    const predictedActual = Math.min(100, Math.max(0, intercept + slope * predictedWeek));
    const lastPlanned = progressData[progressData.length - 1].planned;
    const planSlope = (progressData[progressData.length - 1].planned - progressData[0].planned) / 
                      (progressData[progressData.length - 1].week - progressData[0].week);
    const predictedPlanned = Math.min(100, lastPlanned + planSlope * i);
    
    progressForecast.push({
      weekNumber: predictedWeek,
      predictedActual: Math.round(predictedActual * 10) / 10,
      predictedPlanned: Math.round(predictedPlanned * 10) / 10,
    });
  }
  
  // 이슈 패턴 분석
  const allIssues: string[] = [];
  const allRisks: string[] = [];
  
  for (const doc of recentDocs) {
    if (doc.structuredData) {
      const data = doc.structuredData as WeeklyReportData;
      allIssues.push(...(data.issues || []));
      allRisks.push(...(data.risks || []));
    }
  }
  
  // 키워드 기반 예측 (간단한 휴리스틱)
  const issueKeywords = new Map<string, number>();
  for (const issue of allIssues) {
    const words = issue.split(/\s+/).filter(w => w.length > 2);
    for (const word of words) {
      issueKeywords.set(word, (issueKeywords.get(word) || 0) + 1);
    }
  }
  
  const commonKeywords = Array.from(issueKeywords.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([word]) => word);
  
  // 예측 생성
  const predictions: Array<{
    weekNumber: number;
    predictedIssues: string[];
    confidence: "low" | "medium" | "high";
    rationale: string;
  }> = [];
  
  const gap = progressForecast[0]?.predictedActual - progressForecast[0]?.predictedPlanned;
  const isDelayed = gap < -2;
  
  for (let i = 0; i < weeksAhead; i++) {
    const predictedWeek = lastWeek + i + 1;
    const predictedIssues: string[] = [];
    
    if (isDelayed) {
      predictedIssues.push("공정률 지연 지속 우려");
      if (commonKeywords.length > 0) {
        predictedIssues.push(`${commonKeywords[0]} 관련 이슈 재발 가능`);
      }
    }
    
    if (allRisks.length > 0) {
      predictedIssues.push(`리스크 항목 모니터링 필요: ${allRisks[0].substring(0, 30)}...`);
    }
    
    predictions.push({
      weekNumber: predictedWeek,
      predictedIssues: predictedIssues.slice(0, 3),
      confidence: i === 0 ? "medium" : i === 1 ? "low" : "low",
      rationale: `최근 ${recentDocs.length}주 데이터 기반 분석`,
    });
  }
  
  // 요약 생성
  let summary = `## 향후 ${weeksAhead}주 예측 분석\n\n`;
  summary += `### 공정률 전망\n`;
  
  for (const forecast of progressForecast) {
    const gap = forecast.predictedActual - forecast.predictedPlanned;
    const status = gap >= 0 ? "정상" : gap > -2 ? "주의" : "위험";
    summary += `- ${forecast.weekNumber}주차: 예상 ${forecast.predictedActual.toFixed(1)}% (${status})\n`;
  }
  
  summary += `\n### 예상 이슈\n`;
  for (const pred of predictions) {
    if (pred.predictedIssues.length > 0) {
      summary += `\n**${pred.weekNumber}주차** (신뢰도: ${pred.confidence})\n`;
      for (const issue of pred.predictedIssues) {
        summary += `- ${issue}\n`;
      }
    }
  }
  
  return {
    summary,
    predictions,
    progressForecast,
  };
}

/**
 * 팀별 현황을 조회합니다.
 */
export async function getTeamStatus(
  teamName: string
): Promise<{
  summary: string;
  teamData: {
    weekNumber: number;
    tasks: string[];
    issues: string[];
    nextWeekPlan: string[];
  }[];
}> {
  const documents = await storage.getTrackedDocuments();
  documents.sort((a, b) => (b.weekNumber || 0) - (a.weekNumber || 0));
  
  const teamData: {
    weekNumber: number;
    tasks: string[];
    issues: string[];
    nextWeekPlan: string[];
  }[] = [];
  
  for (const doc of documents.slice(0, 10)) {
    if (doc.structuredData && doc.weekNumber) {
      const data = doc.structuredData as WeeklyReportData;
      if (data.teamReports && Array.isArray(data.teamReports)) {
        const matchingTeam = data.teamReports.find(t => 
          t.teamName.toLowerCase().includes(teamName.toLowerCase()) ||
          teamName.toLowerCase().includes(t.teamName.toLowerCase())
        );
        
        if (matchingTeam) {
          teamData.push({
            weekNumber: doc.weekNumber,
            tasks: matchingTeam.tasks || [],
            issues: matchingTeam.issues || [],
            nextWeekPlan: matchingTeam.nextWeekPlan || [],
          });
        }
      }
    }
  }
  
  let summary = `## ${teamName} 현황\n\n`;
  
  if (teamData.length === 0) {
    summary += `"${teamName}"에 해당하는 팀 데이터를 찾을 수 없습니다.`;
  } else {
    summary += `최근 ${teamData.length}주간 데이터:\n\n`;
    
    for (const week of teamData.slice(0, 4)) {
      summary += `### ${week.weekNumber}주차\n`;
      
      if (week.tasks.length > 0) {
        summary += `**진행 업무:**\n`;
        week.tasks.slice(0, 3).forEach(t => {
          summary += `- ${t}\n`;
        });
      }
      
      if (week.issues.length > 0) {
        summary += `**이슈:**\n`;
        week.issues.slice(0, 2).forEach(i => {
          summary += `- ${i}\n`;
        });
      }
      
      summary += "\n";
    }
  }
  
  return { summary, teamData };
}

/**
 * 일반 현황(전체 요약)을 조회합니다.
 */
export async function getGeneralStatus(
  fromWeek?: number,
  toWeek?: number
): Promise<{
  summary: string;
  latestWeek: number;
  documentCount: number;
  overallProgress: { actual: number; planned: number };
  recentIssues: string[];
  recentTasks: string[];
  teamCount: number;
}> {
  let documents;
  
  if (fromWeek && toWeek) {
    documents = await storage.getTrackedDocumentsByWeekRange(fromWeek, toWeek);
  } else {
    documents = await storage.getTrackedDocuments();
  }
  
  documents.sort((a, b) => (b.weekNumber || 0) - (a.weekNumber || 0));
  
  const latestWeek = documents[0]?.weekNumber || 0;
  let totalActual = 0;
  let totalPlanned = 0;
  let docCount = 0;
  const recentIssues: string[] = [];
  const recentTasks: string[] = [];
  const teamSet = new Set<string>();
  
  for (const doc of documents.slice(0, 5)) {
    if (doc.structuredData) {
      const data = doc.structuredData as WeeklyReportData;
      
      if (data.overallProgress) {
        totalActual += data.overallProgress.actual || 0;
        totalPlanned += data.overallProgress.planned || 100;
        docCount++;
      }
      
      if (data.issues) {
        data.issues.slice(0, 2).forEach(i => {
          if (!recentIssues.includes(i)) recentIssues.push(i);
        });
      }
      
      if (data.teamReports) {
        data.teamReports.forEach(t => {
          teamSet.add(t.teamName);
          t.tasks?.slice(0, 1).forEach(task => {
            if (!recentTasks.includes(task)) recentTasks.push(task);
          });
        });
      }
    }
  }
  
  const avgActual = docCount > 0 ? totalActual / docCount : 0;
  const avgPlanned = docCount > 0 ? totalPlanned / docCount : 100;
  
  let summary = `## 프로젝트 현황 요약\n\n`;
  summary += `- **최신 주차:** ${latestWeek}주차\n`;
  summary += `- **문서 수:** ${documents.length}개\n`;
  summary += `- **참여 팀:** ${teamSet.size}개\n`;
  summary += `- **종합 공정률:** ${avgActual.toFixed(1)}% (계획: ${avgPlanned.toFixed(1)}%)\n\n`;
  
  if (recentIssues.length > 0) {
    summary += `### 최근 이슈\n`;
    recentIssues.slice(0, 5).forEach(i => {
      summary += `- ${i}\n`;
    });
    summary += "\n";
  }
  
  if (recentTasks.length > 0) {
    summary += `### 최근 진행 업무\n`;
    recentTasks.slice(0, 5).forEach(t => {
      summary += `- ${t}\n`;
    });
  }
  
  return {
    summary,
    latestWeek,
    documentCount: documents.length,
    overallProgress: { actual: avgActual, planned: avgPlanned },
    recentIssues: recentIssues.slice(0, 5),
    recentTasks: recentTasks.slice(0, 5),
    teamCount: teamSet.size,
  };
}

// Multi-Agent Research Integration

/**
 * 멀티에이전트 리서치를 활용한 문서 추적 질의 처리
 * 복잡한 질문(비교, 추이, 예측 등)에 대해 멀티에이전트 시스템을 사용합니다.
 */
export async function processDocumentTrackingWithMultiAgent(
  message: string
): Promise<{ useMultiAgent: boolean; result?: MultiAgentResearchResult; fallbackIntent?: DocumentTrackingIntent }> {
  // 멀티에이전트가 필요한지 판단
  if (MultiAgentResearchCoordinator.requiresMultiAgent(message)) {
    try {
      const coordinator = getMultiAgentCoordinator();
      const result = await coordinator.research(message);
      
      return {
        useMultiAgent: true,
        result
      };
    } catch (error) {
      // Multi-agent failed, fallback to traditional intent system
      console.error('[Multi-Agent] Research failed, falling back to intent system:', error);
      const intent = detectDocumentTrackingIntent(message);
      return {
        useMultiAgent: false,
        fallbackIntent: intent || undefined
      };
    }
  }
  
  // 단순 질문은 기존 인텐트 시스템 사용
  const intent = detectDocumentTrackingIntent(message);
  return {
    useMultiAgent: false,
    fallbackIntent: intent || undefined
  };
}

/**
 * 멀티에이전트 결과를 채팅 응답으로 포맷팅
 */
export function formatMultiAgentResult(result: MultiAgentResearchResult): string {
  if (!result.success) {
    return result.synthesizedAnswer;
  }
  
  let response = result.synthesizedAnswer;
  
  // 처리 정보 추가
  response += `\n\n---\n`;
  response += `*분석 정보: ${result.subTasks.length}개 태스크 처리, `;
  response += `신뢰도 ${(result.confidence * 100).toFixed(0)}%, `;
  response += `소요 시간 ${result.processingTime}ms*`;
  
  return response;
}
