/**
 * DCAT 3.0 기반 데이터셋 메타데이터 자동 분석 모듈
 *
 * Canonical Decision Pipeline — Data Substrate Layer
 *
 * 사용자는 accessPolicy(공개/제한/기밀)만 선택하면 되며,
 * 그 외의 모든 메타데이터는 데이터를 분석하여 자동으로 계산합니다.
 *
 * 주요 산출물:
 *   - temporalStart / temporalEnd : 날짜 컬럼에서 자동 추출
 *   - qualityScore (0-100)        : 완전성·일관성·유일성 종합
 *   - provenance                  : 출처 설명 자동 생성
 *   - accessPolicy                : 사용자 선택 (기본 public)
 */

import { createHash } from 'node:crypto';

export type AccessPolicy = 'public' | 'restricted' | 'confidential';

export interface DCATQualityDetails {
  completeness: number;   // 결측값 없는 셀 비율 0~100
  consistency:  number;   // 타입 일관성 점수 0~100
  uniqueness:   number;   // 고유 행 비율 0~100
}

export interface DCATMetadata {
  metadataVersion: string;         // 메타데이터 스냅샷의 불변 SHA-256 식별자
  temporalStart:   string | null;  // "YYYY-MM-DD" 또는 null
  temporalEnd:     string | null;  // "YYYY-MM-DD" 또는 null
  qualityScore:    number;         // 종합 품질 점수 0~100
  qualityDetails:  DCATQualityDetails;
  accessPolicy:    AccessPolicy;
  provenance:      string;         // 출처·수집 경위 설명
  collectedAt:     string;         // ISO 날짜 (업로드 시간)
  refreshInterval: string | null;  // 갱신 주기 (사용자 설정)
}

type VersionableDCATMetadata = Omit<DCATMetadata, 'metadataVersion'>;

function stableSerialize(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableSerialize).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stableSerialize(entry)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

export function createMetadataVersion(meta: VersionableDCATMetadata): string {
  return `sha256:${createHash('sha256').update(stableSerialize(meta)).digest('hex')}`;
}

export function ensureMetadataVersion(
  meta: VersionableDCATMetadata | DCATMetadata,
): DCATMetadata {
  const { metadataVersion: _ignored, ...snapshot } = meta as DCATMetadata;
  return {
    metadataVersion: createMetadataVersion(snapshot),
    ...snapshot,
  };
}

export function metadataVersionMatches(
  expectedVersion: string | undefined,
  currentMetadata: Pick<DCATMetadata, 'metadataVersion'> | null | undefined,
): boolean {
  return Boolean(expectedVersion && currentMetadata?.metadataVersion === expectedVersion);
}

export interface VersionedDatasetSource {
  filename: string;
  fileType: 'dataset';
  chunkIndex: 0;
  similarity: 1;
  isKnowledgeBase: false;
  metadataVersion: string;
}

export function createVersionedDatasetSource(
  dataset: { name: string; dcatMetadata: unknown } | null | undefined,
  expectedVersion: string | undefined,
): VersionedDatasetSource | null {
  const metadata = dataset?.dcatMetadata as Pick<DCATMetadata, 'metadataVersion'> | null;
  if (!dataset || !metadataVersionMatches(expectedVersion, metadata)) {
    return null;
  }
  return {
    filename: dataset.name,
    fileType: 'dataset',
    chunkIndex: 0,
    similarity: 1,
    isKnowledgeBase: false,
    metadataVersion: expectedVersion!,
  };
}

export async function loadVersionedDatasetSources(
  expectedVersions: Record<string, string>,
  loadDatasets: (datasetIds: string[]) => Promise<Array<{ id: string; name: string; dcatMetadata: unknown }>>,
): Promise<{
  sources: VersionedDatasetSource[];
  datasets: Array<{ id: string; name: string; dcatMetadata: unknown }>;
} | null> {
  const entries = Object.entries(expectedVersions);
  if (entries.length === 0) {
    return null;
  }
  const loadedDatasets = await loadDatasets(entries.map(([datasetId]) => datasetId));
  const datasetsById = new Map(loadedDatasets.map(dataset => [dataset.id, dataset]));
  const datasets = entries.map(([datasetId]) => datasetsById.get(datasetId));
  const sources = entries.map(([, expectedVersion], index) =>
    createVersionedDatasetSource(datasets[index], expectedVersion),
  );
  if (
    !sources.every((source): source is VersionedDatasetSource => source !== null)
    || !datasets.every((dataset): dataset is { id: string; name: string; dcatMetadata: unknown } => Boolean(dataset))
  ) {
    return null;
  }
  return { sources, datasets };
}

export function selectReferencedMetadataVersions(
  sql: string,
  datasets: Array<{ id: string; tableName: string; metadataVersion?: string }>,
): Record<string, string> {
  const withoutCommentsAndLiterals = sql
    .replace(/--[^\n\r]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/'(?:''|[^'])*'/g, ' ');
  const relationToken = `(?:"(?:[^"]|"")*"|[A-Za-z_][\\w$]*)(?:\\s*\\.\\s*(?:"(?:[^"]|"")*"|[A-Za-z_][\\w$]*))?`;
  const implicitJoinPattern = new RegExp(`\\bFROM\\s+${relationToken}(?:\\s+(?:AS\\s+)?[A-Za-z_][\\w$]*)?\\s*,`, 'i');
  if (implicitJoinPattern.test(withoutCommentsAndLiterals)) {
    throw new Error('Implicit comma joins are not supported for versioned dataset queries');
  }
  if (/^\s*WITH\b/i.test(withoutCommentsAndLiterals) || /\bFROM\s*\(/i.test(withoutCommentsAndLiterals)) {
    throw new Error('CTEs and derived-table subqueries are not supported for versioned dataset queries');
  }
  const relationPattern = /\b(?:FROM|JOIN)\s+((?:"(?:[^"]|"")*"|[A-Za-z_][\w$]*)(?:\s*\.\s*(?:"(?:[^"]|"")*"|[A-Za-z_][\w$]*))?)/gi;
  const referencedRelations = new Set<string>();
  for (const match of withoutCommentsAndLiterals.matchAll(relationPattern)) {
    const relation = match[1]
      .split('.')
      .at(-1)!
      .trim()
      .replace(/^"|"$/g, '')
      .replace(/""/g, '"')
      .toLowerCase();
    referencedRelations.add(relation);
  }
  if (referencedRelations.size === 0) {
    throw new Error('No physical dataset relation found in generated SQL');
  }
  const versions: Record<string, string> = {};
  for (const relation of referencedRelations) {
    const matches = datasets.filter(dataset => dataset.tableName.toLowerCase() === relation);
    if (matches.length !== 1 || !matches[0].metadataVersion) {
      throw new Error(`Relation is not mapped to exactly one versioned dataset: ${relation}`);
    }
    versions[matches[0].id] = matches[0].metadataVersion;
  }
  return versions;
}

// ─── 공개 API ────────────────────────────────────────────────────────────────

/**
 * 데이터 배열에서 DCAT 메타데이터를 자동으로 계산합니다.
 *
 * @param rows         행 배열 (객체 또는 배열 형태 모두 허용)
 * @param columns      컬럼명 배열
 * @param columnTypes  column-type-detector 결과 ({type, dateFormat?, ...})
 * @param filename     업로드된 파일명
 * @param datasetName  데이터셋 표시 이름
 * @param accessPolicy 접근 정책 (사용자 선택, 기본 'public')
 */
export function computeDCATMetadata(
  rows: any[],
  columns: string[],
  columnTypes: Record<string, any>,
  filename: string,
  datasetName: string,
  accessPolicy: AccessPolicy = 'public',
): DCATMetadata {
  const now = new Date().toISOString();

  // 1. 날짜 범위 자동 추출
  const { temporalStart, temporalEnd } = extractTemporalCoverage(rows, columns, columnTypes);

  // 2. 품질 점수 자동 계산
  const qualityDetails = computeQualityDetails(rows, columns, columnTypes);
  const qualityScore   = computeAggregateQuality(qualityDetails);

  // 3. 출처 자동 생성
  const provenance = buildProvenanceString(filename, datasetName, rows.length, temporalStart, temporalEnd, now);

  const metadata: VersionableDCATMetadata = {
    temporalStart,
    temporalEnd,
    qualityScore,
    qualityDetails,
    accessPolicy,
    provenance,
    collectedAt: now,
    refreshInterval: null,
  };
  return {
    metadataVersion: createMetadataVersion(metadata),
    ...metadata,
  };
}

/**
 * DCAT 메타데이터를 사람이 읽기 좋은 한국어 문자열로 변환합니다.
 * 채팅 응답 및 SQL 컨텍스트에 첨부할 때 사용합니다.
 */
export function formatDCATSummary(meta: DCATMetadata): string {
  const period = meta.temporalStart && meta.temporalEnd
    ? `${meta.temporalStart} ~ ${meta.temporalEnd}`
    : meta.temporalStart
    ? `${meta.temporalStart} 이후`
    : null;

  const qualityLabel = meta.qualityScore >= 80 ? '우수' : meta.qualityScore >= 60 ? '보통' : '낮음';
  const policyLabel  = { public: '공개', restricted: '제한', confidential: '기밀' }[meta.accessPolicy];

  const parts: string[] = [];
  if (period)                    parts.push(`기간: ${period}`);
  parts.push(`품질점수: ${meta.qualityScore}점 (${qualityLabel})`);
  parts.push(`완전성 ${meta.qualityDetails.completeness.toFixed(0)}%`);
  parts.push(`접근: ${policyLabel}`);

  return parts.join(' | ');
}

/**
 * SQL 프롬프트 주입용 컨텍스트 블록을 반환합니다.
 */
export function buildDCATContextBlock(meta: DCATMetadata): string {
  const lines: string[] = ['[데이터 품질 및 출처 정보 — DCAT 3.0]'];
  lines.push(`- 메타데이터 버전: ${meta.metadataVersion}`);

  if (meta.temporalStart || meta.temporalEnd) {
    const period = [meta.temporalStart, meta.temporalEnd].filter(Boolean).join(' ~ ');
    lines.push(`- 유효 기간: ${period}`);
    if (meta.temporalStart && meta.temporalEnd) {
      lines.push(`  → 날짜 관련 질문 시 이 범위 내 데이터만 존재합니다`);
    }
  }

  lines.push(`- 품질 점수: ${meta.qualityScore}점/100점`);
  lines.push(`  완전성 ${meta.qualityDetails.completeness.toFixed(1)}% | 일관성 ${meta.qualityDetails.consistency.toFixed(1)}% | 유일성 ${meta.qualityDetails.uniqueness.toFixed(1)}%`);
  lines.push(`- 출처: ${meta.provenance}`);
  lines.push(`- 접근 정책: ${{ public: '공개 데이터', restricted: '제한 데이터', confidential: '기밀 데이터' }[meta.accessPolicy]}`);

  return lines.join('\n');
}

/**
 * 채팅 답변에 첨부할 출처 각주를 반환합니다.
 */
export function formatProvenanceFootnote(meta: DCATMetadata, datasetName: string): string {
  const period = meta.temporalStart && meta.temporalEnd
    ? `${meta.temporalStart} ~ ${meta.temporalEnd}`
    : null;

  const qualityBadge = meta.qualityScore >= 80 ? '🟢' : meta.qualityScore >= 60 ? '🟡' : '🔴';

  let note = `\n\n---\n📋 **데이터 출처**: ${datasetName}`;
  if (period) note += ` | 기간: ${period}`;
  note += ` | 품질: ${qualityBadge} ${meta.qualityScore}점`;
  note += ` | 수집일: ${meta.collectedAt.split('T')[0]}`;
  note += ` | 메타데이터 버전: \`${meta.metadataVersion}\``;
  return note;
}

// ─── 내부 헬퍼 ───────────────────────────────────────────────────────────────

/**
 * 날짜 컬럼에서 시작/종료 날짜를 추출합니다.
 */
function extractTemporalCoverage(
  rows: any[],
  columns: string[],
  columnTypes: Record<string, any>,
): { temporalStart: string | null; temporalEnd: string | null } {
  // datetime 타입 컬럼 탐지
  const dateColumns = columns.filter(col => {
    const t = columnTypes[col]?.type ?? columnTypes[col];
    return t === 'datetime';
  });

  // 컬럼명 휴리스틱 폴백
  if (dateColumns.length === 0) {
    const hints = ['date', 'dt', 'time', 'year', 'month', '날짜', '연도', '기간', '시간', '일자'];
    for (const col of columns) {
      if (hints.some(h => col.toLowerCase().includes(h))) {
        dateColumns.push(col);
        break;
      }
    }
  }

  if (dateColumns.length === 0) return { temporalStart: null, temporalEnd: null };

  const dateCol = dateColumns[0];
  const parsedDates: number[] = [];

  for (const row of rows) {
    const raw = Array.isArray(row) ? row[columns.indexOf(dateCol)] : row[dateCol];
    if (!raw) continue;
    const parsed = Date.parse(String(raw));
    if (!isNaN(parsed)) parsedDates.push(parsed);
  }

  if (parsedDates.length === 0) return { temporalStart: null, temporalEnd: null };

  const minMs = Math.min(...parsedDates);
  const maxMs = Math.max(...parsedDates);

  return {
    temporalStart: new Date(minMs).toISOString().split('T')[0],
    temporalEnd:   new Date(maxMs).toISOString().split('T')[0],
  };
}

/**
 * 데이터 품질 세부 지표를 계산합니다.
 * DuckDB 저장 전 원본 rows 기준으로 계산합니다.
 */
function computeQualityDetails(
  rows: any[],
  columns: string[],
  columnTypes: Record<string, any>,
): DCATQualityDetails {
  if (rows.length === 0 || columns.length === 0) {
    return { completeness: 100, consistency: 100, uniqueness: 100 };
  }

  // 완전성: 결측값(null / undefined / '') 없는 셀 비율
  let filledCells = 0;
  const totalCells = rows.length * columns.length;

  for (const row of rows) {
    for (let i = 0; i < columns.length; i++) {
      const val = Array.isArray(row) ? row[i] : row[columns[i]];
      if (val !== null && val !== undefined && val !== '') filledCells++;
    }
  }
  const completeness = totalCells > 0 ? (filledCells / totalCells) * 100 : 100;

  // 일관성: 수치형 컬럼에서 타입 불일치 비율 기반
  const numericCols = columns.filter(col => {
    const t = columnTypes[col]?.type ?? columnTypes[col];
    return t === 'numeric';
  });
  let consistencyScore = 100;
  if (numericCols.length > 0) {
    let parseErrors = 0;
    let totalNumericCells = 0;
    for (const row of rows) {
      for (const col of numericCols) {
        const val = Array.isArray(row) ? row[columns.indexOf(col)] : row[col];
        if (val !== null && val !== undefined && val !== '') {
          totalNumericCells++;
          if (isNaN(parseFloat(String(val)))) parseErrors++;
        }
      }
    }
    consistencyScore = totalNumericCells > 0
      ? Math.max(0, 100 - (parseErrors / totalNumericCells) * 100)
      : 100;
  }

  // 유일성: 중복 행이 없는 비율 (첫 번째 컬럼 기준)
  const keyValues = rows.map(row => {
    const val = Array.isArray(row) ? row[0] : row[columns[0]];
    return String(val ?? '');
  });
  const uniqueCount = new Set(keyValues).size;
  const uniqueness = rows.length > 0 ? (uniqueCount / rows.length) * 100 : 100;

  return {
    completeness: Math.round(completeness * 10) / 10,
    consistency:  Math.round(consistencyScore * 10) / 10,
    uniqueness:   Math.round(uniqueness * 10) / 10,
  };
}

/**
 * 완전성(40%) + 일관성(35%) + 유일성(25%) 가중 평균
 */
function computeAggregateQuality(d: DCATQualityDetails): number {
  const score = d.completeness * 0.40 + d.consistency * 0.35 + d.uniqueness * 0.25;
  return Math.round(score);
}

/**
 * 출처 문자열을 자동 생성합니다.
 */
function buildProvenanceString(
  filename: string,
  datasetName: string,
  rowCount: number,
  temporalStart: string | null,
  temporalEnd: string | null,
  collectedAt: string,
): string {
  const dateStr = collectedAt.split('T')[0];
  let desc = `"${filename}"에서 ${dateStr} 수집`;
  if (temporalStart && temporalEnd) {
    desc += `, 데이터 기간 ${temporalStart}~${temporalEnd}`;
  }
  desc += `, 총 ${rowCount.toLocaleString()}행`;
  return desc;
}
