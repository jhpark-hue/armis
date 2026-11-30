export type SemanticColumnMetadata = {
  type: 'numeric' | 'categorical' | 'datetime' | 'text';
  dateFormat?: string;
  sampleValues?: any[];
};

export type SemanticMetricDefinition = {
  displayName: string;
  description: string;
  sqlExpression: string;
  filters?: string | null;
  dimensions?: string[] | null;
  keywords?: string[] | null;
};

export function buildSQLSemanticContext(options: {
  columnTypes?: Record<string, SemanticColumnMetadata>;
  dataPreview?: any[];
  allowedValues?: Record<string, string[]>;
  metricDefinitions?: SemanticMetricDefinition[];
}): string {
  const { columnTypes, dataPreview = [], allowedValues = {}, metricDefinitions = [] } = options;
  const sections: string[] = [];

  if (columnTypes) {
    const lines = Object.entries(columnTypes).map(([column, metadata]) => {
      const previewValues = dataPreview
        .map((row) => row?.[column])
        .filter((value) => value !== null && value !== undefined && String(value).trim() !== '');
      const values = Array.from(new Set([
        ...(allowedValues[column] ?? []),
        ...(metadata.sampleValues ?? []),
        ...previewValues,
      ].map(String))).slice(0, 10);
      const details = [`의미 타입=${metadata.type}`];
      if (metadata.type === 'datetime') {
        details.push(`날짜 연산 전 TRY_CAST("${column}" AS DATE) 사용`);
        if (metadata.dateFormat) details.push(`형식=${metadata.dateFormat}`);
      }
      if (metadata.type === 'numeric') {
        details.push(`수치 연산 전 TRY_CAST("${column}" AS DOUBLE) 사용`);
      }
      if ((metadata.type === 'categorical' || metadata.type === 'text') && values.length > 0) {
        details.push(`허용·관측값=${values.map((value) => JSON.stringify(value)).join(', ')}`);
        details.push('필터 값은 번역하거나 추측하지 말고 제공된 값을 그대로 사용');
      }
      return `  - "${column}": ${details.join(' | ')}`;
    });
    sections.push(`**물리 저장형과 의미 타입 규칙:**\n모든 컬럼의 물리 저장형은 VARCHAR이어도 아래 의미 타입에 맞게 변환하세요.\n${lines.join('\n')}`);
  }

  if (metricDefinitions.length > 0) {
    const lines = metricDefinitions.map((metric) => {
      const details = [
        `정의=${metric.description}`,
        `SQL 식=${metric.sqlExpression}`,
      ];
      if (metric.filters) details.push(`필터=${metric.filters}`);
      if (metric.dimensions?.length) details.push(`차원=${metric.dimensions.join(', ')}`);
      if (metric.keywords?.length) details.push(`질문 표현=${metric.keywords.join(', ')}`);
      return `  - ${metric.displayName}: ${details.join(' | ')}`;
    });
    sections.push(`**요청 지표 정의:**\n질문과 일치하는 정의만 적용하고 요청하지 않은 지표나 출력 컬럼은 추가하지 마세요.\n${lines.join('\n')}`);
  }

  if (sections.length > 0) {
    sections.push([
      '**복합 집계 규칙:**',
      '- 순위는 요청한 집계 수준에서 계산하고, 동률 포함 여부와 정렬 방향을 질문에 맞추세요.',
      '- 중앙값은 같은 그룹 안의 유효 수치에 MEDIAN을 적용하세요.',
      '- 점유율과 비율은 질문이 지정한 분모 집단을 먼저 정의하세요. 0인 분모는 NULLIF로 처리하세요.',
      '- 달력 기간과 상대 기간을 구분하세요. 기간의 끝 날짜 또는 끝 경계를 명시하세요.',
      '- 지표 또는 날짜 기준이 여러 개이고 질문과 메타데이터로 결정할 수 없으면 구체적으로 확인하세요.',
    ].join('\n'));
  }

  return sections.length > 0 ? `\n\n${sections.join('\n\n')}` : '';
}