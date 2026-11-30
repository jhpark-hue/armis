import { useState, useMemo, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Database, BarChart3, Sparkles, Server, Code2, FlaskConical, Wand2, RefreshCw, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useChatInput, type RecommendationSelection } from "@/contexts/chat-input-context";
import {
  analysisSuggestionsUrl,
  datasetsVisibleInAnalysisHelp,
  type AnalysisHelpDataset,
  type AvailableRModule,
} from "@shared/analysis-contracts";

interface AISuggestion {
  id: string;
  category: string;
  question: string;
}

interface AISuggestionsResponse {
  datasetId: string;
  datasetName: string;
  suggestions: AISuggestion[];

}

interface SasModel {
  id: string;
  name: string;
  program: string;
  description: string;
  parameters: Array<{
    name: string;
    type: string;
    description: string;
    required: boolean;
  }>;
}

interface SasStatus {
  enabled: boolean;
  available: boolean;
  lastCheck: string | null;
}

interface SasModelWithQuestions extends SasModel {
  sampleQuestions: string[];
}

type AnalysisDataset = AnalysisHelpDataset;

interface StatModel {
  name: string;
  description: string;
  sampleQuestions: string[];
}

type RModule = AvailableRModule;

interface RModuleWithQuestions extends RModule {
  sampleQuestions: string[];
}

interface DomainConfig {
  keywords: string[];
  specialModels: StatModel[];
}

// 고급통계 분석 타입별 질문 템플릿
const ADVANCED_STATS_MODELS: StatModel[] = [
  {
    name: "건강검진 분석",
    description: "건강검진 데이터 특화 통계 분석",
    sampleQuestions: [
      "{name}에서 연령대와 건강등급 간 연관성을 카이제곱 검정해줘",
      "{name}에서 성별에 따른 혈압 차이를 ANOVA 분석해줘",
      "{name}에서 흡연자와 비흡연자의 폐기능 차이를 t-검정해줘",
      "{name}에서 BMI와 혈당의 관계를 회귀분석해줘",
      "{name}의 연령대별 질환 비율을 비례검정해줘"
    ]
  },
  {
    name: "고객 구매패턴 분석",
    description: "고객 행동 및 구매 패턴 고급 분석",
    sampleQuestions: [
      "{name}에서 RFM 분석으로 고객 세그먼트를 나눠줘",
      "{name}에서 최적 고객 군집 수를 찾아줘",
      "{name}에서 구매 리드타임 패턴을 분석해줘",
      "{name}에서 이벤트 전후 구매액 변화를 이중차분법(DID)으로 분석해줘",
      "{name}에서 고객등급과 상품카테고리 간 연관성을 카이제곱 검정해줘"
    ]
  },
  {
    name: "상관 및 회귀분석",
    description: "변수 간 관계 분석",
    sampleQuestions: [
      "{name}에서 모든 수치형 변수의 상관행렬을 보여줘",
      "{name}에서 다중 선형 회귀분석을 수행해줘",
      "{name}에서 변수 간 산점도 행렬을 그려줘"
    ]
  },
  {
    name: "군집 분석",
    description: "비지도 학습 기반 그룹화",
    sampleQuestions: [
      "{name}에서 K-means 군집분석으로 데이터를 그룹화해줘",
      "{name}에서 엘보우 방법으로 최적 군집 수를 찾아줘",
      "{name}에서 DBSCAN으로 이상치를 탐지해줘"
    ]
  },
  {
    name: "가설 검정",
    description: "통계적 유의성 검정",
    sampleQuestions: [
      "{name}에서 두 그룹 평균 차이를 t-검정해줘",
      "{name}에서 세 그룹 이상 평균 차이를 ANOVA로 검정해줘",
      "{name}에서 범주형 변수 간 독립성을 카이제곱 검정해줘"
    ]
  },
  {
    name: "시계열 분석",
    description: "시간 기반 데이터 분석",
    sampleQuestions: [
      "{name}에서 시계열 추세를 분석해줘",
      "{name}에서 계절성 패턴을 분석해줘",
      "{name}에서 미래 값을 예측해줘"
    ]
  }
];

// R 모듈 카테고리별 질문 템플릿
// 카테고리 enum: 'statistics', 'visualization', 'ml', 'preprocessing', 'custom'
function generateRModuleQuestions(rModule: RModule): RModuleWithQuestions {
  const questions: string[] = [];
  const category = rModule.category.toLowerCase();
  
  // 카테고리별 기본 질문 생성 (영어 enum 값으로 매칭)
  if (category === 'statistics' || category.includes('stat')) {
    questions.push(
      `R ${rModule.name} 모듈로 통계 분석을 수행해줘`,
      `R을 사용해서 ${rModule.name} 분석을 해줘`,
      `${rModule.name} R 분석 결과를 시각화해줘`
    );
  } else if (category === 'visualization' || category.includes('visual') || category.includes('plot')) {
    questions.push(
      `R ${rModule.name}으로 차트를 그려줘`,
      `R ${rModule.name} 시각화를 생성해줘`,
      `R을 사용해서 ${rModule.name} 그래프를 만들어줘`
    );
  } else if (category === 'ml' || category.includes('machine') || category.includes('learning')) {
    questions.push(
      `R ${rModule.name} 모델로 예측해줘`,
      `R ${rModule.name} 머신러닝 분석을 실행해줘`,
      `R을 사용해서 ${rModule.name} 모델을 학습시켜줘`
    );
  } else if (category === 'preprocessing' || category.includes('preprocess')) {
    questions.push(
      `R ${rModule.name}으로 데이터 전처리해줘`,
      `R을 사용해서 ${rModule.name} 데이터 가공을 해줘`,
      `${rModule.name} R 전처리 결과를 보여줘`
    );
  } else {
    // 기본 질문 (custom 또는 기타)
    questions.push(
      `R ${rModule.name} 모듈을 실행해줘`,
      `R을 사용해서 ${rModule.name} 분석을 수행해줘`,
      `${rModule.name} R 분석 결과를 보여줘`
    );
  }
  
  // 설명이 있으면 추가 질문 생성
  if (rModule.description) {
    questions.push(`R ${rModule.name}: ${rModule.description.slice(0, 30)}... 분석해줘`);
  }
  
  return {
    ...rModule,
    sampleQuestions: questions
  };
}

// 고급통계 분석 질문 생성 (데이터셋 기반)
function generateAdvancedStatsQuestions(dataset: AnalysisDataset): StatModel[] {
  const datasetName = dataset.name;
  const columns = dataset.columns || [];
  const columnTypes = dataset.columnTypes || {};
  
  // 도메인 감지
  const domain = detectDomain(datasetName, columns);
  
  // 필터링된 모델 목록
  const applicableModels: StatModel[] = [];
  
  // 건강검진 데이터인 경우
  if (domain === 'health') {
    const healthModel = ADVANCED_STATS_MODELS.find(m => m.name === '건강검진 분석');
    if (healthModel) {
      applicableModels.push({
        ...healthModel,
        sampleQuestions: healthModel.sampleQuestions.map(q => q.replace(/{name}/g, datasetName))
      });
    }
  }
  
  // 고객 구매 데이터인 경우 (transport 도메인이어도 구매 관련 컬럼이 있으면 포함)
  const hasPurchaseColumns = columns.some(col => {
    const colLower = col.toLowerCase();
    return colLower.includes('구매') || colLower.includes('영수') || colLower.includes('매출') ||
           colLower.includes('고객') || colLower.includes('리드타임') || colLower.includes('lead');
  });
  
  if (domain === 'customer' || domain === 'sales' || 
      (domain === 'transport' && hasPurchaseColumns)) {
    const customerModel = ADVANCED_STATS_MODELS.find(m => m.name === '고객 구매패턴 분석');
    if (customerModel) {
      applicableModels.push({
        ...customerModel,
        sampleQuestions: customerModel.sampleQuestions.map(q => q.replace(/{name}/g, datasetName))
      });
    }
  }
  
  // 수치형 컬럼 확인
  const numericColumns = columns.filter(col => {
    const colType = columnTypes[col]?.type?.toLowerCase();
    return colType === 'numeric' || colType === 'number' || colType === 'integer' || colType === 'float';
  });
  
  const categoricalColumns = columns.filter(col => {
    const colType = columnTypes[col]?.type?.toLowerCase();
    return colType === 'categorical' || colType === 'string' || colType === 'category';
  });
  
  // 수치형 컬럼이 2개 이상이면 상관/회귀분석 추가
  if (numericColumns.length >= 2) {
    const corrModel = ADVANCED_STATS_MODELS.find(m => m.name === '상관 및 회귀분석');
    if (corrModel) {
      applicableModels.push({
        ...corrModel,
        sampleQuestions: corrModel.sampleQuestions.map(q => q.replace(/{name}/g, datasetName))
      });
    }
    
    // 군집분석도 추가
    const clusterModel = ADVANCED_STATS_MODELS.find(m => m.name === '군집 분석');
    if (clusterModel) {
      applicableModels.push({
        ...clusterModel,
        sampleQuestions: clusterModel.sampleQuestions.map(q => q.replace(/{name}/g, datasetName))
      });
    }
  }
  
  // 범주형 + 수치형 컬럼이 있으면 가설검정 추가
  if (categoricalColumns.length >= 1 && numericColumns.length >= 1) {
    const testModel = ADVANCED_STATS_MODELS.find(m => m.name === '가설 검정');
    if (testModel) {
      applicableModels.push({
        ...testModel,
        sampleQuestions: testModel.sampleQuestions.map(q => q.replace(/{name}/g, datasetName))
      });
    }
  }
  
  // 시간 관련 컬럼이 있으면 시계열 분석 추가
  const hasDateColumn = columns.some(col => {
    const colLower = col.toLowerCase();
    return colLower.includes('date') || colLower.includes('time') || 
           colLower.includes('날짜') || colLower.includes('일자') || colLower.includes('년') || colLower.includes('월');
  });
  
  if (hasDateColumn && numericColumns.length >= 1) {
    const tsModel = ADVANCED_STATS_MODELS.find(m => m.name === '시계열 분석');
    if (tsModel) {
      applicableModels.push({
        ...tsModel,
        sampleQuestions: tsModel.sampleQuestions.map(q => q.replace(/{name}/g, datasetName))
      });
    }
  }
  
  return applicableModels;
}

// 필수 컬럼 확인 함수: 질문에 사용되는 컬럼이 데이터셋에 존재하는지 검증
interface DomainConfigWithColumns extends DomainConfig {
  requiredColumns?: string[][]; // 각 모델별 필수 컬럼 그룹 (OR 조건)
}

const DOMAIN_CONFIGS: Record<string, DomainConfigWithColumns> = {
  health: {
    keywords: ['건강', '검진', 'health', '질환', '고혈압', '당뇨', '비만', '이상지질혈증', '심혈관', '호흡기'],
    requiredColumns: [['건강', '검진'], ['질환', '고혈압', '당뇨', '비만']],
    specialModels: [
      {
        name: "질환 분포 분석",
        description: "질환별 분포 및 빈도 분석",
        sampleQuestions: [
          "{name}에서 고혈압 판정 건수를 집계해줘",
          "{name}에서 당뇨 판정 비율을 보여줘",
          "{name}에서 비만 판정 건수와 비율을 보여줘",
          "{name}에서 이상지질혈증 판정 분포를 보여줘",
          "{name}에서 각 질환별 판정 건수를 비교해줘"
        ]
      },
      {
        name: "그룹별 질환 분석",
        description: "연령대/직업별 질환 비교",
        sampleQuestions: [
          "{name}에서 연령대별 고혈압 판정 비율을 비교해줘",
          "{name}에서 직업별 질환 분포를 보여줘",
          "{name}에서 건강등급별 질환 건수를 집계해줘",
          "{name}에서 연령대와 직업별 당뇨 판정 비율을 교차분석해줘"
        ]
      },
      {
        name: "건강등급 분석",
        description: "건강등급 분포 및 연관성",
        sampleQuestions: [
          "{name}에서 건강등급 분포를 보여줘",
          "{name}에서 연령대별 건강등급 분포를 보여줘",
          "{name}에서 직업별 건강등급 비율을 비교해줘"
        ]
      }
    ]
  },
  healthNumeric: {
    keywords: ['혈압', '혈당', 'bmi', '콜레스테롤', '체중', '키', '허리둘레', '수축기', '이완기'],
    requiredColumns: [['혈압', '혈당', 'bmi', '콜레스테롤', '체중']],
    specialModels: [
      {
        name: "건강 지표 분석",
        description: "건강 수치 통계 및 비교",
        sampleQuestions: [
          "{name}에서 연령대별 평균 혈압을 보여줘",
          "{name}에서 성별로 BMI 평균을 비교해줘",
          "{name}에서 혈당과 체중의 상관계수를 구해줘",
          "{name}에서 콜레스테롤이 가장 높은 상위 10명을 보여줘",
          "{name}에서 연령대와 성별로 건강 지표 평균을 보여줘"
        ]
      },
      {
        name: "건강 그룹별 집계",
        description: "그룹별 건강 수치 집계",
        sampleQuestions: [
          "{name}에서 연령대별 평균 BMI를 보여줘",
          "{name}에서 성별로 평균 혈압을 비교해줘",
          "{name}에서 흡연 여부별 평균 혈당을 비교해줘"
        ]
      }
    ]
  },
  transport: {
    keywords: ['철도', '교통', '역', '노선', '승차', '하차', '운송', '발매', '정기권', '출발역', '도착역'],
    requiredColumns: [['출발역', '도착역'], ['영수총액', '운송수익'], ['발매일시']],
    specialModels: [
      {
        name: "교통/철도 이용 분석",
        description: "역별, 노선별 이용 통계",
        sampleQuestions: [
          "{name}에서 출발역별 총 영수총액을 구해줘",
          "{name}에서 도착역별 이용 건수를 보여줘",
          "{name}에서 출발역과 도착역 조합별 운송수익 합계를 보여줘",
          "{name}에서 정기권여부별 평균 영수총액을 비교해줘",
          "{name}에서 연령대별 이용 건수와 평균 영수총액을 보여줘"
        ]
      },
      {
        name: "시간대별 이용 패턴",
        description: "시간/요일별 이용 통계",
        sampleQuestions: [
          "{name}에서 월별 총 영수총액 추이를 보여줘",
          "{name}에서 요일별 이용 건수를 집계해줘",
          "{name}에서 시간대별 운송수익 평균을 보여줘"
        ]
      }
    ]
  },
  customer: {
    keywords: ['고객', '구매', 'customer', 'purchase', '주문', '거래', '소비'],
    requiredColumns: [['고객', '구매'], ['매출액', '구매금액', '주문금액']],
    specialModels: [
      {
        name: "고객 구매 분석",
        description: "고객별 구매 통계",
        sampleQuestions: [
          "{name}에서 고객별 총 구매금액을 구해줘",
          "{name}에서 구매금액 기준 상위 10명 고객을 보여줘",
          "{name}에서 고객별 평균 구매금액과 구매횟수를 보여줘",
          "{name}에서 마지막 구매일이 가장 오래된 고객을 보여줘",
          "{name}에서 구매횟수가 가장 많은 고객 5명을 보여줘"
        ]
      },
      {
        name: "구매 패턴 집계",
        description: "기간/카테고리별 구매 통계",
        sampleQuestions: [
          "{name}에서 월별 총 매출을 보여줘",
          "{name}에서 요일별 평균 구매금액을 보여줘",
          "{name}에서 지역별 총 매출과 구매 건수를 보여줘",
          "{name}에서 연령대별 평균 구매금액을 비교해줘",
          "{name}에서 상품 카테고리별 매출 순위를 보여줘"
        ]
      }
    ]
  },
  sales: {
    keywords: ['매출', 'sales', '판매', '수익', 'revenue', '이익'],
    requiredColumns: [['매출', '판매', '수익']],
    specialModels: [
      {
        name: "매출 통계",
        description: "매출 집계 및 추이",
        sampleQuestions: [
          "{name}에서 월별 총 매출을 보여줘",
          "{name}에서 제품별 매출 합계를 구해줘",
          "{name}에서 매출 상위 10개 제품을 보여줘",
          "{name}에서 지역별 평균 매출을 비교해줘"
        ]
      }
    ]
  },
  survey: {
    keywords: ['설문', 'survey', '응답', '만족도', '평가'],
    specialModels: [
      {
        name: "설문 결과 분석",
        description: "설문 응답 집계",
        sampleQuestions: [
          "{name}에서 항목별 평균 점수를 보여줘",
          "{name}에서 그룹별 만족도 평균을 비교해줘",
          "{name}에서 응답 분포를 보여줘"
        ]
      }
    ]
  }
};

// 컬럼 존재 여부 확인 (부분 매칭)
function hasRequiredColumn(columns: string[], requiredKeywords: string[]): boolean {
  const normalizedColumns = columns.map(c => c.toLowerCase());
  return requiredKeywords.some(keyword => 
    normalizedColumns.some(col => col.includes(keyword.toLowerCase()))
  );
}

// 도메인별 필수 컬럼 검증
function validateDomainColumns(columns: string[], config: DomainConfigWithColumns): boolean {
  if (!config.requiredColumns || config.requiredColumns.length === 0) {
    return true; // 필수 컬럼 정의가 없으면 통과
  }
  // 각 필수 컬럼 그룹 중 최소 하나는 매칭되어야 함
  return config.requiredColumns.some(group => hasRequiredColumn(columns, group));
}

function detectDomain(datasetName: string, columns: string[]): string | null {
  const normalizedName = datasetName.toLowerCase();
  const normalizedColumns = columns.map(c => c.toLowerCase()).join(' ');
  const combined = `${normalizedName} ${normalizedColumns}`;
  
  // 우선순위 1: 컬럼 기반 매칭 (transport 도메인 우선 검사)
  // 출발역/도착역이 있으면 무조건 transport
  if (hasRequiredColumn(columns, ['출발역', '도착역'])) {
    return 'transport';
  }
  
  // 우선순위 2: 키워드 + 컬럼 검증 조합
  const domainScores: { domain: string; score: number; hasColumns: boolean }[] = [];
  
  for (const [domain, config] of Object.entries(DOMAIN_CONFIGS)) {
    const matchCount = config.keywords.filter(kw => combined.includes(kw)).length;
    const hasColumns = validateDomainColumns(columns, config);
    
    if (matchCount >= 2 && hasColumns) {
      domainScores.push({ domain, score: matchCount + 10, hasColumns }); // 컬럼 검증 통과 시 보너스
    } else if (matchCount >= 2) {
      domainScores.push({ domain, score: matchCount, hasColumns });
    }
  }
  
  // 가장 높은 점수의 도메인 선택 (컬럼 검증 통과한 것 우선)
  if (domainScores.length > 0) {
    domainScores.sort((a, b) => {
      if (a.hasColumns !== b.hasColumns) return a.hasColumns ? -1 : 1;
      return b.score - a.score;
    });
    return domainScores[0].domain;
  }
  
  // 우선순위 3: 이름 기반 매칭 + 컬럼 검증
  for (const [domain, config] of Object.entries(DOMAIN_CONFIGS)) {
    if (config.keywords.some(kw => normalizedName.includes(kw))) {
      if (validateDomainColumns(columns, config)) {
        return domain;
      }
    }
  }
  
  return null;
}

function generateAutoQuestions(dataset: AnalysisDataset): StatModel[] {
  const models: StatModel[] = [];
  const columns = dataset.columns || [];
  const columnTypes = dataset.columnTypes || {};
  const datasetName = dataset.name;

  const numericColumns = columns.filter(col => {
    const colType = columnTypes[col]?.type?.toLowerCase();
    return colType === 'numeric' || colType === 'number' || colType === 'integer' || colType === 'float';
  });
  
  const categoricalColumns = columns.filter(col => {
    const colType = columnTypes[col]?.type?.toLowerCase();
    return colType === 'categorical' || colType === 'string' || colType === 'category';
  });

  const domain = detectDomain(datasetName, columns);
  
  if (domain && DOMAIN_CONFIGS[domain]) {
    const domainModels = DOMAIN_CONFIGS[domain].specialModels.map(model => ({
      ...model,
      sampleQuestions: model.sampleQuestions.map(q => q.replace(/{name}/g, datasetName))
    }));
    models.push(...domainModels);
  }

  // 실제 컬럼이 있을 때만 해당 컬럼 사용 (플레이스홀더 사용 금지)
  const num1 = numericColumns[0];
  const num2 = numericColumns[1];
  const num3 = numericColumns[2];
  const cat1 = categoricalColumns[0];
  const cat2 = categoricalColumns[1];

  // ★ 기본 데이터 탐색: 항상 결과가 나오는 SQL 친화적 질문들
  models.push({
    name: "데이터 탐색",
    description: "데이터 구조와 내용 확인",
    sampleQuestions: [
      `${datasetName}의 전체 데이터 건수는?`,
      `${datasetName}에서 처음 10개 행을 보여줘`,
      ...(cat1 ? [`${datasetName}의 ${cat1} 값 종류와 각 개수를 보여줘`] : []),
      ...(cat1 ? [`${datasetName}에서 ${cat1}별 개수를 집계해줘`] : []),
    ]
  });

  // ★ 기본 통계: 수치형 컬럼이 있을 때만 - SQL 집계 함수 사용
  if (num1) {
    models.push({
      name: "기본 통계",
      description: "평균, 합계, 최대/최소값 집계",
      sampleQuestions: [
        `${datasetName}의 ${num1} 평균, 최대, 최소값을 구해줘`,
        `${datasetName}의 ${num1} 합계는 얼마야?`,
        `${datasetName}에서 ${num1}이 가장 높은 상위 5개를 보여줘`,
        `${datasetName}에서 ${num1}이 가장 낮은 하위 5개를 보여줘`,
        ...(cat1 ? [`${datasetName}에서 ${cat1}별 ${num1} 평균을 구해줘`] : []),
      ]
    });
  }

  // ★ 그룹별 집계: 범주형 + 수치형 - SQL GROUP BY 친화적
  if (cat1 && num1) {
    models.push({
      name: "그룹별 집계",
      description: "범주별 수치 합계와 평균",
      sampleQuestions: [
        `${datasetName}에서 ${cat1}별 ${num1} 합계를 구해줘`,
        `${datasetName}에서 ${cat1}별 ${num1} 평균과 개수를 보여줘`,
        `${datasetName}에서 ${cat1}별 ${num1} 합계 순으로 정렬해서 보여줘`,
        ...(num2 ? [`${datasetName}에서 ${cat1}별 ${num1} 합계와 ${num2} 평균을 함께 보여줘`] : []),
      ]
    });
  }

  // ★ 상관관계: 수치형 2개 이상 - SQL CORR 함수
  if (num1 && num2) {
    models.push({
      name: "상관관계 분석",
      description: "두 수치 컬럼의 상관계수 계산",
      sampleQuestions: [
        `${datasetName}에서 ${num1}와 ${num2}의 상관계수를 계산해줘`,
        `${datasetName}에서 ${num1}이 높을수록 ${num2}도 높은지 확인해줘`,
        ...(cat1 ? [`${datasetName}에서 ${cat1}별로 ${num1}와 ${num2} 상관계수를 구해줘`] : []),
      ]
    });
  }

  // ★ 그룹 비교: 범주형 + 수치형 - SQL 기반 평균 비교
  if (cat1 && num1) {
    models.push({
      name: "그룹 비교",
      description: "그룹별 평균 차이 확인",
      sampleQuestions: [
        `${datasetName}에서 ${cat1}별 ${num1} 평균을 비교해줘`,
        `${datasetName}에서 ${cat1}별 ${num1} 최대값과 최소값을 비교해줘`,
        `${datasetName}에서 어떤 ${cat1}의 ${num1}이 가장 높아?`,
      ]
    });
  }

  // ★ 교차분석: 범주형 2개 이상 - SQL COUNT + GROUP BY
  if (cat1 && cat2) {
    models.push({
      name: "교차분석",
      description: "두 범주형 변수 간 빈도표",
      sampleQuestions: [
        `${datasetName}에서 ${cat1}와 ${cat2}별 개수를 교차표로 보여줘`,
        `${datasetName}에서 ${cat1}별로 ${cat2} 분포를 보여줘`,
        `${datasetName}에서 ${cat1}와 ${cat2}의 조합별 건수를 집계해줘`,
      ]
    });
  }

  // ★ 순위/정렬: 수치형 컬럼 - SQL ORDER BY
  if (num1) {
    models.push({
      name: "순위 분석",
      description: "수치 기준 상위/하위 데이터",
      sampleQuestions: [
        `${datasetName}에서 ${num1} 기준 상위 10개를 보여줘`,
        `${datasetName}에서 ${num1} 기준 하위 10개를 보여줘`,
        ...(cat1 ? [`${datasetName}에서 ${cat1}별로 ${num1}이 가장 높은 데이터를 보여줘`] : []),
      ]
    });
  }

  // ★ 분포 분석: 수치형 컬럼 - SQL 집계 기반
  if (num1) {
    models.push({
      name: "분포 분석",
      description: "값의 분포 및 통계량",
      sampleQuestions: [
        `${datasetName}의 ${num1} 값 분포를 보여줘`,
        `${datasetName}에서 ${num1}의 평균, 표준편차, 최소, 최대값을 구해줘`,
        ...(num2 ? [`${datasetName}에서 ${num1}와 ${num2}의 기술통계를 보여줘`] : []),
      ]
    });
  }

  const uniqueModels: StatModel[] = [];
  const seenNames = new Set<string>();
  for (const model of models) {
    if (!seenNames.has(model.name)) {
      seenNames.add(model.name);
      uniqueModels.push(model);
    }
  }

  return uniqueModels;
}

// NLP 분석 대상 텍스트 컬럼 감지
function detectTextColumns(dataset: AnalysisDataset): string[] {
  const columns = dataset.columns || [];
  const columnTypes = dataset.columnTypes || {};

  const typedTextCols = columns.filter(col => {
    const colType = columnTypes[col]?.type?.toLowerCase();
    return colType === 'string' || colType === 'text' || colType === 'categorical' || colType === 'category' || colType === 'varchar';
  });

  const nameBased = columns.filter(col => {
    const c = col.toLowerCase();
    return (
      c.includes('내용') || c.includes('텍스트') || c.includes('설명') ||
      c.includes('민원') || c.includes('의견') || c.includes('comment') ||
      c.includes('text') || c.includes('content') || c.includes('desc') ||
      c.includes('review') || c.includes('note') || c.includes('feedback') ||
      c.includes('message') || c.includes('body') || c.includes('subject') ||
      c.includes('제목') || c.includes('본문') || c.includes('메모') ||
      c.includes('답변') || c.includes('요청') || c.includes('문의')
    );
  });

  return [...new Set([...typedTextCols, ...nameBased])].slice(0, 3);
}

// NLP 분석 질문 생성 (데이터셋 기반)
function generateNlpQuestions(dataset: AnalysisDataset): StatModel[] {
  const datasetName = dataset.name;
  const textColumns = detectTextColumns(dataset);
  if (textColumns.length === 0) return [];

  const col = textColumns[0];
  return [
    {
      name: "텍스트 기본 분석",
      description: "단어 빈도 및 TF-IDF 키워드 추출",
      sampleQuestions: [
        `${datasetName}의 ${col}에서 자주 나오는 단어를 분석해줘`,
        `${datasetName}의 ${col} 텍스트 빈도 분석을 해줘`,
        `${datasetName}에서 ${col} 핵심 키워드를 TF-IDF로 추출해줘`,
        ...(textColumns[1] ? [`${datasetName}의 ${textColumns[1]} 단어 빈도를 분석해줘`] : [])
      ]
    },
    {
      name: "감성 분석",
      description: "긍정/부정 키워드 및 감성 비율 분석",
      sampleQuestions: [
        `${datasetName}의 ${col}에서 감성 분석(긍정/부정)을 해줘`,
        `${datasetName}에서 ${col} 긍정 키워드와 부정 키워드를 분석해줘`,
        `${datasetName}의 ${col} 텍스트 감성 분석 결과를 보여줘`
      ]
    },
    {
      name: "토픽 모델링",
      description: "LDA 기반 주제 자동 분류",
      sampleQuestions: [
        `${datasetName}의 ${col}에서 주요 토픽을 추출해줘`,
        `${datasetName}에서 ${col} 텍스트 토픽 모델링(LDA)을 수행해줘`,
        `${datasetName}의 ${col}에서 5개 주제를 추출해줘`
      ]
    },
    {
      name: "연관어 분석",
      description: "공기어 및 PMI 기반 연관어 네트워크",
      sampleQuestions: [
        `${datasetName}의 ${col}에서 연관어를 분석해줘`,
        `${datasetName}에서 ${col} 텍스트의 공기어 네트워크를 보여줘`,
        `${datasetName}의 ${col}에서 핵심어와 함께 자주 등장하는 단어를 찾아줘`
      ]
    },
    {
      name: "키워드 트렌드",
      description: "기간별 키워드 등장 추이 분석",
      sampleQuestions: [
        `${datasetName}의 ${col} 키워드 트렌드를 분석해줘`,
        `${datasetName}에서 ${col} 텍스트의 시간대별 키워드 변화를 보여줘`,
        `${datasetName}의 ${col} 월별 키워드 트렌드를 분석해줘`
      ]
    },
    {
      name: "개체명 인식(NER)",
      description: "날짜·기관명·지역·담당자·수치 엔티티 추출",
      sampleQuestions: [
        `${datasetName}의 ${col}에서 개체명(NER)을 인식해줘`,
        `${datasetName}에서 ${col} 텍스트의 기관명, 날짜, 지역을 추출해줘`,
        `${datasetName}의 ${col} 엔티티 분석 결과를 보여줘`
      ]
    }
  ];
}

function generateSasModelQuestions(sasModel: SasModel): SasModelWithQuestions {
  const questions: string[] = [];
  
  switch (sasModel.id) {
    case 'sas_001': // 로지스틱 회귀
      questions.push(
        "SAS 로지스틱 회귀 분석으로 이진 분류 예측 모델을 만들어주세요.",
        "SAS를 사용하여 고객 이탈 예측을 위한 로지스틱 회귀 분석을 수행해주세요.",
        "SAS 로지스틱 회귀로 위험 요인의 오즈비(Odds Ratio)를 계산해주세요.",
        "SAS에서 로지스틱 회귀 모델의 ROC 곡선과 AUC 값을 분석해주세요.",
        "SAS 로지스틱 회귀로 예측 확률과 분류 정확도를 평가해주세요."
      );
      break;
    case 'sas_002': // 선형 회귀
      questions.push(
        "SAS 선형 회귀 분석으로 연속형 변수 예측 모델을 만들어주세요.",
        "SAS를 사용하여 매출 예측을 위한 다중 선형 회귀 분석을 수행해주세요.",
        "SAS 선형 회귀로 독립변수의 회귀계수와 유의성을 분석해주세요.",
        "SAS에서 선형 회귀 모델의 R² 값과 잔차를 분석해주세요.",
        "SAS 선형 회귀로 다중공선성 진단(VIF)을 수행해주세요."
      );
      break;
    case 'sas_003': // 상관 분석
      questions.push(
        "SAS 상관 분석으로 변수들 간의 상관관계를 분석해주세요.",
        "SAS를 사용하여 피어슨 상관계수와 유의수준을 계산해주세요.",
        "SAS 상관 분석으로 상관 행렬(Correlation Matrix)을 생성해주세요.",
        "SAS에서 스피어만 순위 상관계수를 분석해주세요.",
        "SAS 상관 분석으로 주요 변수 간의 관계 패턴을 시각화해주세요."
      );
      break;
    default:
      questions.push(
        `SAS ${sasModel.name} 분석을 실행해주세요.`,
        `SAS ${sasModel.name}으로 데이터를 분석해주세요.`,
        `SAS ${sasModel.name} 결과를 해석해주세요.`
      );
  }
  
  return {
    ...sasModel,
    sampleQuestions: questions
  };
}

function QuestionItem({ text, bgClass, badge, recommendation }: { text: string; bgClass: string; badge?: ReactNode; recommendation?: RecommendationSelection }) {
  const { setPendingQuestion } = useChatInput();
  return (
    <button
      className={cn(
        "w-full text-left text-[11px] px-2 py-1.5 rounded hover-elevate cursor-pointer leading-relaxed",
        bgClass
      )}
      onClick={() => setPendingQuestion(recommendation ?? text)}
      data-testid="button-apply-question"
      title="클릭하여 입력창에 적용"
    >
      {badge && <span className="inline-flex items-center mr-1.5 align-middle">{badge}</span>}
      {text}
    </button>
  );
}

// 섹션 타입 정의 (아코디언 스타일 - 단일 선택)
type SectionType = 'datasets' | 'sas' | 'r' | 'advanced' | 'nlp' | 'ai' | null;

export function AnalysisHelpSection() {
  const [isOpen, setIsOpen] = useState(false);
  // 아코디언 스타일: 하나의 상위 섹션만 열림
  const [activeSection, setActiveSection] = useState<SectionType>(null);
  const [openDatasetId, setOpenDatasetId] = useState<string | null>(null);
  const [openModelIndex, setOpenModelIndex] = useState<Record<string, number | null>>({});
  const [openSasModelIndex, setOpenSasModelIndex] = useState<string | null>(null);
  const [openRModuleIndex, setOpenRModuleIndex] = useState<string | null>(null);
  const [openAdvancedDatasetId, setOpenAdvancedDatasetId] = useState<string | null>(null);
  const [openAdvancedModelIndex, setOpenAdvancedModelIndex] = useState<Record<string, number | null>>({});
  const [openNlpDatasetId, setOpenNlpDatasetId] = useState<string | null>(null);
  const [openNlpModelIndex, setOpenNlpModelIndex] = useState<Record<string, number | null>>({});
  const [selectedAIDatasetId, setSelectedAIDatasetId] = useState<string | null>(null);
  
  // 섹션 토글 (아코디언 스타일 - 다른 섹션 자동 축소)
  const toggleSection = (section: SectionType) => {
    if (activeSection === section) {
      setActiveSection(null);
    } else {
      setActiveSection(section);
      // 모든 하위 항목 완전 초기화 (아코디언 동작 보장)
      setOpenDatasetId(null);
      setOpenModelIndex({});
      setOpenSasModelIndex(null);
      setOpenRModuleIndex(null);
      setOpenAdvancedDatasetId(null);
      setOpenAdvancedModelIndex({});
      setOpenNlpDatasetId(null);
      setOpenNlpModelIndex({});
      // AI 섹션이 아닌 경우 선택된 AI 데이터셋도 초기화
      if (section !== 'ai') {
        setSelectedAIDatasetId(null);
      }
    }
  };

  const { data: allDatasets = [], isLoading } = useQuery<AnalysisDataset[]>({
    queryKey: ["/api/analysis-datasets"],
    enabled: isOpen,
  });

  // 분석 도움말 표시 필터:
  // - helpEnabled === true (기본값): 항상 표시
  // - helpEnabled === false + metricCount > 0: 표시 (메트릭 기반)
  // - helpEnabled === false + metricCount === 0: 숨김
  const datasets = datasetsVisibleInAnalysisHelp(allDatasets);

  // AI 생성 질문 조회 (선택된 데이터셋)
  const { data: aiSuggestions, isLoading: isLoadingAI, refetch: refetchAI } = useQuery<AISuggestionsResponse>({
    queryKey: [selectedAIDatasetId ? analysisSuggestionsUrl(selectedAIDatasetId) : ""],
    enabled: activeSection === 'ai' && selectedAIDatasetId !== null,
    staleTime: 5 * 60 * 1000,
  });

  // SAS 연계 상태 확인
  const { data: sasStatus } = useQuery<SasStatus>({
    queryKey: ["/api/sas/status"],
    enabled: isOpen,
  });

  // R 모듈 목록 조회 (승인되고 활성화된 모듈만)
  const { data: rModules = [] } = useQuery<RModule[]>({
    queryKey: ["/api/r-modules/available"],
    enabled: isOpen,
  });

  // SAS가 활성화되고 사용 가능한 경우에만 모델 목록 조회
  const isSasAvailable = sasStatus?.enabled && sasStatus?.available;
  
  const { data: sasModels = [] } = useQuery<SasModel[]>({
    queryKey: ["/api/sas/models"],
    enabled: isOpen && isSasAvailable,
  });

  const sasModelsWithQuestions = useMemo(() => {
    if (!isSasAvailable) return [];
    return sasModels.map(generateSasModelQuestions);
  }, [sasModels, isSasAvailable]);

  // R 모듈 질문 생성
  const rModulesWithQuestions = useMemo(() => {
    return rModules.filter(m => m.isActive && m.status === 'approved').map(generateRModuleQuestions);
  }, [rModules]);

  const datasetModels = useMemo(() => {
    const result: Record<string, { models: StatModel[]; domain: string | null }> = {};
    for (const dataset of datasets) {
      const domain = detectDomain(dataset.name, dataset.columns || []);
      const models = generateAutoQuestions(dataset);
      result[dataset.id] = { models, domain };
    }
    return result;
  }, [datasets]);

  // 고급통계 분석 모델 (데이터셋별)
  const advancedStatsModels = useMemo(() => {
    const result: Record<string, StatModel[]> = {};
    for (const dataset of datasets) {
      result[dataset.id] = generateAdvancedStatsQuestions(dataset);
    }
    return result;
  }, [datasets]);

  // NLP 분석 모델 (데이터셋별 - 텍스트 컬럼이 있는 경우만)
  const nlpAnalysisModels = useMemo(() => {
    const result: Record<string, StatModel[]> = {};
    for (const dataset of datasets) {
      const models = generateNlpQuestions(dataset);
      if (models.length > 0) result[dataset.id] = models;
    }
    return result;
  }, [datasets]);

  // NLP 섹션에 텍스트 컬럼이 있는 데이터셋 존재 여부
  const hasNlpDatasets = Object.keys(nlpAnalysisModels).length > 0;

  const toggleDataset = (id: string) => {
    setOpenDatasetId(openDatasetId === id ? null : id);
  };

  const toggleModel = (datasetId: string, modelIdx: number) => {
    setOpenModelIndex(prev => ({
      ...prev,
      [datasetId]: prev[datasetId] === modelIdx ? null : modelIdx
    }));
  };

  const toggleAdvancedModel = (datasetId: string, modelIdx: number) => {
    setOpenAdvancedModelIndex(prev => ({
      ...prev,
      [datasetId]: prev[datasetId] === modelIdx ? null : modelIdx
    }));
  };

  const toggleNlpModel = (datasetId: string, modelIdx: number) => {
    setOpenNlpModelIndex(prev => ({
      ...prev,
      [datasetId]: prev[datasetId] === modelIdx ? null : modelIdx
    }));
  };

  const getDomainLabel = (domain: string | null): string => {
    switch (domain) {
      case 'health': return '건강';
      case 'customer': return '고객';
      case 'sales': return '매출';
      case 'survey': return '설문';
      default: return '';
    }
  };

  return (
    <div className="border-t">
      <Collapsible open={isOpen} onOpenChange={setIsOpen}>
        <CollapsibleTrigger asChild>
          <button
            className="flex w-full items-center justify-between px-4 py-3 text-sm font-medium hover-elevate"
            data-testid="button-analysis-help-toggle"
          >
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4" />
              <span>분석 도움말</span>
              <Badge variant="secondary" className="text-[10px] px-1.5 py-0 flex items-center gap-1">
                <Sparkles className="h-2.5 w-2.5" />
                자동생성
              </Badge>
            </div>
            {isOpen ? (
              <ChevronDown className="h-4 w-4" />
            ) : (
              <ChevronRight className="h-4 w-4" />
            )}
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="px-3 pb-3 space-y-2">
            {isLoading ? (
              <div className="text-sm text-muted-foreground py-2 text-center">
                로딩 중...
              </div>
            ) : datasets.length === 0 && sasModelsWithQuestions.length === 0 ? (
              <div className="text-sm text-muted-foreground py-2 text-center">
                등록된 분석 데이터가 없습니다.
              </div>
            ) : (
              <>
                {/* 데이터셋 분석 섹션 */}
                {datasets.length > 0 && (
                  <Collapsible
                    open={activeSection === 'datasets'}
                    onOpenChange={() => toggleSection('datasets')}
                  >
                    <CollapsibleTrigger asChild>
                      <button
                        className="flex w-full items-center justify-between px-3 py-2 text-sm rounded-md hover-elevate border border-muted"
                        data-testid="button-datasets-help-section"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Database className="h-3 w-3 text-muted-foreground shrink-0" />
                          <span className="truncate">데이터셋 분석</span>
                          <Badge variant="outline" className="text-[10px] px-1 py-0 shrink-0">
                            {datasets.length}개
                          </Badge>
                        </div>
                        {activeSection === 'datasets' ? (
                          <ChevronDown className="h-3 w-3 shrink-0" />
                        ) : (
                          <ChevronRight className="h-3 w-3 shrink-0" />
                        )}
                      </button>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <div className="pl-2 pr-1 py-2 space-y-1">
                {datasets.map((dataset) => {
                  const { models: modelsWithQuestions, domain } = datasetModels[dataset.id] || { models: [], domain: null };
                  const domainLabel = getDomainLabel(domain);
                  
                  return (
                    <Collapsible
                      key={dataset.id}
                      open={openDatasetId === dataset.id}
                      onOpenChange={() => toggleDataset(dataset.id)}
                    >
                      <CollapsibleTrigger asChild>
                        <button
                          className="flex w-full items-center justify-between px-2 py-1.5 text-xs rounded hover-elevate"
                          data-testid={`button-dataset-help-${dataset.id}`}
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <Database className="h-3 w-3 text-muted-foreground shrink-0" />
                            <span className="truncate">{dataset.name}</span>
                            {domainLabel && (
                              <Badge variant="outline" className="text-[10px] px-1 py-0 shrink-0 text-primary border-primary/30">
                                {domainLabel}
                              </Badge>
                            )}
                            <Badge variant="secondary" className="text-[10px] px-1 py-0 shrink-0">
                              {dataset.rowCount}행
                            </Badge>
                          </div>
                          {openDatasetId === dataset.id ? (
                            <ChevronDown className="h-3 w-3 shrink-0" />
                          ) : (
                            <ChevronRight className="h-3 w-3 shrink-0" />
                          )}
                        </button>
                      </CollapsibleTrigger>
                      <CollapsibleContent>
                        <div className="pl-2 pr-1 py-2 space-y-1">
                          {modelsWithQuestions.map((model, modelIdx) => (
                            <Collapsible
                              key={modelIdx}
                              open={openModelIndex[dataset.id] === modelIdx}
                              onOpenChange={() => toggleModel(dataset.id, modelIdx)}
                            >
                              <CollapsibleTrigger asChild>
                                <button
                                  className="flex w-full items-center justify-between px-2 py-1.5 text-xs rounded hover-elevate"
                                  data-testid={`button-model-${dataset.id}-${modelIdx}`}
                                >
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <BarChart3 className="h-3 w-3 text-primary shrink-0" />
                                    <span className="font-medium truncate">{model.name}</span>
                                    <Badge variant="outline" className="text-[10px] px-1 py-0 shrink-0">
                                      {model.sampleQuestions.length}
                                    </Badge>
                                  </div>
                                  {openModelIndex[dataset.id] === modelIdx ? (
                                    <ChevronDown className="h-3 w-3 shrink-0" />
                                  ) : (
                                    <ChevronRight className="h-3 w-3 shrink-0" />
                                  )}
                                </button>
                              </CollapsibleTrigger>
                              <CollapsibleContent>
                                <div className="pl-4 pr-1 py-1 space-y-1">
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <p className="text-[10px] text-muted-foreground mb-1 cursor-help truncate">
                                        {model.description}
                                      </p>
                                    </TooltipTrigger>
                                    <TooltipContent side="right">
                                      <p className="text-xs">{model.description}</p>
                                    </TooltipContent>
                                  </Tooltip>
                                  {model.sampleQuestions.map((question, qIdx) => (
                                    <QuestionItem
                                      key={qIdx}
                                      text={question}
                                      bgClass="bg-muted/50"
                                    />
                                  ))}
                                </div>
                              </CollapsibleContent>
                            </Collapsible>
                          ))}
                        </div>
                      </CollapsibleContent>
                    </Collapsible>
                  );
                })}
                      </div>
                    </CollapsibleContent>
                  </Collapsible>
                )}

                {sasModelsWithQuestions.length > 0 && (
                  <Collapsible
                    open={activeSection === 'sas'}
                    onOpenChange={() => toggleSection('sas')}
                  >
                    <CollapsibleTrigger asChild>
                      <button
                        className="flex w-full items-center justify-between px-3 py-2 text-sm rounded-md hover-elevate border border-purple-200 dark:border-purple-900 bg-purple-50/50 dark:bg-purple-950/20"
                        data-testid="button-sas-help-section"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Server className="h-3 w-3 text-purple-600 dark:text-purple-400 shrink-0" />
                          <span className="truncate text-purple-700 dark:text-purple-300">SAS Viya 분석</span>
                          <Badge variant="outline" className="text-[10px] px-1 py-0 shrink-0 text-purple-600 border-purple-300 dark:text-purple-400 dark:border-purple-700">
                            {sasModelsWithQuestions.length}개 모델
                          </Badge>
                        </div>
                        {activeSection === 'sas' ? (
                          <ChevronDown className="h-3 w-3 shrink-0" />
                        ) : (
                          <ChevronRight className="h-3 w-3 shrink-0" />
                        )}
                      </button>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <div className="pl-2 pr-1 py-2 space-y-1">
                        {sasModelsWithQuestions.map((sasModel) => (
                          <Collapsible
                            key={sasModel.id}
                            open={openSasModelIndex === sasModel.id}
                            onOpenChange={() => setOpenSasModelIndex(openSasModelIndex === sasModel.id ? null : sasModel.id)}
                          >
                            <CollapsibleTrigger asChild>
                              <button
                                className="flex w-full items-center justify-between px-2 py-1.5 text-xs rounded hover-elevate"
                                data-testid={`button-sas-model-${sasModel.id}`}
                              >
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <Server className="h-3 w-3 text-purple-500 shrink-0" />
                                  <span className="font-medium truncate">{sasModel.name}</span>
                                  <Badge variant="outline" className="text-[10px] px-1 py-0 shrink-0">
                                    {sasModel.sampleQuestions.length}
                                  </Badge>
                                </div>
                                {openSasModelIndex === sasModel.id ? (
                                  <ChevronDown className="h-3 w-3 shrink-0" />
                                ) : (
                                  <ChevronRight className="h-3 w-3 shrink-0" />
                                )}
                              </button>
                            </CollapsibleTrigger>
                            <CollapsibleContent>
                              <div className="pl-4 pr-1 py-1 space-y-1">
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <p className="text-[10px] text-muted-foreground mb-1 cursor-help truncate">
                                      {sasModel.description}
                                    </p>
                                  </TooltipTrigger>
                                  <TooltipContent side="right">
                                    <p className="text-xs">{sasModel.description}</p>
                                  </TooltipContent>
                                </Tooltip>
                                <p className="text-[9px] text-muted-foreground font-mono mb-2 truncate">
                                  {sasModel.program}
                                </p>
                                {sasModel.sampleQuestions.map((question, qIdx) => (
                                  <QuestionItem
                                    key={qIdx}
                                    text={question}
                                    bgClass="bg-purple-50/50 dark:bg-purple-950/30"
                                  />
                                ))}
                              </div>
                            </CollapsibleContent>
                          </Collapsible>
                        ))}
                      </div>
                    </CollapsibleContent>
                  </Collapsible>
                )}

                {/* R 분석 섹션 */}
                {rModulesWithQuestions.length > 0 && (
                  <Collapsible
                    open={activeSection === 'r'}
                    onOpenChange={() => toggleSection('r')}
                  >
                    <CollapsibleTrigger asChild>
                      <button
                        className="flex w-full items-center justify-between px-3 py-2 text-sm rounded-md hover-elevate border border-blue-200 dark:border-blue-900 bg-blue-50/50 dark:bg-blue-950/20"
                        data-testid="button-r-help-section"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Code2 className="h-3 w-3 text-blue-600 dark:text-blue-400 shrink-0" />
                          <span className="truncate text-blue-700 dark:text-blue-300">R 분석</span>
                          <Badge variant="outline" className="text-[10px] px-1 py-0 shrink-0 text-blue-600 border-blue-300 dark:text-blue-400 dark:border-blue-700">
                            {rModulesWithQuestions.length}개 모듈
                          </Badge>
                        </div>
                        {activeSection === 'r' ? (
                          <ChevronDown className="h-3 w-3 shrink-0" />
                        ) : (
                          <ChevronRight className="h-3 w-3 shrink-0" />
                        )}
                      </button>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <div className="pl-2 pr-1 py-2 space-y-1">
                        {rModulesWithQuestions.map((rModule) => (
                          <Collapsible
                            key={rModule.id}
                            open={openRModuleIndex === rModule.id}
                            onOpenChange={() => setOpenRModuleIndex(openRModuleIndex === rModule.id ? null : rModule.id)}
                          >
                            <CollapsibleTrigger asChild>
                              <button
                                className="flex w-full items-center justify-between px-2 py-1.5 text-xs rounded hover-elevate"
                                data-testid={`button-r-module-${rModule.id}`}
                              >
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <Code2 className="h-3 w-3 text-blue-500 shrink-0" />
                                  <span className="font-medium truncate">{rModule.name}</span>
                                  <Badge variant="outline" className="text-[10px] px-1 py-0 shrink-0 text-muted-foreground">
                                    {rModule.category}
                                  </Badge>
                                </div>
                                {openRModuleIndex === rModule.id ? (
                                  <ChevronDown className="h-3 w-3 shrink-0" />
                                ) : (
                                  <ChevronRight className="h-3 w-3 shrink-0" />
                                )}
                              </button>
                            </CollapsibleTrigger>
                            <CollapsibleContent>
                              <div className="pl-4 pr-1 py-1 space-y-1">
                                {rModule.description && (
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <p className="text-[10px] text-muted-foreground mb-1 cursor-help truncate">
                                        {rModule.description}
                                      </p>
                                    </TooltipTrigger>
                                    <TooltipContent side="right">
                                      <p className="text-xs">{rModule.description}</p>
                                    </TooltipContent>
                                  </Tooltip>
                                )}
                                <p className="text-[9px] text-muted-foreground font-mono mb-2 truncate">
                                  함수: {rModule.entryFunction.includes('(') ? rModule.entryFunction : `${rModule.entryFunction}()`}
                                </p>
                                {rModule.sampleQuestions.map((question, qIdx) => (
                                  <QuestionItem
                                    key={qIdx}
                                    text={question}
                                    bgClass="bg-blue-50/50 dark:bg-blue-950/30"
                                  />
                                ))}
                              </div>
                            </CollapsibleContent>
                          </Collapsible>
                        ))}
                      </div>
                    </CollapsibleContent>
                  </Collapsible>
                )}

                {/* 고급통계 분석 섹션 */}
                {datasets.length > 0 && (
                  <Collapsible
                    open={activeSection === 'advanced'}
                    onOpenChange={() => toggleSection('advanced')}
                  >
                    <CollapsibleTrigger asChild>
                      <button
                        className="flex w-full items-center justify-between px-3 py-2 text-sm rounded-md hover-elevate border border-green-200 dark:border-green-900 bg-green-50/50 dark:bg-green-950/20"
                        data-testid="button-advanced-stats-section"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <FlaskConical className="h-3 w-3 text-green-600 dark:text-green-400 shrink-0" />
                          <span className="truncate text-green-700 dark:text-green-300">고급통계 분석</span>
                          <Badge variant="outline" className="text-[10px] px-1 py-0 shrink-0 text-green-600 border-green-300 dark:text-green-400 dark:border-green-700">
                            Python
                          </Badge>
                        </div>
                        {activeSection === 'advanced' ? (
                          <ChevronDown className="h-3 w-3 shrink-0" />
                        ) : (
                          <ChevronRight className="h-3 w-3 shrink-0" />
                        )}
                      </button>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <div className="pl-2 pr-1 py-2 space-y-1">
                        {datasets.map((dataset) => {
                          const advancedModels = advancedStatsModels[dataset.id] || [];
                          if (advancedModels.length === 0) return null;
                          
                          return (
                            <Collapsible
                              key={dataset.id}
                              open={openAdvancedDatasetId === dataset.id}
                              onOpenChange={() => setOpenAdvancedDatasetId(openAdvancedDatasetId === dataset.id ? null : dataset.id)}
                            >
                              <CollapsibleTrigger asChild>
                                <button
                                  className="flex w-full items-center justify-between px-2 py-1.5 text-xs rounded hover-elevate"
                                  data-testid={`button-advanced-dataset-${dataset.id}`}
                                >
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <Database className="h-3 w-3 text-green-500 shrink-0" />
                                    <span className="font-medium truncate">{dataset.name}</span>
                                    <Badge variant="outline" className="text-[10px] px-1 py-0 shrink-0">
                                      {advancedModels.length}개 분석
                                    </Badge>
                                  </div>
                                  {openAdvancedDatasetId === dataset.id ? (
                                    <ChevronDown className="h-3 w-3 shrink-0" />
                                  ) : (
                                    <ChevronRight className="h-3 w-3 shrink-0" />
                                  )}
                                </button>
                              </CollapsibleTrigger>
                              <CollapsibleContent>
                                <div className="pl-2 pr-1 py-1 space-y-1">
                                  {advancedModels.map((model, modelIdx) => (
                                    <Collapsible
                                      key={modelIdx}
                                      open={openAdvancedModelIndex[dataset.id] === modelIdx}
                                      onOpenChange={() => toggleAdvancedModel(dataset.id, modelIdx)}
                                    >
                                      <CollapsibleTrigger asChild>
                                        <button
                                          className="flex w-full items-center justify-between px-2 py-1.5 text-xs rounded hover-elevate"
                                          data-testid={`button-advanced-model-${dataset.id}-${modelIdx}`}
                                        >
                                          <div className="flex items-center gap-1.5 min-w-0">
                                            <FlaskConical className="h-3 w-3 text-green-500 shrink-0" />
                                            <span className="font-medium truncate">{model.name}</span>
                                            <Badge variant="outline" className="text-[10px] px-1 py-0 shrink-0">
                                              {model.sampleQuestions.length}
                                            </Badge>
                                          </div>
                                          {openAdvancedModelIndex[dataset.id] === modelIdx ? (
                                            <ChevronDown className="h-3 w-3 shrink-0" />
                                          ) : (
                                            <ChevronRight className="h-3 w-3 shrink-0" />
                                          )}
                                        </button>
                                      </CollapsibleTrigger>
                                      <CollapsibleContent>
                                        <div className="pl-4 pr-1 py-1 space-y-1">
                                          <Tooltip>
                                            <TooltipTrigger asChild>
                                              <p className="text-[10px] text-muted-foreground mb-1 cursor-help truncate">
                                                {model.description}
                                              </p>
                                            </TooltipTrigger>
                                            <TooltipContent side="right">
                                              <p className="text-xs">{model.description}</p>
                                            </TooltipContent>
                                          </Tooltip>
                                          {model.sampleQuestions.map((question, qIdx) => (
                                            <QuestionItem
                                              key={qIdx}
                                              text={question}
                                              bgClass="bg-green-50/50 dark:bg-green-950/30"
                                            />
                                          ))}
                                        </div>
                                      </CollapsibleContent>
                                    </Collapsible>
                                  ))}
                                </div>
                              </CollapsibleContent>
                            </Collapsible>
                          );
                        })}
                      </div>
                    </CollapsibleContent>
                  </Collapsible>
                )}

                {/* 자연어 분석(NLP) 섹션 */}
                {hasNlpDatasets && (
                  <Collapsible
                    open={activeSection === 'nlp'}
                    onOpenChange={() => toggleSection('nlp')}
                  >
                    <CollapsibleTrigger asChild>
                      <button
                        className="flex w-full items-center justify-between px-3 py-2 text-sm rounded-md hover-elevate border border-teal-200 dark:border-teal-900 bg-teal-50/50 dark:bg-teal-950/20"
                        data-testid="button-nlp-analysis-section"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <BarChart3 className="h-3 w-3 text-teal-600 dark:text-teal-400 shrink-0" />
                          <span className="truncate text-teal-700 dark:text-teal-300">자연어 분석</span>
                          <Badge variant="outline" className="text-[10px] px-1 py-0 shrink-0 text-teal-600 border-teal-300 dark:text-teal-400 dark:border-teal-700">
                            NLP
                          </Badge>
                        </div>
                        {activeSection === 'nlp' ? (
                          <ChevronDown className="h-3 w-3 shrink-0" />
                        ) : (
                          <ChevronRight className="h-3 w-3 shrink-0" />
                        )}
                      </button>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <div className="pl-2 pr-1 py-2 space-y-1">
                        {datasets.map((dataset) => {
                          const nlpModels = nlpAnalysisModels[dataset.id];
                          if (!nlpModels || nlpModels.length === 0) return null;

                          return (
                            <Collapsible
                              key={dataset.id}
                              open={openNlpDatasetId === dataset.id}
                              onOpenChange={() => setOpenNlpDatasetId(openNlpDatasetId === dataset.id ? null : dataset.id)}
                            >
                              <CollapsibleTrigger asChild>
                                <button
                                  className="flex w-full items-center justify-between px-2 py-1.5 text-xs rounded hover-elevate"
                                  data-testid={`button-nlp-dataset-${dataset.id}`}
                                >
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <Database className="h-3 w-3 text-teal-500 shrink-0" />
                                    <span className="font-medium truncate">{dataset.name}</span>
                                    <Badge variant="outline" className="text-[10px] px-1 py-0 shrink-0">
                                      {nlpModels.length}개 분석
                                    </Badge>
                                  </div>
                                  {openNlpDatasetId === dataset.id ? (
                                    <ChevronDown className="h-3 w-3 shrink-0" />
                                  ) : (
                                    <ChevronRight className="h-3 w-3 shrink-0" />
                                  )}
                                </button>
                              </CollapsibleTrigger>
                              <CollapsibleContent>
                                <div className="pl-2 pr-1 py-1 space-y-1">
                                  {nlpModels.map((model, modelIdx) => (
                                    <Collapsible
                                      key={modelIdx}
                                      open={openNlpModelIndex[dataset.id] === modelIdx}
                                      onOpenChange={() => toggleNlpModel(dataset.id, modelIdx)}
                                    >
                                      <CollapsibleTrigger asChild>
                                        <button
                                          className="flex w-full items-center justify-between px-2 py-1.5 text-xs rounded hover-elevate"
                                          data-testid={`button-nlp-model-${dataset.id}-${modelIdx}`}
                                        >
                                          <div className="flex items-center gap-1.5 min-w-0">
                                            <BarChart3 className="h-3 w-3 text-teal-500 shrink-0" />
                                            <span className="font-medium truncate">{model.name}</span>
                                            <Badge variant="outline" className="text-[10px] px-1 py-0 shrink-0">
                                              {model.sampleQuestions.length}
                                            </Badge>
                                          </div>
                                          {openNlpModelIndex[dataset.id] === modelIdx ? (
                                            <ChevronDown className="h-3 w-3 shrink-0" />
                                          ) : (
                                            <ChevronRight className="h-3 w-3 shrink-0" />
                                          )}
                                        </button>
                                      </CollapsibleTrigger>
                                      <CollapsibleContent>
                                        <div className="pl-4 pr-1 py-1 space-y-1">
                                          <Tooltip>
                                            <TooltipTrigger asChild>
                                              <p className="text-[10px] text-muted-foreground mb-1 cursor-help truncate">
                                                {model.description}
                                              </p>
                                            </TooltipTrigger>
                                            <TooltipContent side="right">
                                              <p className="text-xs">{model.description}</p>
                                            </TooltipContent>
                                          </Tooltip>
                                          {model.sampleQuestions.map((question, qIdx) => (
                                            <QuestionItem
                                              key={qIdx}
                                              text={question}
                                              bgClass="bg-teal-50/50 dark:bg-teal-950/30"
                                            />
                                          ))}
                                        </div>
                                      </CollapsibleContent>
                                    </Collapsible>
                                  ))}
                                </div>
                              </CollapsibleContent>
                            </Collapsible>
                          );
                        })}
                      </div>
                    </CollapsibleContent>
                  </Collapsible>
                )}

                {/* AI 생성 질문 섹션 */}
                {datasets.length > 0 && (
                  <Collapsible
                    open={activeSection === 'ai'}
                    onOpenChange={() => toggleSection('ai')}
                  >
                    <CollapsibleTrigger asChild>
                      <button
                        className="flex w-full items-center justify-between px-3 py-2 text-sm rounded-md hover-elevate border border-amber-200 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/20"
                        data-testid="button-ai-suggestions-section"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Wand2 className="h-3 w-3 text-amber-600 dark:text-amber-400 shrink-0" />
                          <span className="truncate text-amber-700 dark:text-amber-300">실행 가능한 추천 질문</span>
                          <Badge variant="outline" className="text-[10px] px-1 py-0 shrink-0 text-amber-600 border-amber-300 dark:text-amber-400 dark:border-amber-700">
                            데이터 기반
                          </Badge>
                        </div>
                        {activeSection === 'ai' ? (
                          <ChevronDown className="h-3 w-3 shrink-0" />
                        ) : (
                          <ChevronRight className="h-3 w-3 shrink-0" />
                        )}
                      </button>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <div className="pl-2 pr-1 py-2 space-y-2">
                        {/* 데이터셋 선택 */}
                        <div className="flex flex-wrap gap-1 px-2">
                          {datasets.map((dataset) => (
                            <Button
                              key={dataset.id}
                              variant={selectedAIDatasetId === dataset.id ? "default" : "outline"}
                              size="sm"
                              className="text-xs h-6"
                              onClick={() => setSelectedAIDatasetId(dataset.id)}
                              data-testid={`button-ai-select-dataset-${dataset.id}`}
                            >
                              {dataset.name}
                            </Button>
                          ))}
                        </div>

                        {/* AI 생성 질문 표시 */}
                        {selectedAIDatasetId && (
                          <div className="px-2 space-y-2">
                            <div className="flex items-center justify-between">
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-5 text-xs gap-1"
                                onClick={() => refetchAI()}
                                disabled={isLoadingAI}
                                data-testid="button-ai-refresh"
                              >
                                {isLoadingAI ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <RefreshCw className="h-3 w-3" />
                                )}
                                새로고침
                              </Button>
                            </div>

                            {isLoadingAI ? (
                              <div className="flex items-center justify-center py-4 text-sm text-muted-foreground gap-2">
                                <Loader2 className="h-4 w-4 animate-spin" />
                                실행 가능한 질문을 확인하고 있습니다...
                              </div>
                            ) : aiSuggestions?.suggestions && aiSuggestions.suggestions.length > 0 ? (
                              <div className="space-y-1">
                                {aiSuggestions.suggestions.map((suggestion) => (
                                  <QuestionItem
                                    key={suggestion.id}
                                    text={suggestion.question}
                                    recommendation={{ datasetId: aiSuggestions.datasetId, planId: suggestion.id, question: suggestion.question }}
                                    bgClass="bg-amber-50/50 dark:bg-amber-950/30"
                                    badge={
                                      <Badge variant="outline" className="text-[9px] px-1 py-0 shrink-0 text-amber-600 dark:text-amber-400">
                                        {suggestion.category}
                                      </Badge>
                                    }
                                  />
                                ))}
                              </div>
                            ) : (
                              <div className="text-sm text-muted-foreground py-2 text-center">
                                생성된 질문이 없습니다.
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </CollapsibleContent>
                  </Collapsible>
                )}
              </>
            )}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
