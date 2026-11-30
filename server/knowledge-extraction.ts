/**
 * Knowledge Extraction Engine
 * 자연어 요구사항 → 동적 스키마 생성 → LLM 기반 문서 구조화 추출
 * 
 * 참조: Generic Knowledge Extraction AI Framework (2024)
 * - Plain language requirement specification
 * - Automatic schema generation
 * - Type-safe knowledge extraction using LLMs
 */

import { z } from 'zod';
import { generateChat } from './ai-client';
import { getReasoningModel } from './model-selector';

// 지원하는 필드 타입
export type FieldType = 'string' | 'number' | 'boolean' | 'date' | 'array' | 'object' | 'email' | 'url' | 'currency';

// 스키마 필드 정의
export interface SchemaField {
  name: string;
  type: FieldType;
  description: string;
  required: boolean;
  examples?: string[];
  enumValues?: string[];
  arrayItemType?: FieldType;
  nestedFields?: SchemaField[];
}

// 동적 스키마 정의
export interface DynamicSchema {
  name: string;
  description: string;
  fields: SchemaField[];
  createdAt: Date;
  naturalLanguageSpec: string;
}

// 추출 결과
export interface ExtractionResult {
  success: boolean;
  data: Record<string, any>;
  confidence: number;
  extractedFields: string[];
  missingFields: string[];
  warnings: string[];
  rawResponse?: string;
}

// 스키마 생성 결과
export interface SchemaGenerationResult {
  success: boolean;
  schema?: DynamicSchema;
  zodSchema?: z.ZodObject<any>;
  error?: string;
}

/**
 * 자연어 요구사항을 분석하여 스키마 생성
 */
export async function generateSchemaFromNaturalLanguage(
  requirement: string,
  documentSample?: string
): Promise<SchemaGenerationResult> {
  try {
    const model = await getReasoningModel();
    
    const systemPrompt = `당신은 데이터 스키마 설계 전문가입니다. 
사용자의 자연어 요구사항을 분석하여 구조화된 JSON 스키마를 생성합니다.

출력 형식 (반드시 유효한 JSON으로 응답):
{
  "name": "스키마 이름 (영문, snake_case)",
  "description": "스키마 설명 (한글)",
  "fields": [
    {
      "name": "필드명 (영문, snake_case)",
      "type": "string|number|boolean|date|array|email|url|currency",
      "description": "필드 설명",
      "required": true/false,
      "examples": ["예시1", "예시2"],
      "enumValues": ["가능한값1", "가능한값2"] // 선택사항
    }
  ]
}

지원 타입:
- string: 일반 문자열
- number: 숫자 (정수/실수)
- boolean: 참/거짓
- date: 날짜 (ISO 형식)
- array: 배열
- email: 이메일 주소
- url: URL 주소
- currency: 통화 금액`;

    const userPrompt = documentSample
      ? `다음 요구사항과 샘플 문서를 기반으로 데이터 추출 스키마를 생성해주세요.

요구사항:
${requirement}

샘플 문서:
${documentSample.substring(0, 2000)}

JSON 스키마를 생성해주세요.`
      : `다음 요구사항을 기반으로 데이터 추출 스키마를 생성해주세요.

요구사항:
${requirement}

JSON 스키마를 생성해주세요.`;

    const response = await generateChat({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ],
      temperature: 0.3
    });

    // JSON 추출
    const jsonMatch = response.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return { 
        success: false, 
        error: '스키마 생성 응답에서 유효한 JSON을 찾을 수 없습니다.' 
      };
    }

    const schemaData = JSON.parse(jsonMatch[0]);
    
    // DynamicSchema 생성
    const dynamicSchema: DynamicSchema = {
      name: schemaData.name || 'extracted_data',
      description: schemaData.description || requirement,
      fields: schemaData.fields || [],
      createdAt: new Date(),
      naturalLanguageSpec: requirement
    };

    // Zod 스키마 생성
    const zodSchema = buildZodSchema(dynamicSchema.fields);

    return {
      success: true,
      schema: dynamicSchema,
      zodSchema
    };
  } catch (error) {
    console.error('Schema generation error:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : '스키마 생성 중 오류 발생'
    };
  }
}

// 스키마 필드 검증용 Zod 스키마
const schemaFieldValidator: z.ZodType<SchemaField> = z.object({
  name: z.string().regex(/^[a-z_][a-z0-9_]*$/i, '유효하지 않은 필드명'),
  type: z.enum(['string', 'number', 'boolean', 'date', 'array', 'object', 'email', 'url', 'currency']),
  description: z.string().max(500),
  required: z.boolean(),
  examples: z.array(z.string()).max(5).optional(),
  enumValues: z.array(z.string()).max(20).optional(),
  arrayItemType: z.enum(['string', 'number', 'boolean', 'date']).optional(),
  nestedFields: z.array(z.lazy(() => schemaFieldValidator)).max(10).optional()
});

const customSchemaValidator = z.object({
  name: z.string().regex(/^[a-z_][a-z0-9_]*$/i).max(50),
  description: z.string().max(500),
  fields: z.array(schemaFieldValidator).min(1).max(30)
});

/**
 * customSchema 검증
 */
export function validateCustomSchema(schema: unknown): { valid: boolean; error?: string; schema?: DynamicSchema } {
  try {
    const validated = customSchemaValidator.parse(schema);
    return { 
      valid: true, 
      schema: {
        ...validated,
        createdAt: new Date(),
        naturalLanguageSpec: 'custom'
      } as DynamicSchema
    };
  } catch (err) {
    if (err instanceof z.ZodError) {
      return { valid: false, error: err.issues.map(i => i.message).join(', ') };
    }
    return { valid: false, error: '스키마 검증 실패' };
  }
}

/**
 * SchemaField 배열로부터 Zod 스키마 동적 생성 (재귀적 처리)
 */
function buildZodSchema(fields: SchemaField[]): z.ZodObject<any> {
  const shape: Record<string, z.ZodTypeAny> = {};

  for (const field of fields) {
    let fieldSchema: z.ZodTypeAny;

    switch (field.type) {
      case 'string':
        fieldSchema = field.enumValues?.length
          ? z.enum(field.enumValues as [string, ...string[]])
          : z.string();
        break;
      case 'number':
        fieldSchema = z.number();
        break;
      case 'boolean':
        fieldSchema = z.boolean();
        break;
      case 'date':
        fieldSchema = z.string().datetime().or(z.string());
        break;
      case 'email':
        fieldSchema = z.string().email();
        break;
      case 'url':
        fieldSchema = z.string().url();
        break;
      case 'currency':
        fieldSchema = z.number().or(z.string());
        break;
      case 'array':
        // 중첩 객체 배열 지원
        if (field.nestedFields && field.nestedFields.length > 0) {
          const nestedSchema = buildZodSchema(field.nestedFields);
          fieldSchema = z.array(nestedSchema);
        } else {
          const itemType = field.arrayItemType || 'string';
          fieldSchema = z.array(getBaseZodType(itemType));
        }
        break;
      case 'object':
        if (field.nestedFields && field.nestedFields.length > 0) {
          fieldSchema = buildZodSchema(field.nestedFields);
        } else {
          fieldSchema = z.record(z.any());
        }
        break;
      default:
        fieldSchema = z.any();
    }

    // optional 처리
    shape[field.name] = field.required ? fieldSchema : fieldSchema.optional().nullable();
  }

  return z.object(shape);
}

function getBaseZodType(type: FieldType): z.ZodTypeAny {
  switch (type) {
    case 'string': return z.string();
    case 'number': return z.number();
    case 'boolean': return z.boolean();
    case 'date': return z.string();
    default: return z.string();
  }
}

// 문서 크기 제한 상수
export const MAX_DOCUMENT_LENGTH = 10000; // 10,000 자
export const MAX_REQUIREMENT_LENGTH = 1000; // 1,000 자

/**
 * 스키마를 사용하여 문서에서 구조화된 데이터 추출
 */
export async function extractStructuredData(
  documentContent: string,
  schema: DynamicSchema,
  zodSchema?: z.ZodObject<any>
): Promise<ExtractionResult> {
  try {
    const model = await getReasoningModel();
    
    // 필드 설명 생성
    const fieldDescriptions = schema.fields.map(f => 
      `- ${f.name} (${f.type}${f.required ? ', 필수' : ', 선택'}): ${f.description}${f.examples?.length ? ` (예: ${f.examples.join(', ')})` : ''}`
    ).join('\n');

    const systemPrompt = `당신은 문서에서 구조화된 데이터를 추출하는 전문가입니다.
주어진 스키마에 맞게 문서 내용을 분석하고 JSON 형식으로 데이터를 추출합니다.

추출 규칙:
1. 문서에 명시된 정보만 추출합니다.
2. 찾을 수 없는 필드는 null로 표시합니다.
3. 숫자는 단위 없이 숫자만 추출합니다.
4. 날짜는 ISO 형식(YYYY-MM-DD)으로 변환합니다.
5. 이메일, URL 등은 정확히 추출합니다.
6. 확신도(0-100)를 함께 제공합니다.

응답 형식:
{
  "extracted": { ... 추출된 데이터 ... },
  "confidence": 85,
  "notes": ["참고사항1", "참고사항2"]
}`;

    const userPrompt = `다음 스키마에 맞게 문서에서 데이터를 추출해주세요.

스키마: ${schema.name}
${schema.description}

필드:
${fieldDescriptions}

문서 내용:
${documentContent.substring(0, 4000)}

JSON 형식으로 추출 결과를 제공해주세요.`;

    const response = await generateChat({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ],
      temperature: 0.1
    });

    // JSON 추출
    const jsonMatch = response.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return {
        success: false,
        data: {},
        confidence: 0,
        extractedFields: [],
        missingFields: schema.fields.map(f => f.name),
        warnings: ['응답에서 유효한 JSON을 찾을 수 없습니다.'],
        rawResponse: response
      };
    }

    const extractedResult = JSON.parse(jsonMatch[0]);
    const extractedData = extractedResult.extracted || extractedResult;
    
    // Zod 검증 (있는 경우)
    let validatedData = extractedData;
    const warnings: string[] = extractedResult.notes || [];

    if (zodSchema) {
      const validation = zodSchema.safeParse(extractedData);
      if (!validation.success) {
        warnings.push(...validation.error.issues.map(i => 
          `필드 "${i.path.join('.')}": ${i.message}`
        ));
      } else {
        validatedData = validation.data;
      }
    }

    // 추출된/누락된 필드 분석
    const extractedFields: string[] = [];
    const missingFields: string[] = [];

    for (const field of schema.fields) {
      if (validatedData[field.name] !== null && validatedData[field.name] !== undefined) {
        extractedFields.push(field.name);
      } else if (field.required) {
        missingFields.push(field.name);
      }
    }

    return {
      success: true,
      data: validatedData,
      confidence: extractedResult.confidence || (extractedFields.length / schema.fields.length) * 100,
      extractedFields,
      missingFields,
      warnings,
      rawResponse: response
    };
  } catch (error) {
    console.error('Data extraction error:', error);
    return {
      success: false,
      data: {},
      confidence: 0,
      extractedFields: [],
      missingFields: schema.fields.map(f => f.name),
      warnings: [error instanceof Error ? error.message : '데이터 추출 중 오류 발생']
    };
  }
}

/**
 * 사전 정의된 문서 타입 스키마 템플릿
 */
export const PREDEFINED_SCHEMAS: Record<string, DynamicSchema> = {
  invoice: {
    name: 'invoice',
    description: '청구서/인보이스 데이터 추출 스키마',
    fields: [
      { name: 'invoice_number', type: 'string', description: '청구서 번호', required: true },
      { name: 'issue_date', type: 'date', description: '발행일', required: true },
      { name: 'due_date', type: 'date', description: '만기일', required: false },
      { name: 'vendor_name', type: 'string', description: '공급자명', required: true },
      { name: 'vendor_address', type: 'string', description: '공급자 주소', required: false },
      { name: 'buyer_name', type: 'string', description: '구매자명', required: true },
      { name: 'total_amount', type: 'currency', description: '총 금액', required: true },
      { name: 'tax_amount', type: 'currency', description: '세금', required: false },
      { name: 'items', type: 'array', description: '품목 목록', required: false, arrayItemType: 'string' }
    ],
    createdAt: new Date(),
    naturalLanguageSpec: '청구서에서 번호, 날짜, 공급자, 구매자, 금액 정보 추출'
  },

  contract: {
    name: 'contract',
    description: '계약서 데이터 추출 스키마',
    fields: [
      { name: 'contract_title', type: 'string', description: '계약서 제목', required: true },
      { name: 'contract_date', type: 'date', description: '계약일', required: true },
      { name: 'effective_date', type: 'date', description: '효력 발생일', required: false },
      { name: 'expiration_date', type: 'date', description: '만료일', required: false },
      { name: 'party_a', type: 'string', description: '갑(당사자A)', required: true },
      { name: 'party_b', type: 'string', description: '을(당사자B)', required: true },
      { name: 'contract_value', type: 'currency', description: '계약 금액', required: false },
      { name: 'key_terms', type: 'array', description: '주요 조항', required: false, arrayItemType: 'string' }
    ],
    createdAt: new Date(),
    naturalLanguageSpec: '계약서에서 당사자, 날짜, 금액, 주요 조항 추출'
  },

  resume: {
    name: 'resume',
    description: '이력서 데이터 추출 스키마',
    fields: [
      { name: 'name', type: 'string', description: '성명', required: true },
      { name: 'email', type: 'email', description: '이메일', required: false },
      { name: 'phone', type: 'string', description: '전화번호', required: false },
      { name: 'education', type: 'array', description: '학력', required: false, arrayItemType: 'string' },
      { name: 'experience', type: 'array', description: '경력', required: false, arrayItemType: 'string' },
      { name: 'skills', type: 'array', description: '기술/역량', required: false, arrayItemType: 'string' }
    ],
    createdAt: new Date(),
    naturalLanguageSpec: '이력서에서 인적사항, 학력, 경력, 기술 추출'
  },

  report: {
    name: 'report',
    description: '보고서 데이터 추출 스키마',
    fields: [
      { name: 'title', type: 'string', description: '보고서 제목', required: true },
      { name: 'author', type: 'string', description: '작성자', required: false },
      { name: 'date', type: 'date', description: '작성일', required: false },
      { name: 'summary', type: 'string', description: '요약', required: false },
      { name: 'key_findings', type: 'array', description: '주요 발견사항', required: false, arrayItemType: 'string' },
      { name: 'recommendations', type: 'array', description: '권고사항', required: false, arrayItemType: 'string' }
    ],
    createdAt: new Date(),
    naturalLanguageSpec: '보고서에서 제목, 작성자, 요약, 핵심 내용 추출'
  }
};

/**
 * 문서 타입 자동 감지 및 적합한 스키마 추천
 */
export async function detectDocumentTypeAndSchema(
  documentContent: string
): Promise<{ documentType: string; recommendedSchema: DynamicSchema | null; confidence: number }> {
  try {
    const model = await getReasoningModel();
    
    const systemPrompt = `문서 내용을 분석하여 문서 유형을 판별합니다.

지원 문서 유형:
- invoice: 청구서, 인보이스, 세금계산서
- contract: 계약서, 협약서, 합의서
- resume: 이력서, CV, 경력기술서
- report: 보고서, 분석서, 리포트
- other: 기타 문서

JSON 형식으로 응답:
{
  "documentType": "invoice|contract|resume|report|other",
  "confidence": 0-100,
  "reasoning": "판별 근거"
}`;

    const response = await generateChat({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: `다음 문서의 유형을 분석해주세요:\n\n${documentContent.substring(0, 2000)}` }
      ],
      temperature: 0.1
    });

    const jsonMatch = response.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return { documentType: 'other', recommendedSchema: null, confidence: 0 };
    }

    const result = JSON.parse(jsonMatch[0]);
    const docType = result.documentType || 'other';
    
    return {
      documentType: docType,
      recommendedSchema: PREDEFINED_SCHEMAS[docType] || null,
      confidence: result.confidence || 50
    };
  } catch (error) {
    console.error('Document type detection error:', error);
    return { documentType: 'other', recommendedSchema: null, confidence: 0 };
  }
}

// 스키마 캐시 (메모리)
const schemaCache = new Map<string, { schema: DynamicSchema; zodSchema: z.ZodObject<any> }>();

export function cacheSchema(key: string, schema: DynamicSchema, zodSchema: z.ZodObject<any>): void {
  schemaCache.set(key, { schema, zodSchema });
}

export function getCachedSchema(key: string): { schema: DynamicSchema; zodSchema: z.ZodObject<any> } | undefined {
  return schemaCache.get(key);
}

export function clearSchemaCache(): void {
  schemaCache.clear();
}

export interface ExtractionStage {
  name: string;
  description: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  result?: Record<string, any>;
  duration?: number;
  error?: string;
}

export interface MultiPassExtractionResult {
  success: boolean;
  stages: ExtractionStage[];
  mergedData: Record<string, any>;
  relationships: Array<{
    source: string;
    target: string;
    type: string;
    confidence: number;
    context?: string;
  }>;
  totalDuration: number;
  confidence: number;
  delta?: {
    added: string[];
    modified: string[];
    unchanged: string[];
    removed: string[];
  };
}

export async function extractMultiPass(
  documentContent: string,
  schema?: DynamicSchema,
  previousResult?: Record<string, any>
): Promise<MultiPassExtractionResult> {
  const startTime = Date.now();
  const stages: ExtractionStage[] = [];
  let mergedData: Record<string, any> = {};

  const stage1: ExtractionStage = {
    name: 'structure',
    description: '문서 구조 분석 (섹션, 제목, 핵심 엔티티)',
    status: 'running',
  };
  stages.push(stage1);

  try {
    const stageStart = Date.now();
    const model = await getReasoningModel();

    const structurePrompt = `문서의 구조를 분석하여 다음 정보를 JSON으로 추출하세요:

{
  "title": "문서 제목",
  "document_type": "보고서|계약서|청구서|이력서|논문|기타",
  "sections": [
    {"heading": "섹션 제목", "summary": "내용 요약 (1-2문장)", "key_entities": ["엔티티1", "엔티티2"]}
  ],
  "key_entities": [
    {"name": "엔티티명", "type": "person|organization|date|topic|location|metric|product|event|technology", "mentions": 1}
  ],
  "metadata": {
    "author": "작성자 (있는 경우)",
    "date": "작성일 (있는 경우)",
    "language": "ko|en|mixed",
    "estimated_complexity": "low|medium|high"
  }
}`;

    const structureResponse = await generateChat({
      model,
      messages: [
        { role: 'system', content: structurePrompt },
        { role: 'user', content: `다음 문서의 구조를 분석하세요:\n\n${documentContent.substring(0, 3000)}` }
      ],
      temperature: 0.1
    });

    const structureMatch = structureResponse.match(/\{[\s\S]*\}/);
    if (structureMatch) {
      stage1.result = JSON.parse(structureMatch[0]);
      stage1.status = 'completed';
    } else {
      stage1.result = { title: 'Unknown', sections: [], key_entities: [] };
      stage1.status = 'completed';
    }
    stage1.duration = Date.now() - stageStart;
  } catch (error) {
    stage1.status = 'failed';
    stage1.error = error instanceof Error ? error.message : 'Structure analysis failed';
    stage1.duration = Date.now() - startTime;
  }

  mergedData = { ...mergedData, _structure: stage1.result };

  const stage2: ExtractionStage = {
    name: 'detail',
    description: '섹션별 상세 데이터 추출',
    status: 'running',
  };
  stages.push(stage2);

  try {
    const stageStart = Date.now();
    const model = await getReasoningModel();
    const sections = stage1.result?.sections || [];
    const entities = stage1.result?.key_entities || [];

    const contextInfo = sections.length > 0
      ? `\n문서 구조 (1단계 결과):\n${sections.map((s: any, i: number) => `${i + 1}. ${s.heading}: ${s.summary}`).join('\n')}\n\n핵심 엔티티: ${entities.map((e: any) => `${e.name}(${e.type})`).join(', ')}`
      : '';

    let fieldInstructions = '';
    if (schema) {
      fieldInstructions = `\n\n추출 스키마:\n${schema.fields.map(f =>
        `- ${f.name} (${f.type}${f.required ? ', 필수' : ''}): ${f.description}`
      ).join('\n')}`;
    }

    const detailPrompt = `문서에서 상세 데이터를 추출합니다.
${contextInfo}${fieldInstructions}

JSON 형식으로 추출 결과를 제공하세요:
{
  "extracted_data": { ... 필드별 추출 값 ... },
  "section_details": [
    {"section": "섹션명", "data": { ... 섹션별 상세 데이터 ... }}
  ],
  "confidence": 0-100,
  "notes": ["참고사항"]
}`;

    const detailResponse = await generateChat({
      model,
      messages: [
        { role: 'system', content: detailPrompt },
        { role: 'user', content: `상세 데이터를 추출하세요:\n\n${documentContent.substring(0, 4000)}` }
      ],
      temperature: 0.1
    });

    const detailMatch = detailResponse.match(/\{[\s\S]*\}/);
    if (detailMatch) {
      stage2.result = JSON.parse(detailMatch[0]);
      stage2.status = 'completed';
    } else {
      stage2.result = { extracted_data: {}, section_details: [] };
      stage2.status = 'completed';
    }
    stage2.duration = Date.now() - stageStart;
  } catch (error) {
    stage2.status = 'failed';
    stage2.error = error instanceof Error ? error.message : 'Detail extraction failed';
    stage2.duration = Date.now() - (stages[0].duration || 0) - startTime;
  }

  mergedData = {
    ...mergedData,
    ...(stage2.result?.extracted_data || {}),
    _sections: stage2.result?.section_details || [],
  };

  const stage3: ExtractionStage = {
    name: 'relationship',
    description: '엔티티 간 관계 추출',
    status: 'running',
  };
  stages.push(stage3);

  const relationships: MultiPassExtractionResult['relationships'] = [];

  try {
    const stageStart = Date.now();
    const model = await getReasoningModel();
    const entities = stage1.result?.key_entities || [];

    if (entities.length >= 2) {
      const entityList = entities.slice(0, 25).map((e: any) =>
        `- "${e.name}" (${e.type})`
      ).join('\n');

      const relationPrompt = `문서에서 추출된 엔티티 간의 관계를 분석합니다.

엔티티 목록:
${entityList}

관계 유형: authored_by, references, contains_topic, depends_on, part_of, temporal_sequence, belongs_to, measured_by, causes, produced_by, located_in, collaborates_with, supersedes, derived_from, relates_to

JSON 배열로 응답 (최대 20개):
[
  {"source": "엔티티A", "target": "엔티티B", "type": "관계유형", "confidence": 0.0-1.0, "context": "관계 근거 (1문장)"}
]`;

      const relResponse = await generateChat({
        model,
        messages: [
          { role: 'system', content: relationPrompt },
          { role: 'user', content: `다음 문서에서 엔티티 간 관계를 추출하세요:\n\n${documentContent.substring(0, 3000)}` }
        ],
        temperature: 0.1
      });

      const relMatch = relResponse.match(/\[[\s\S]*?\]/);
      if (relMatch) {
        const rels = JSON.parse(relMatch[0]);
        for (const rel of rels) {
          if (rel.source && rel.target && rel.type && rel.confidence >= 0.5) {
            relationships.push({
              source: rel.source,
              target: rel.target,
              type: rel.type,
              confidence: rel.confidence,
              context: rel.context,
            });
          }
        }
      }
    }

    stage3.result = { relationships };
    stage3.status = 'completed';
    stage3.duration = Date.now() - stageStart;
  } catch (error) {
    stage3.status = 'failed';
    stage3.error = error instanceof Error ? error.message : 'Relationship extraction failed';
    stage3.result = { relationships: [] };
  }

  let delta: MultiPassExtractionResult['delta'];
  if (previousResult) {
    const added: string[] = [];
    const modified: string[] = [];
    const unchanged: string[] = [];
    const removed: string[] = [];

    const stableStringify = (val: any): string => JSON.stringify(val, Object.keys(val && typeof val === 'object' ? val : {}).sort());

    const allKeys = new Set([
      ...Object.keys(mergedData),
      ...Object.keys(previousResult),
    ]);

    for (const key of allKeys) {
      if (key.startsWith('_')) continue;
      const inNew = key in mergedData;
      const inOld = key in previousResult;

      if (inNew && !inOld) {
        added.push(key);
      } else if (!inNew && inOld) {
        removed.push(key);
      } else if (stableStringify(mergedData[key]) !== stableStringify(previousResult[key])) {
        modified.push(key);
      } else {
        unchanged.push(key);
      }
    }

    delta = { added, modified, unchanged, removed };
  }

  const completedStages = stages.filter(s => s.status === 'completed').length;
  const overallConfidence = Math.round(
    (stage2.result?.confidence || 50) * (completedStages / stages.length)
  );

  return {
    success: stages.some(s => s.status === 'completed'),
    stages,
    mergedData,
    relationships,
    totalDuration: Date.now() - startTime,
    confidence: overallConfidence,
    delta,
  };
}

console.log('📋 Knowledge Extraction Engine loaded');
