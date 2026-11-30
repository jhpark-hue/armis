/**
 * 문서 추적관리 - PDF/PPT 구조화 파싱 모듈
 * 주간보고서, 월간보고서 등에서 구조화된 데이터를 추출합니다.
 */

export interface ManpowerData {
  planned: number;      // 계획 인력
  actual: number;       // 실제 투입 인력
  changes: Array<{      // 인력 변동 내역
    name: string;       // 이름/직책
    team: string;       // 소속 팀
    action: 'join' | 'leave';  // 합류/이탈
    date: string;       // 날짜
  }>;
}

export interface WeeklyReportData {
  weekNumber: number | null;
  totalWeeks: number | null;
  reportDate: Date | null;
  projectName: string | null;
  author: string | null;
  overallProgress: {
    planned: number;
    actual: number;
    rate: number;
  } | null;
  systemProgress: Array<{
    name: string;
    planned: number;
    actual: number;
    rate: number;
  }>;
  teamReports: Array<{
    teamName: string;
    tasks: string[];
    issues: string[];
    nextWeekPlan: string[];
    subParts: Array<{
      partName: string;
      tasks: string[];
      issues: string[];
      nextWeekPlan: string[];
    }>;
  }>;
  issues: string[];
  risks: string[];
  milestones: Array<{
    name: string;
    date: string;
    status: string;
  }>;
  manpower: ManpowerData | null;
}

export function parseWeeklyReport(rawContent: string): WeeklyReportData {
  const result: WeeklyReportData = {
    weekNumber: null,
    totalWeeks: null,
    reportDate: null,
    projectName: null,
    author: null,
    overallProgress: null,
    systemProgress: [],
    teamReports: [],
    issues: [],
    risks: [],
    milestones: [],
    manpower: null,
  };

  // 주차 정보 추출 (예: "40/116 주차", "41주차")
  const weekMatch = rawContent.match(/(\d+)\s*[\/\\]\s*(\d+)\s*주차/);
  if (weekMatch) {
    result.weekNumber = parseInt(weekMatch[1]);
    result.totalWeeks = parseInt(weekMatch[2]);
  } else {
    const simpleWeekMatch = rawContent.match(/(\d+)\s*주차/);
    if (simpleWeekMatch) {
      result.weekNumber = parseInt(simpleWeekMatch[1]);
    }
  }

  // 보고일 추출
  const datePatterns = [
    /보고일\s*[:：]?\s*(\d{4})[.\-\/](\d{1,2})[.\-\/](\d{1,2})/,
    /(\d{4})[.\-\/](\d{1,2})[.\-\/](\d{1,2})\s*\([월화수목금토일]\)/,
  ];
  for (const pattern of datePatterns) {
    const dateMatch = rawContent.match(pattern);
    if (dateMatch) {
      result.reportDate = new Date(
        parseInt(dateMatch[1]),
        parseInt(dateMatch[2]) - 1,
        parseInt(dateMatch[3])
      );
      break;
    }
  }

  // 프로젝트명 추출
  const projectPatterns = [
    /([가-힣A-Za-z0-9\-]+\s*(구축|개발|운영)\s*사업)/,
    /([가-힣A-Za-z0-9\-]+\s*(시스템|플랫폼|서비스))/,
  ];
  for (const pattern of projectPatterns) {
    const projectMatch = rawContent.match(pattern);
    if (projectMatch) {
      result.projectName = projectMatch[1].trim();
      break;
    }
  }

  // 보고자/작성자 추출
  const authorMatch = rawContent.match(/보고자\s*[:：]?\s*([가-힣]+)\s*(PM|TL|팀장|과장|대리|차장|부장)?/);
  if (authorMatch) {
    result.author = authorMatch[1] + (authorMatch[2] ? ` ${authorMatch[2]}` : "");
  }

  // 전체 진척 현황 추출 - PDF 테이블 형식 지원
  let overallProgressFound = false;
  
  // 패턴 1: "종합" 행에서 숫자 3개 추출 (공정률, 실적, 계획 순서)
  // PDF 형식: "100 62.1 62.1 종합" 또는 "종합 62.1 62.1 100"
  const summaryPatterns = [
    // 형식: 공정률 실적 계획 종합 (테이블에서 역순으로 추출되는 경우)
    /(\d+\.?\d*)\s+(\d+\.?\d*)\s+(\d+\.?\d*)\s*\n?\s*종합/i,
    // 형식: 종합 계획 실적 공정률
    /종합\s+(\d+\.?\d*)\s+(\d+\.?\d*)\s+(\d+\.?\d*)/i,
    // 형식: "사업 공정률" 섹션에서 계획/실적 추출
    /사업\s*공정률[\s\S]{0,100}?계획\s+(\d+\.?\d*)[\s\S]{0,50}?실적\s+(\d+\.?\d*)/i,
    /계획\s+(\d+\.?\d*)\s+실적\s+(\d+\.?\d*)\s+계획대비/i,
  ];
  
  for (const pattern of summaryPatterns) {
    const match = rawContent.match(pattern);
    if (match && !overallProgressFound) {
      let planned = 0, actual = 0, rate = 0;
      
      if (match.length >= 4) {
        // 3개 숫자: 공정률, 실적, 계획 또는 계획, 실적, 공정률
        const nums = [parseFloat(match[1]), parseFloat(match[2]), parseFloat(match[3])];
        // 100 또는 100에 가까운 값이 공정률
        const rateIdx = nums.findIndex(n => n >= 95 && n <= 105);
        if (rateIdx !== -1) {
          rate = nums[rateIdx];
          const otherNums = nums.filter((_, i) => i !== rateIdx);
          // 나머지 두 값 중 비슷한 값이 계획과 실적
          if (otherNums.length === 2 && otherNums[0] <= 100 && otherNums[1] <= 100) {
            planned = otherNums[0];
            actual = otherNums[1];
            result.overallProgress = { planned, actual, rate };
            overallProgressFound = true;
            break;
          }
        }
      } else if (match.length >= 3) {
        // 2개 숫자: 계획, 실적
        planned = parseFloat(match[1]);
        actual = parseFloat(match[2]);
        if (planned <= 100 && actual <= 100 && (planned > 0 || actual > 0)) {
          rate = planned > 0 ? (actual / planned) * 100 : 0;
          result.overallProgress = { planned, actual, rate };
          overallProgressFound = true;
          break;
        }
      }
    }
  }
  
  // 패턴 2: "전체 진척 현황" 섹션에서 숫자 추출
  if (!overallProgressFound) {
    // "종합" 근처의 50-70 범위 숫자 찾기 (일반적인 프로젝트 진척률)
    const summarySection = rawContent.match(/전체\s*진척\s*현황[\s\S]{0,2000}?종합[\s\S]{0,200}/i);
    if (summarySection) {
      // 50-75 범위의 소수점 숫자 쌍 찾기 (일반적인 프로젝트 진척률)
      const numPairs = summarySection[0].match(/(\d{2}\.\d)\s+(\d{2}\.\d)/g);
      if (numPairs && numPairs.length > 0) {
        const firstPair = numPairs[numPairs.length - 1]; // 마지막 쌍이 종합에 가까움
        const nums = firstPair.match(/(\d{2}\.\d)/g);
        if (nums && nums.length >= 2) {
          const planned = parseFloat(nums[0]);
          const actual = parseFloat(nums[1]);
          if (planned <= 100 && actual <= 100 && planned > 10 && actual > 10) {
            result.overallProgress = {
              planned,
              actual,
              rate: planned > 0 ? (actual / planned) * 100 : 0,
            };
            overallProgressFound = true;
          }
        }
      }
    }
  }
  
  // 패턴 3: 기본값 설정 (주차가 있으면 0% 진척률로 설정)
  if (!overallProgressFound && result.weekNumber) {
    result.overallProgress = {
      planned: 0,
      actual: 0,
      rate: 0,
    };
  }

  // 시스템별 진척 현황 추출 - PDF 테이블 형식 지원
  // PDF에서 시스템 목록 추출 (정해진 시스템명 기준)
  const systemNames = [
    "예약발매시스템", "상품판매시스템", "수익관리시스템", "영업관리시스템",
    "역무지원시스템", "열차운행계획시스템", "열차운행관리시스템", "차량정비관리시스템",
    "안전관리시스템", "시설물관리시스템", "빅데이터플랫폼"
  ];
  
  const systemProgressMap = new Map<string, { planned: number; actual: number; rate: number }>();
  
  for (const sysName of systemNames) {
    // 각 시스템명 뒤에 나오는 숫자 3개 추출 (계획, 실적, 공정률 또는 그 반대)
    const patterns = [
      new RegExp(`${sysName}[\\s\\S]{0,50}?(\\d{2,3}\\.?\\d*)\\s+(\\d{2,3}\\.?\\d*)\\s+(\\d{2,3}\\.?\\d*)`, 'i'),
      new RegExp(`(\\d{2,3}\\.?\\d*)\\s+(\\d{2,3}\\.?\\d*)\\s+(\\d{2,3}\\.?\\d*)[\\s\\S]{0,20}?${sysName}`, 'i'),
    ];
    
    for (const pattern of patterns) {
      const match = rawContent.match(pattern);
      if (match && !systemProgressMap.has(sysName)) {
        const nums = [parseFloat(match[1]), parseFloat(match[2]), parseFloat(match[3])];
        // 100 또는 100에 가까운 값이 공정률
        const rateIdx = nums.findIndex(n => n >= 95 && n <= 105);
        
        if (rateIdx !== -1) {
          const rate = nums[rateIdx];
          const otherNums = nums.filter((_, i) => i !== rateIdx);
          if (otherNums.length === 2 && otherNums[0] <= 100 && otherNums[1] <= 100) {
            // 계획과 실적이 비슷한 경우 (일반적인 진척률)
            systemProgressMap.set(sysName, {
              planned: otherNums[0],
              actual: otherNums[1],
              rate
            });
            break;
          }
        } else {
          // 모든 값이 100 미만인 경우: 첫번째가 계획, 두번째가 실적, 세번째가 공정률로 추정
          if (nums.every(n => n <= 100) && nums[0] > 10 && nums[1] > 10) {
            systemProgressMap.set(sysName, {
              planned: nums[0],
              actual: nums[1],
              rate: nums[2]
            });
            break;
          }
        }
      }
    }
  }
  
  // Map을 배열로 변환
  systemProgressMap.forEach((value, name) => {
    result.systemProgress.push({
      name,
      planned: value.planned,
      actual: value.actual,
      rate: value.rate
    });
  });

  // 팀별 업무 보고 추출 - PDF 형식 지원
  // "II. 팀별 업무 보고 _ 응용1팀" 또는 "팀별 업무 보고 _ 응용1팀" 형식
  const teamSectionPatterns = [
    // PDF 형식: "팀별 업무 보고 _ 응용1팀", "II. 팀별 업무 보고 _ 응용1팀"
    /(?:II\.\s*)?팀별\s*업무\s*보고\s*[_\-]?\s*(응용\s*[1-5]\s*팀|기술\s*팀|지원\s*팀)/gi,
    // "2.1.1 응용 1팀" 형식
    /2\.[1-6]\.[1-9]\s*(응용\s*[1-5]\s*팀|기술\s*팀)/gi,
  ];
  
  // 모든 팀 매치 수집 (위치와 함께)
  const teamMatches: Array<{ name: string; index: number }> = [];
  for (const pattern of teamSectionPatterns) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(rawContent)) !== null) {
      const teamNameRaw = match[1];
      const teamNameClean = teamNameRaw.replace(/\s+/g, '');
      const matchIndex = match.index;
      const matchLength = match[0].length;
      // 중복 방지 (같은 팀 이름이 200자 이내에 있으면 무시)
      if (!teamMatches.some(t => t.name === teamNameClean && Math.abs(t.index - matchIndex) < 200)) {
        teamMatches.push({ name: teamNameClean, index: matchIndex + matchLength });
      }
    }
  }
  
  // 위치순 정렬
  teamMatches.sort((a, b) => a.index - b.index);
  
  // 각 팀의 섹션 콘텐츠 추출
  for (let i = 0; i < teamMatches.length; i++) {
    const startIdx = teamMatches[i].index;
    const endIdx = i + 1 < teamMatches.length ? teamMatches[i + 1].index - 50 : Math.min(startIdx + 10000, rawContent.length);
    const teamContent = rawContent.substring(startIdx, Math.max(startIdx, endIdx));
    
    const teamName = teamMatches[i].name;
    
    // 기술팀은 하위 파트 추출하지 않음
    const subParts = teamName === "기술팀" ? [] : extractSubPartsV2(teamContent, teamName);
    
    const teamReport = {
      teamName,
      tasks: extractTasksFromTeamContent(teamContent),
      issues: extractBulletPoints(teamContent, ["이슈", "문제", "지연", "리스크"]),
      nextWeekPlan: extractNextWeekPlanFromTeamContent(teamContent),
      subParts,
    };
    result.teamReports.push(teamReport);
  }

  // 전체 이슈 사항 추출
  const issueSection = rawContent.match(/이슈\s*사항[\s\S]*?(?=차주|다음|마일스톤|$)/i);
  if (issueSection) {
    result.issues = extractBulletPoints(issueSection[0], []);
  }

  // 리스크 추출
  const riskSection = rawContent.match(/리스크[\s\S]*?(?=이슈|마일스톤|$)/i);
  if (riskSection) {
    result.risks = extractBulletPoints(riskSection[0], []);
  }

  // 마일스톤 추출
  const milestonePatterns = [
    /(1차|2차|3차)\s*오픈\s*[:：]?\s*(\d{4}[.\-\/]\d{1,2})/g,
    /(착수|분석|설계|구현|시험|전개|검수)\s*[:：]?\s*(\d{4}[.\-\/]\d{1,2})/g,
  ];
  
  for (const pattern of milestonePatterns) {
    let match;
    while ((match = pattern.exec(rawContent)) !== null) {
      result.milestones.push({
        name: match[1],
        date: match[2],
        status: "진행중", // 기본값
      });
    }
  }

  // 인력 투입 정보 추출
  result.manpower = parseManpowerData(rawContent);

  return result;
}

/**
 * 인력 투입 정보 파싱
 * "[인력 투입]- 인터넷 홈페이지 개발자 손은국 책임 (7/7~)" 형태의 데이터 추출
 */
function parseManpowerData(content: string): ManpowerData | null {
  const changes: ManpowerData['changes'] = [];
  
  // 인력 투입/철수 패턴 매칭
  // 예: "[인력 투입]- 인터넷 홈페이지 개발자 손은국 책임 (7/7~)"
  // 예: "[인력 투입]- 개발자 노현 차장 (7/1~)"
  const manpowerPatterns = [
    /\[인력\s*투입\]\s*[-:]?\s*([^(]+?)\s*\((\d{1,2}\/\d{1,2})~?\)/g,
    /인력\s*투입\s*[-:]?\s*([^(]+?)\s*\((\d{1,2}\/\d{1,2})~?\)/g,
    /\[투입\]\s*[-:]?\s*([^(]+?)\s*\((\d{1,2}\/\d{1,2})~?\)/g,
  ];
  
  for (const pattern of manpowerPatterns) {
    let match;
    while ((match = pattern.exec(content)) !== null) {
      const nameInfo = match[1].trim();
      const dateStr = match[2];
      
      // 팀명과 이름 분리 (예: "인터넷 홈페이지 개발자 손은국 책임")
      const teamMatch = nameInfo.match(/^(.+?)\s*(개발자|책임|차장|과장|대리|사원|팀장|PM)\s*(.+)\s*(책임|차장|과장|대리|사원|팀장)?$/);
      
      let team = '';
      let name = nameInfo;
      
      if (teamMatch) {
        team = teamMatch[1].trim();
        name = `${teamMatch[3]?.trim() || ''} ${teamMatch[2] || ''}`.trim();
      }
      
      changes.push({
        name: name,
        team: team,
        action: 'join',
        date: dateStr
      });
    }
  }
  
  // 인력 철수 패턴
  const leavePatterns = [
    /\[인력\s*철수\]\s*[-:]?\s*([^(]+?)\s*\(~?(\d{1,2}\/\d{1,2})\)/g,
    /인력\s*철수\s*[-:]?\s*([^(]+?)\s*\(~?(\d{1,2}\/\d{1,2})\)/g,
  ];
  
  for (const pattern of leavePatterns) {
    let match;
    while ((match = pattern.exec(content)) !== null) {
      changes.push({
        name: match[1].trim(),
        team: '',
        action: 'leave',
        date: match[2]
      });
    }
  }
  
  // 계획/실제 인력 수 추출 (투입인력: 10/12 명 형태)
  let planned = 0;
  let actual = 0;
  
  const countPatterns = [
    /투입\s*인력\s*[:：]?\s*(\d+)\s*[\/\\]\s*(\d+)\s*명?/,
    /인력\s*현황\s*[:：]?\s*(\d+)\s*[\/\\]\s*(\d+)\s*명?/,
    /계획\s*인력?\s*[:：]?\s*(\d+)\s*명?.*?실제?\s*[:：]?\s*(\d+)\s*명?/,
  ];
  
  for (const pattern of countPatterns) {
    const match = content.match(pattern);
    if (match) {
      actual = parseInt(match[1]);
      planned = parseInt(match[2]);
      break;
    }
  }
  
  // 변동 내역이 있거나 인력 수치가 있으면 반환
  if (changes.length > 0 || planned > 0 || actual > 0) {
    return {
      planned,
      actual,
      changes
    };
  }
  
  return null;
}

function extractBulletPoints(content: string, keywords: string[]): string[] {
  const lines = content.split(/[\n\r]+/);
  const results: string[] = [];
  
  for (const line of lines) {
    const trimmed = line.trim();
    // 불릿 포인트 또는 키워드로 시작하는 라인
    // PDF 특수문자 "㎿", "㏙", "㏝" 등도 포함
    if (
      trimmed.match(/^[-•◦▪▸→※○●㎿]\s*/) ||
      trimmed.match(/^\d+[.)]\s*/) ||
      trimmed.match(/^[.]\s*[가-힣A-Za-z]/) ||
      keywords.some(kw => trimmed.includes(kw))
    ) {
      const cleaned = trimmed
        .replace(/^[-•◦▪▸→※○●㎿]\s*/, "")
        .replace(/^\d+[.)]\s*/, "")
        .replace(/^[.]\s*/, "")
        .replace(/㏙[^㏚]*㏚/g, "") // 괄호 형태 제거
        .replace(/㎿\s*/g, "") // 특수 문자 제거
        .replace(/㚠/g, "%") // 퍼센트 기호 변환
        .trim();
      if (cleaned.length > 5 && cleaned.length < 300) {
        // 중복 방지
        if (!results.some(r => r.substring(0, 20) === cleaned.substring(0, 20))) {
          results.push(cleaned);
        }
      }
    }
  }
  
  return results.slice(0, 15); // 최대 15개로 확장
}

/**
 * 팀 콘텐츠에서 금주 실적 추출 (PDF 형식 지원)
 */
function extractTasksFromTeamContent(teamContent: string): string[] {
  const results: string[] = [];
  
  // "금주 계획 및 실적" 섹션 찾기
  const taskSectionMatch = teamContent.match(/금주\s*계획\s*및\s*실적[\s\S]*?(?=차주\s*계획|$)/i);
  if (taskSectionMatch) {
    const section = taskSectionMatch[0];
    // "㏝구현㏞" 섹션에서 "㎿" 불릿 추출
    const implementSection = section.match(/㏝구현㏞[\s\S]*?(?=㏝금주|차주|$)/i);
    if (implementSection) {
      const lines = implementSection[0].split(/[㎿\n]/);
      for (const line of lines) {
        const cleaned = line
          .replace(/㏙[^㏚]*㏚/g, "") // 괄호 제거
          .replace(/㚠/g, "%")
          .replace(/[㏝㏞]/g, "")
          .trim();
        if (cleaned.length > 10 && cleaned.length < 200 && 
            !cleaned.match(/^(구현|금주|차주|계획|실적)$/)) {
          if (!results.some(r => r.substring(0, 15) === cleaned.substring(0, 15))) {
            results.push(cleaned);
          }
        }
      }
    }
  }
  
  // 일반 불릿 포인트도 추출
  const generalTasks = extractBulletPoints(teamContent, ["금주", "진행", "완료", "구현", "실적"]);
  for (const task of generalTasks) {
    if (!results.some(r => r.substring(0, 15) === task.substring(0, 15))) {
      results.push(task);
    }
  }
  
  return results.slice(0, 15);
}

/**
 * 팀 콘텐츠에서 차주 계획 추출 (PDF 형식 지원)
 */
function extractNextWeekPlanFromTeamContent(teamContent: string): string[] {
  const results: string[] = [];
  
  // "차주 계획" 섹션 찾기
  const planSectionMatch = teamContent.match(/차주\s*계획[\s\S]*?(?=금주|팀별|$)/i);
  if (planSectionMatch) {
    const section = planSectionMatch[0];
    // "㏝구현㏞" 섹션에서 "㎿" 불릿 추출
    const implementSection = section.match(/㏝구현㏞[\s\S]*?(?=㏝|$)/i);
    if (implementSection) {
      const lines = implementSection[0].split(/[㎿\n]/);
      for (const line of lines) {
        const cleaned = line
          .replace(/㏙[^㏚]*㏚/g, "")
          .replace(/㚠/g, "%")
          .replace(/[㏝㏞]/g, "")
          .trim();
        if (cleaned.length > 10 && cleaned.length < 200 &&
            !cleaned.match(/^(구현|금주|차주|계획|실적)$/)) {
          if (!results.some(r => r.substring(0, 15) === cleaned.substring(0, 15))) {
            results.push(cleaned);
          }
        }
      }
    }
  }
  
  // 일반 불릿 포인트도 추출
  const generalPlans = extractBulletPoints(teamContent, ["차주", "다음주", "예정", "계획"]);
  for (const plan of generalPlans) {
    if (!results.some(r => r.substring(0, 15) === plan.substring(0, 15))) {
      results.push(plan);
    }
  }
  
  return results.slice(0, 15);
}

/**
 * 팀 콘텐츠에서 하위 파트 추출 (V2 - PDF 형식 개선)
 * 예: "2.1.2 예약발매(서버)", "2.1.3 매체파트(WTIM,KIOSK,MTIT)"
 */
function extractSubPartsV2(teamContent: string, teamName: string): Array<{
  partName: string;
  tasks: string[];
  issues: string[];
  nextWeekPlan: string[];
}> {
  const subParts: Array<{
    partName: string;
    tasks: string[];
    issues: string[];
    nextWeekPlan: string[];
  }> = [];
  
  // PDF 형식: "2.1.2 예약발매(서버)", "2.1.3 매체파트" 등
  const partPatterns = [
    // "2.1.2 예약발매(서버)" 또는 "2.1.2 예약발매 (서버)" 형태
    /2\.[1-6]\.[1-9]\s+([가-힣A-Za-z]+(?:\s*파트)?)\s*(?:\([^)]+\))?/gi,
  ];
  
  const partMatches: Array<{ name: string; index: number; displayName: string }> = [];
  
  for (const pattern of partPatterns) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(teamContent)) !== null) {
      const partName = match[1].trim();
      const fullMatch = match[0];
      const matchIndex = match.index + fullMatch.length;
      
      // 불필요한 파트 제외 (공정률, 진척률 등)
      const excludePatterns = ["응용", "기술", "종합", "공정률", "진척", "계획", "실적"];
      if (excludePatterns.some(ex => partName.includes(ex))) {
        continue;
      }
      
      // 파트 이름 정제 - 괄호 내용 추출
      let displayName = partName;
      const bracketMatch = fullMatch.match(/\(([^)]+)\)/);
      if (bracketMatch) {
        displayName = `${partName}(${bracketMatch[1]})`;
      }
      
      // 중복 방지
      if (partName.length >= 2 && 
          !partMatches.some(p => p.name === partName || Math.abs(p.index - matchIndex) < 100)) {
        partMatches.push({ name: partName, index: matchIndex, displayName });
      }
    }
  }
  
  // 위치순 정렬
  partMatches.sort((a, b) => a.index - b.index);
  
  // 각 파트의 섹션 콘텐츠 추출
  for (let i = 0; i < partMatches.length && i < 10; i++) {
    const startIdx = partMatches[i].index;
    const endIdx = i + 1 < partMatches.length 
      ? partMatches[i + 1].index - 20 
      : Math.min(startIdx + 3000, teamContent.length);
    const partContent = teamContent.substring(startIdx, Math.max(startIdx, endIdx));
    
    subParts.push({
      partName: partMatches[i].displayName,
      tasks: extractTasksFromTeamContent(partContent),
      issues: extractBulletPoints(partContent, ["이슈", "문제", "지연"]),
      nextWeekPlan: extractNextWeekPlanFromTeamContent(partContent),
    });
  }
  
  return subParts;
}

/**
 * 두 주간보고서 간의 변경사항을 비교합니다.
 */
export function compareWeeklyReports(
  prevReport: WeeklyReportData,
  currReport: WeeklyReportData
): Array<{
  changeType: string;
  entityName: string;
  previousValue: string;
  currentValue: string;
  significance: "low" | "medium" | "high" | "critical";
}> {
  const changes: Array<{
    changeType: string;
    entityName: string;
    previousValue: string;
    currentValue: string;
    significance: "low" | "medium" | "high" | "critical";
  }> = [];

  // 주차 변경 기록 (기본 변경사항으로 항상 추가)
  if (prevReport.weekNumber && currReport.weekNumber && prevReport.weekNumber !== currReport.weekNumber) {
    changes.push({
      changeType: "week_change",
      entityName: "보고 주차",
      previousValue: `${prevReport.weekNumber}주차`,
      currentValue: `${currReport.weekNumber}주차`,
      significance: "low",
    });
  }

  // 전체 진척률 변화
  if (prevReport.overallProgress && currReport.overallProgress) {
    const prevActual = prevReport.overallProgress.actual || 0;
    const currActual = currReport.overallProgress.actual || 0;
    const delta = currActual - prevActual;
    
    // 0.01% 이상의 변화도 감지
    if (Math.abs(delta) >= 0.01 || (prevActual === 0 && currActual === 0)) {
      changes.push({
        changeType: "progress",
        entityName: "전체 공정률",
        previousValue: `${prevActual.toFixed(1)}%`,
        currentValue: `${currActual.toFixed(1)}%`,
        significance: Math.abs(delta) > 2 ? "high" : delta < 0 ? "medium" : "low",
      });
    }
  } else if (currReport.overallProgress) {
    // 이전 보고서에 진척률이 없고 현재만 있는 경우
    changes.push({
      changeType: "progress",
      entityName: "전체 공정률",
      previousValue: "-",
      currentValue: `${(currReport.overallProgress.actual || 0).toFixed(1)}%`,
      significance: "low",
    });
  }

  // 시스템별 진척률 변화
  for (const curr of currReport.systemProgress) {
    const prev = prevReport.systemProgress.find(p => p.name === curr.name);
    if (prev) {
      const delta = curr.actual - prev.actual;
      if (Math.abs(delta) > 0.5) {
        changes.push({
          changeType: "progress",
          entityName: curr.name,
          previousValue: `${prev.actual.toFixed(1)}%`,
          currentValue: `${curr.actual.toFixed(1)}%`,
          significance: delta < -1 ? "high" : Math.abs(delta) > 3 ? "medium" : "low",
        });
      }
    } else {
      // 새로 추가된 시스템
      changes.push({
        changeType: "new_system",
        entityName: curr.name,
        previousValue: "-",
        currentValue: `${curr.actual.toFixed(1)}%`,
        significance: "medium",
      });
    }
  }

  // 팀별 업무 변경 감지
  for (const currTeam of currReport.teamReports) {
    const prevTeam = prevReport.teamReports.find(t => t.teamName === currTeam.teamName);
    
    // 새로운 팀
    if (!prevTeam) {
      changes.push({
        changeType: "new_team",
        entityName: currTeam.teamName,
        previousValue: "-",
        currentValue: `${currTeam.tasks.length}개 업무`,
        significance: "medium",
      });
    } else {
      // 새로운 업무
      const newTasks = currTeam.tasks.filter(t => 
        !prevTeam.tasks.some(pt => pt.includes(t.substring(0, 15)) || t.includes(pt.substring(0, 15)))
      );
      if (newTasks.length > 0) {
        changes.push({
          changeType: "new_task",
          entityName: currTeam.teamName,
          previousValue: `${prevTeam.tasks.length}개 업무`,
          currentValue: `${currTeam.tasks.length}개 업무 (+${newTasks.length})`,
          significance: "low",
        });
      }
    }
  }

  // 새로운 이슈
  for (const issue of currReport.issues) {
    const issuePrefix = issue.substring(0, Math.min(20, issue.length));
    if (!prevReport.issues.some(i => i.includes(issuePrefix) || issuePrefix.includes(i.substring(0, 20)))) {
      changes.push({
        changeType: "issue",
        entityName: "신규 이슈",
        previousValue: "-",
        currentValue: issue.substring(0, 100),
        significance: issue.includes("지연") || issue.includes("리스크") ? "high" : "medium",
      });
    }
  }

  // 새로운 리스크
  for (const risk of currReport.risks) {
    const riskPrefix = risk.substring(0, Math.min(20, risk.length));
    if (!prevReport.risks.some(r => r.includes(riskPrefix) || riskPrefix.includes(r.substring(0, 20)))) {
      changes.push({
        changeType: "risk",
        entityName: "신규 리스크",
        previousValue: "-",
        currentValue: risk.substring(0, 100),
        significance: "high",
      });
    }
  }

  // 변경사항이 없으면 기본 메시지 추가
  if (changes.length === 0 && currReport.weekNumber) {
    changes.push({
      changeType: "summary",
      entityName: `${currReport.weekNumber}주차 보고서`,
      previousValue: prevReport.weekNumber ? `${prevReport.weekNumber}주차 대비` : "-",
      currentValue: "주요 변경사항 없음",
      significance: "low",
    });
  }

  return changes;
}

/**
 * 주간보고서에서 그래프 노드를 추출합니다.
 */
export function extractGraphNodes(
  documentId: string,
  report: WeeklyReportData
): Array<{
  documentId: string;
  nodeType: string;
  name: string;
  properties: Record<string, any>;
  weekNumber: number | null;
}> {
  const nodes: Array<{
    documentId: string;
    nodeType: string;
    name: string;
    properties: Record<string, any>;
    weekNumber: number | null;
  }> = [];

  // 프로젝트 노드
  if (report.projectName) {
    // reportDate가 Date 객체이거나 문자열일 수 있음
    let reportDateStr: string | undefined;
    if (report.reportDate) {
      reportDateStr = typeof report.reportDate === 'string' 
        ? report.reportDate 
        : report.reportDate.toISOString();
    }
    
    nodes.push({
      documentId,
      nodeType: "project",
      name: report.projectName,
      properties: {
        author: report.author,
        reportDate: reportDateStr,
      },
      weekNumber: report.weekNumber,
    });
  }

  // 전체 진척률 노드
  if (report.overallProgress) {
    nodes.push({
      documentId,
      nodeType: "metric",
      name: "전체공정률",
      properties: {
        planned: report.overallProgress.planned,
        actual: report.overallProgress.actual,
        rate: report.overallProgress.rate,
      },
      weekNumber: report.weekNumber,
    });
  }

  // 시스템별 노드
  for (const sys of report.systemProgress) {
    nodes.push({
      documentId,
      nodeType: "system",
      name: sys.name,
      properties: {
        planned: sys.planned,
        actual: sys.actual,
        rate: sys.rate,
      },
      weekNumber: report.weekNumber,
    });
  }

  // 팀 노드
  for (const team of report.teamReports) {
    // 업무 요약 생성 (최대 3개)
    const taskSummary = team.tasks.slice(0, 3).map(t => t.substring(0, 50)).join("; ");
    const nextPlanSummary = team.nextWeekPlan.slice(0, 3).map(p => p.substring(0, 50)).join("; ");
    
    // 하위 파트 정보 포함
    const subPartsSummary = team.subParts?.map(p => p.partName).join(", ") || "";
    
    nodes.push({
      documentId,
      nodeType: "team",
      name: team.teamName,
      properties: {
        taskCount: team.tasks.length,
        issueCount: team.issues.length,
        nextPlanCount: team.nextWeekPlan.length,
        taskSummary: taskSummary || "업무 데이터 없음",
        nextPlanSummary: nextPlanSummary || "계획 데이터 없음",
        tasks: team.tasks.slice(0, 5),
        nextWeekPlan: team.nextWeekPlan.slice(0, 5),
        issues: team.issues.slice(0, 3),
        subParts: team.subParts || [],
        subPartsCount: team.subParts?.length || 0,
        subPartsSummary,
      },
      weekNumber: report.weekNumber,
    });
    
    // 하위 파트 노드 (task 타입으로 생성)
    if (team.subParts && team.subParts.length > 0) {
      for (const subPart of team.subParts) {
        const partTaskSummary = subPart.tasks.slice(0, 3).map(t => t.substring(0, 40)).join("; ");
        nodes.push({
          documentId,
          nodeType: "task",
          name: `${team.teamName} - ${subPart.partName}`,
          properties: {
            parentTeam: team.teamName,
            partName: subPart.partName,
            taskCount: subPart.tasks.length,
            issueCount: subPart.issues.length,
            nextPlanCount: subPart.nextWeekPlan.length,
            taskSummary: partTaskSummary || "업무 없음",
            tasks: subPart.tasks.slice(0, 5),
            nextWeekPlan: subPart.nextWeekPlan.slice(0, 3),
            issues: subPart.issues.slice(0, 3),
          },
          weekNumber: report.weekNumber,
        });
      }
    }
  }

  // 이슈 노드
  for (const issue of report.issues) {
    nodes.push({
      documentId,
      nodeType: "issue",
      name: issue.substring(0, 50),
      properties: {
        fullText: issue,
      },
      weekNumber: report.weekNumber,
    });
  }

  // 마일스톤 노드
  for (const milestone of report.milestones) {
    nodes.push({
      documentId,
      nodeType: "milestone",
      name: milestone.name,
      properties: {
        date: milestone.date,
        status: milestone.status,
      },
      weekNumber: report.weekNumber,
    });
  }

  return nodes;
}
