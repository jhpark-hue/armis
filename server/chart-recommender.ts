// Chart recommendation types and logic

export type ChartType = "bar" | "line" | "scatter" | "pie" | "area" | "histogram" | "boxplot" | "heatmap" | "treemap" | "sunburst";

export interface ChartRecommendation {
  chartType: ChartType;
  confidence: number; // 0-1
  reason: string;
  suitableFor: string[];
  alternatives: Array<{ chartType: ChartType; reason: string }>;
}

export interface DataAnalysis {
  numericColumns: string[];
  categoricalColumns: string[];
  datetimeColumns: string[];
  rowCount: number;
  cardinality: Record<string, number>; // unique values per column
  hasTimeSeriesPattern: boolean;
  hasHierarchicalData: boolean;
  distribution: "normal" | "skewed" | "uniform" | "unknown";
}

/**
 * 데이터셋 구조를 분석하여 통계적 특성 추출
 */
export function analyzeDataStructure(
  columns: string[],
  columnTypes: any,
  data: any[],
  rowCount: number
): DataAnalysis {
  const numericColumns: string[] = [];
  const categoricalColumns: string[] = [];
  const datetimeColumns: string[] = [];
  const cardinality: Record<string, number> = {};

  // 컬럼 타입 분류
  for (const col of columns) {
    const typeInfo = columnTypes?.[col];
    if (!typeInfo) continue;

    const uniqueCount = typeInfo.uniqueCount || 0;
    cardinality[col] = uniqueCount;

    if (typeInfo.type === "numeric" || typeInfo.type === "integer") {
      numericColumns.push(col);
    } else if (typeInfo.type === "datetime" || typeInfo.type === "date") {
      datetimeColumns.push(col);
    } else if (typeInfo.type === "categorical" || typeInfo.type === "text") {
      categoricalColumns.push(col);
    }
  }

  // 시계열 패턴 감지 (날짜 컬럼 존재 여부)
  const hasTimeSeriesPattern = datetimeColumns.length > 0;

  // 계층적 데이터 감지 (카테고리 컬럼이 여러 개이고 트리 구조 가능성)
  const hasHierarchicalData = categoricalColumns.length >= 2 && rowCount > 10;

  // 분포 추정 (간단한 휴리스틱)
  let distribution: "normal" | "skewed" | "uniform" | "unknown" = "unknown";
  if (numericColumns.length > 0 && data.length > 10) {
    // 첫 번째 숫자 컬럼으로 분포 추정
    const firstNumericCol = numericColumns[0];
    const values = data.map(row => row[firstNumericCol]).filter(v => v != null && !isNaN(v));
    
    if (values.length > 0) {
      const mean = values.reduce((a, b) => a + b, 0) / values.length;
      const variance = values.reduce((sum, val) => sum + Math.pow(val - mean, 2), 0) / values.length;
      const stdDev = Math.sqrt(variance);
      
      // 단순 분류
      if (stdDev < mean * 0.3) {
        distribution = "uniform";
      } else if (Math.abs(mean - median(values)) < stdDev * 0.5) {
        distribution = "normal";
      } else {
        distribution = "skewed";
      }
    }
  }

  return {
    numericColumns,
    categoricalColumns,
    datetimeColumns,
    rowCount,
    cardinality,
    hasTimeSeriesPattern,
    hasHierarchicalData,
    distribution,
  };
}

/**
 * 중앙값 계산 헬퍼 함수
 */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

/**
 * 규칙 기반 차트 추천 알고리즘
 */
export function recommendChartByRules(analysis: DataAnalysis): ChartRecommendation {
  const { numericColumns, categoricalColumns, datetimeColumns, rowCount, cardinality, hasTimeSeriesPattern, hasHierarchicalData } = analysis;

  // 1. 시계열 데이터: Line 또는 Area 차트
  if (hasTimeSeriesPattern && numericColumns.length > 0) {
    return {
      chartType: "line",
      confidence: 0.9,
      reason: "시계열 데이터는 시간에 따른 추세를 보여주기에 라인 차트가 최적입니다.",
      suitableFor: ["시간에 따른 추세 분석", "변화 패턴 추적"],
      alternatives: [
        { chartType: "area", reason: "누적 효과를 강조하고 싶다면 영역 차트 사용" },
        { chartType: "bar", reason: "기간별 비교가 필요하다면 막대 차트 사용" },
      ],
    };
  }

  // 2. 계층적 데이터: Treemap 또는 Sunburst
  if (hasHierarchicalData && categoricalColumns.length >= 2) {
    return {
      chartType: "treemap",
      confidence: 0.85,
      reason: "계층 구조를 가진 데이터는 트리맵으로 중첩된 관계를 효과적으로 표현할 수 있습니다.",
      suitableFor: ["계층 관계 시각화", "비율과 부분-전체 관계"],
      alternatives: [
        { chartType: "sunburst", reason: "방사형 계층 구조로 보고 싶다면 선버스트 사용" },
        { chartType: "bar", reason: "단순 비교가 필요하다면 막대 차트 사용" },
      ],
    };
  }

  // 3. 단일 카테고리 + 숫자 (비율/구성): Pie 차트
  if (categoricalColumns.length === 1 && numericColumns.length === 1 && rowCount <= 7) {
    const catCol = categoricalColumns[0];
    const uniqueCount = cardinality[catCol] || 0;
    
    if (uniqueCount <= 7) {
      return {
        chartType: "pie",
        confidence: 0.75,
        reason: "7개 이하의 카테고리는 파이 차트로 구성 비율을 명확히 보여줄 수 있습니다.",
        suitableFor: ["전체 대비 부분 비율", "구성 비교"],
        alternatives: [
          { chartType: "bar", reason: "정확한 값 비교가 필요하다면 막대 차트 사용" },
          { chartType: "treemap", reason: "여러 계층이 있다면 트리맵 사용" },
        ],
      };
    }
  }

  // 4. 카테고리 + 숫자 (비교): Bar 차트
  if (categoricalColumns.length >= 1 && numericColumns.length >= 1) {
    return {
      chartType: "bar",
      confidence: 0.8,
      reason: "카테고리별 수치 비교에는 막대 차트가 가장 직관적입니다.",
      suitableFor: ["카테고리 간 비교", "순위 표시"],
      alternatives: [
        { chartType: "line", reason: "카테고리가 순서를 가진다면 라인 차트 사용" },
        { chartType: "pie", reason: "전체 대비 비율을 보고 싶다면 파이 차트 사용 (7개 이하)" },
      ],
    };
  }

  // 5. 2개 숫자 컬럼 (상관관계): Scatter 차트
  if (numericColumns.length >= 2 && categoricalColumns.length === 0) {
    return {
      chartType: "scatter",
      confidence: 0.85,
      reason: "두 변수 간 상관관계를 분석하려면 산점도가 적합합니다.",
      suitableFor: ["변수 간 상관관계", "이상치 감지", "패턴 발견"],
      alternatives: [
        { chartType: "line", reason: "한 변수가 순서를 가진다면 라인 차트 사용" },
        { chartType: "heatmap", reason: "밀도 분포를 보고 싶다면 히트맵 사용" },
      ],
    };
  }

  // 6. 단일 숫자 컬럼 (분포): Histogram 또는 Boxplot
  if (numericColumns.length === 1 && categoricalColumns.length === 0) {
    if (rowCount > 30) {
      return {
        chartType: "histogram",
        confidence: 0.8,
        reason: "단일 변수의 분포를 보려면 히스토그램이 적합합니다.",
        suitableFor: ["데이터 분포 분석", "빈도 확인"],
        alternatives: [
          { chartType: "boxplot", reason: "이상치와 사분위수를 보고 싶다면 박스플롯 사용" },
          { chartType: "bar", reason: "구간별 비교가 필요하다면 막대 차트 사용" },
        ],
      };
    } else {
      return {
        chartType: "boxplot",
        confidence: 0.75,
        reason: "소량 데이터의 통계적 요약에는 박스플롯이 효과적입니다.",
        suitableFor: ["사분위수 분석", "이상치 감지"],
        alternatives: [
          { chartType: "histogram", reason: "더 많은 데이터가 있다면 히스토그램 사용" },
          { chartType: "scatter", reason: "개별 점을 보고 싶다면 산점도 사용" },
        ],
      };
    }
  }

  // 7. 다변량 데이터 (히트맵)
  if (numericColumns.length >= 3 && rowCount > 10) {
    return {
      chartType: "heatmap",
      confidence: 0.7,
      reason: "여러 변수 간 관계를 한눈에 보려면 히트맵이 유용합니다.",
      suitableFor: ["상관관계 매트릭스", "패턴 발견", "이상치 감지"],
      alternatives: [
        { chartType: "scatter", reason: "두 변수만 집중하려면 산점도 사용" },
        { chartType: "bar", reason: "카테고리별 비교가 필요하다면 막대 차트 사용" },
      ],
    };
  }

  // 기본값: Bar 차트
  return {
    chartType: "bar",
    confidence: 0.5,
    reason: "일반적인 데이터 비교에 가장 범용적인 막대 차트를 권장합니다.",
    suitableFor: ["기본 비교", "다목적 시각화"],
    alternatives: [
      { chartType: "line", reason: "순서가 있는 데이터라면 라인 차트 사용" },
      { chartType: "scatter", reason: "개별 데이터 포인트를 보고 싶다면 산점도 사용" },
    ],
  };
}

/**
 * AI 기반 차트 추천 (Ollama/OpenAI 사용)
 */
export async function recommendChartWithAI(
  analysis: DataAnalysis,
  dataPreview: any[],
  aiProvider: "ollama" | "openai",
  model: string = "qwen2.5:latest"
): Promise<ChartRecommendation> {
  const prompt = `당신은 데이터 시각화 전문가입니다. 다음 데이터셋의 특성을 분석하고 최적의 차트 타입을 추천해주세요.

데이터셋 분석 결과:
- 행 개수: ${analysis.rowCount}
- 숫자 컬럼: ${analysis.numericColumns.join(", ")}
- 카테고리 컬럼: ${analysis.categoricalColumns.join(", ")}
- 날짜/시간 컬럼: ${analysis.datetimeColumns.join(", ")}
- 시계열 패턴 여부: ${analysis.hasTimeSeriesPattern ? "있음" : "없음"}
- 계층적 데이터 여부: ${analysis.hasHierarchicalData ? "있음" : "없음"}
- 분포 형태: ${analysis.distribution}

데이터 미리보기 (첫 3행):
${JSON.stringify(dataPreview.slice(0, 3), null, 2)}

사용 가능한 차트 타입:
1. bar - 막대 차트 (카테고리별 비교)
2. line - 라인 차트 (시계열, 추세)
3. scatter - 산점도 (상관관계)
4. pie - 파이 차트 (비율, 구성)
5. area - 영역 차트 (누적 추세)
6. histogram - 히스토그램 (분포)
7. boxplot - 박스플롯 (통계 요약)
8. heatmap - 히트맵 (다변량 관계)
9. treemap - 트리맵 (계층 구조)
10. sunburst - 선버스트 (방사형 계층)

다음 형식으로 정확히 응답해주세요:
{
  "chartType": "추천하는 차트 타입 (위 목록 중 하나)",
  "confidence": 0.0~1.0 사이의 신뢰도,
  "reason": "이 차트를 추천하는 이유 (한국어, 1-2문장)",
  "suitableFor": ["적합한 용도1", "적합한 용도2"],
  "alternatives": [
    {"chartType": "대안 차트1", "reason": "대안을 고려할 상황"},
    {"chartType": "대안 차트2", "reason": "대안을 고려할 상황"}
  ]
}`;

  try {
    let response: string;

    if (aiProvider === "ollama") {
      const ollamaResponse = await fetch("http://localhost:11434/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          prompt,
          stream: false,
          temperature: 0.3,
        }),
      });

      if (!ollamaResponse.ok) {
        throw new Error(`Ollama API error: ${ollamaResponse.statusText}`);
      }

      const data = await ollamaResponse.json();
      response = data.response;
    } else {
      // OpenAI API 호출 (폐쇄망: OPENAI_API_BASE_URL 환경변수로 내부 프록시 설정 가능)
      const openaiApiKey = process.env.OPENAI_API_KEY;
      if (!openaiApiKey) {
        throw new Error("OPENAI_API_KEY not found");
      }

      const openaiBaseUrl = process.env.OPENAI_API_BASE_URL || "https://api.openai.com/v1";
      const openaiModel = process.env.OPENAI_MODEL || "gpt-4o-mini";
      
      const openaiResponse = await fetch(`${openaiBaseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${openaiApiKey}`,
        },
        body: JSON.stringify({
          model: openaiModel,
          messages: [
            {
              role: "system",
              content: "You are a data visualization expert. Always respond in valid JSON format.",
            },
            {
              role: "user",
              content: prompt,
            },
          ],
          temperature: 0.3,
        }),
      });

      if (!openaiResponse.ok) {
        throw new Error(`OpenAI API error: ${openaiResponse.statusText}`);
      }

      const data = await openaiResponse.json();
      response = data.choices[0].message.content;
    }

    // JSON 파싱 (마크다운 코드 블록 제거)
    const jsonMatch = response.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error("Invalid JSON response from AI");
    }

    const recommendation: ChartRecommendation = JSON.parse(jsonMatch[0]);

    // 유효성 검증
    const validChartTypes: ChartType[] = ["bar", "line", "scatter", "pie", "area", "histogram", "boxplot", "heatmap", "treemap", "sunburst"];
    if (!validChartTypes.includes(recommendation.chartType)) {
      throw new Error(`Invalid chart type: ${recommendation.chartType}`);
    }

    return recommendation;
  } catch (error) {
    console.error("AI chart recommendation failed:", error);
    // AI 실패 시 규칙 기반으로 폴백
    return recommendChartByRules(analysis);
  }
}
