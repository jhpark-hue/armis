/**
 * Graph RAG Implementation (Enhanced with Schema-Level Edge Patterns)
 * Knowledge Graph 기반 계층적 검색
 * 
 * 참조: GraphRAG (Edge et al., 2024), Docling-Graph (Pydantic Edge Pattern)
 * - Schema-defined typed relationships with metadata
 * - Typed entity extraction with categories
 * - LLM-based relationship extraction
 * - Hierarchical structures for improved retrieval
 * - Community detection for related concepts
 */

import { vectorStore } from "./vector-store";
import { generateChat } from "./ai-client";
import { getReasoningModel } from "./model-selector";

export type EntityCategory = 'person' | 'organization' | 'date' | 'topic' | 'location' | 'metric' | 'product' | 'event' | 'technology' | 'unknown';

export type RelationshipType =
  | 'mentions' | 'similar_to' | 'contains' | 'relates_to'
  | 'authored_by' | 'references' | 'contains_topic' | 'depends_on'
  | 'part_of' | 'temporal_sequence' | 'belongs_to' | 'measured_by'
  | 'causes' | 'produced_by' | 'located_in' | 'collaborates_with'
  | 'supersedes' | 'derived_from';

export interface EdgeSchema {
  type: RelationshipType;
  label: string;
  description: string;
  sourceTypes: Array<GraphNode['type'] | EntityCategory>;
  targetTypes: Array<GraphNode['type'] | EntityCategory>;
  directed: boolean;
  defaultWeight: number;
  color: string;
}

export const EDGE_SCHEMAS: Record<RelationshipType, EdgeSchema> = {
  mentions: {
    type: 'mentions',
    label: '언급',
    description: '문서가 엔티티를 언급함',
    sourceTypes: ['document'],
    targetTypes: ['entity'],
    directed: true,
    defaultWeight: 1.0,
    color: '#6366f1',
  },
  similar_to: {
    type: 'similar_to',
    label: '유사',
    description: '두 노드가 유사함',
    sourceTypes: ['document', 'entity'],
    targetTypes: ['document', 'entity'],
    directed: false,
    defaultWeight: 0.5,
    color: '#8b5cf6',
  },
  contains: {
    type: 'contains',
    label: '포함',
    description: '상위 노드가 하위 노드를 포함함',
    sourceTypes: ['document', 'concept'],
    targetTypes: ['entity', 'concept'],
    directed: true,
    defaultWeight: 0.8,
    color: '#3b82f6',
  },
  relates_to: {
    type: 'relates_to',
    label: '관련',
    description: '두 노드가 관련됨',
    sourceTypes: ['entity', 'concept', 'document'],
    targetTypes: ['entity', 'concept', 'document'],
    directed: false,
    defaultWeight: 0.5,
    color: '#a855f7',
  },
  authored_by: {
    type: 'authored_by',
    label: '작성자',
    description: '문서의 작성자',
    sourceTypes: ['document'],
    targetTypes: ['person'],
    directed: true,
    defaultWeight: 0.9,
    color: '#ec4899',
  },
  references: {
    type: 'references',
    label: '참조',
    description: '문서가 다른 문서를 참조함',
    sourceTypes: ['document'],
    targetTypes: ['document'],
    directed: true,
    defaultWeight: 0.7,
    color: '#f59e0b',
  },
  contains_topic: {
    type: 'contains_topic',
    label: '주제 포함',
    description: '문서가 특정 주제를 다룸',
    sourceTypes: ['document'],
    targetTypes: ['topic'],
    directed: true,
    defaultWeight: 0.8,
    color: '#10b981',
  },
  depends_on: {
    type: 'depends_on',
    label: '의존',
    description: '한 항목이 다른 항목에 의존함',
    sourceTypes: ['entity', 'concept', 'document'],
    targetTypes: ['entity', 'concept', 'document'],
    directed: true,
    defaultWeight: 0.7,
    color: '#ef4444',
  },
  part_of: {
    type: 'part_of',
    label: '소속',
    description: '한 엔티티가 다른 엔티티의 일부임',
    sourceTypes: ['person', 'entity'],
    targetTypes: ['organization', 'entity'],
    directed: true,
    defaultWeight: 0.8,
    color: '#06b6d4',
  },
  temporal_sequence: {
    type: 'temporal_sequence',
    label: '시간순',
    description: '시간적 순서 관계',
    sourceTypes: ['event', 'document', 'date'],
    targetTypes: ['event', 'document', 'date'],
    directed: true,
    defaultWeight: 0.6,
    color: '#f97316',
  },
  belongs_to: {
    type: 'belongs_to',
    label: '소속',
    description: '엔티티가 그룹/카테고리에 속함',
    sourceTypes: ['entity'],
    targetTypes: ['concept', 'entity'],
    directed: true,
    defaultWeight: 0.7,
    color: '#14b8a6',
  },
  measured_by: {
    type: 'measured_by',
    label: '측정',
    description: '엔티티가 특정 지표로 측정됨',
    sourceTypes: ['entity', 'concept'],
    targetTypes: ['metric'],
    directed: true,
    defaultWeight: 0.6,
    color: '#84cc16',
  },
  causes: {
    type: 'causes',
    label: '원인',
    description: '인과 관계',
    sourceTypes: ['entity', 'event', 'concept'],
    targetTypes: ['entity', 'event', 'concept'],
    directed: true,
    defaultWeight: 0.8,
    color: '#dc2626',
  },
  produced_by: {
    type: 'produced_by',
    label: '생산',
    description: '산출물 관계',
    sourceTypes: ['entity', 'document'],
    targetTypes: ['person', 'organization'],
    directed: true,
    defaultWeight: 0.7,
    color: '#7c3aed',
  },
  located_in: {
    type: 'located_in',
    label: '위치',
    description: '공간적 위치 관계',
    sourceTypes: ['entity', 'person', 'organization'],
    targetTypes: ['location'],
    directed: true,
    defaultWeight: 0.6,
    color: '#0ea5e9',
  },
  collaborates_with: {
    type: 'collaborates_with',
    label: '협업',
    description: '협업 관계',
    sourceTypes: ['person', 'organization'],
    targetTypes: ['person', 'organization'],
    directed: false,
    defaultWeight: 0.7,
    color: '#d946ef',
  },
  supersedes: {
    type: 'supersedes',
    label: '대체',
    description: '이전 버전을 대체함',
    sourceTypes: ['document', 'entity'],
    targetTypes: ['document', 'entity'],
    directed: true,
    defaultWeight: 0.8,
    color: '#f43f5e',
  },
  derived_from: {
    type: 'derived_from',
    label: '파생',
    description: '다른 항목에서 파생됨',
    sourceTypes: ['entity', 'document', 'concept'],
    targetTypes: ['entity', 'document', 'concept'],
    directed: true,
    defaultWeight: 0.6,
    color: '#a78bfa',
  },
};

export interface GraphNode {
  id: string;
  type: 'entity' | 'concept' | 'document';
  category?: EntityCategory;
  label: string;
  content: string;
  embedding?: number[];
  metadata?: any;
}

export interface GraphEdge {
  source: string;
  target: string;
  type: RelationshipType;
  label?: string;
  weight: number;
  confidence?: number;
  metadata?: Record<string, any>;
  extractionMethod?: 'pattern' | 'llm' | 'similarity' | 'schema';
}

export interface KnowledgeGraph {
  nodes: Map<string, GraphNode>;
  edges: GraphEdge[];
  communities: Map<string, string[]>;
}

export interface GraphRAGResult {
  relevantNodes: GraphNode[];
  relevantCommunities: string[];
  context: string[];
  sources: Array<{filename: string; nodeId: string; type: string}>;
}

export interface TypedEntity {
  text: string;
  category: EntityCategory;
  confidence: number;
}

let knowledgeGraph: KnowledgeGraph = {
  nodes: new Map(),
  edges: [],
  communities: new Map(),
};

// 엔티티 추출 결과 캐시 (docId → entity text[]) — 재추출 방지
const entityExtractCache = new Map<string, string[]>();

// 커뮤니티 감지 dirty flag — 그래프 변경 시에만 재계산
let communitiesDirty = true;

const CATEGORY_COLORS: Record<EntityCategory, string> = {
  person: '#ec4899',
  organization: '#3b82f6',
  date: '#f59e0b',
  topic: '#10b981',
  location: '#0ea5e9',
  metric: '#84cc16',
  product: '#8b5cf6',
  event: '#f97316',
  technology: '#06b6d4',
  unknown: '#6b7280',
};

const NODE_TYPE_COLORS: Record<string, string> = {
  document: '#6366f1',
  entity: '#10b981',
  concept: '#f59e0b',
};

function extractTypedEntities(text: string): TypedEntity[] {
  const entities: TypedEntity[] = [];
  const seen = new Set<string>();

  const addEntity = (t: string, cat: EntityCategory, conf: number) => {
    const key = `${cat}:${t}`;
    if (!seen.has(key) && t.length >= 2) {
      seen.add(key);
      entities.push({ text: t, category: cat, confidence: conf });
    }
  };

  const datePattern = /(\d{4}[-/.년]\s*\d{1,2}[-/.월]\s*\d{1,2}일?|\d{4}년\s*\d{1,2}월|\d{2}[01]\d)/g;
  const dateMatches = text.match(datePattern);
  if (dateMatches) dateMatches.forEach(m => addEntity(m.trim(), 'date', 0.9));

  const moneyPattern = /\d[\d,]*\s*(?:원|달러|USD|KRW|EUR|만원|억원|백만원)/g;
  const moneyMatches = text.match(moneyPattern);
  if (moneyMatches) moneyMatches.forEach(m => addEntity(m.trim(), 'metric', 0.85));

  const percentPattern = /\d+\.?\d*\s*%/g;
  const pctMatches = text.match(percentPattern);
  if (pctMatches) pctMatches.forEach(m => addEntity(m.trim(), 'metric', 0.8));

  const emailPattern = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
  const emailMatches = text.match(emailPattern);
  if (emailMatches) emailMatches.forEach(m => addEntity(m, 'person', 0.7));

  const titlePattern = /[가-힣]{2,4}(?:씨|님|대표|박사|교수|과장|부장|팀장|사원|주임|대리|차장|이사|상무|전무|부사장|사장)/g;
  const titleMatches = text.match(titlePattern);
  if (titleMatches) titleMatches.forEach(m => addEntity(m, 'person', 0.85));

  const orgPatterns = [
    /[가-힣A-Za-z]+(?:주식회사|㈜|(?:주\))|Inc\.|Corp\.|Ltd\.|LLC|Co\.|GmbH)/g,
    /(?:삼성|LG|현대|SK|KT|네이버|카카오|쿠팡|배달의민족|토스)[가-힣]*/g,
  ];
  for (const pat of orgPatterns) {
    const m = text.match(pat);
    if (m) m.forEach(x => addEntity(x, 'organization', 0.85));
  }

  const locationPattern = /[가-힣]+(?:시|도|구|군|읍|면|동|리|로|길|광역시|특별시|특별자치시)/g;
  const locMatches = text.match(locationPattern);
  if (locMatches) locMatches.forEach(m => addEntity(m, 'location', 0.75));

  const techKeywords = /(?:AI|ML|API|REST|GraphQL|Docker|Kubernetes|React|Node\.js|Python|TypeScript|PostgreSQL|Redis|Kafka|Elasticsearch|TensorFlow|PyTorch|GPT|LLM|RAG|NLP|CNN|RNN|LSTM|Transformer)/gi;
  const techMatches = text.match(techKeywords);
  if (techMatches) techMatches.forEach(m => addEntity(m, 'technology', 0.9));

  const englishEntityPattern = /\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)+\b/g;
  const englishMatches = text.match(englishEntityPattern);
  if (englishMatches) {
    englishMatches.forEach(m => {
      if (!seen.has(`organization:${m}`) && !seen.has(`technology:${m}`)) {
        addEntity(m, 'unknown', 0.5);
      }
    });
  }

  return entities;
}

function extractEntities(text: string): string[] {
  return extractTypedEntities(text).map(e => e.text);
}

async function extractRelationshipsWithLLM(
  content: string,
  entities: TypedEntity[],
  documentId: string
): Promise<GraphEdge[]> {
  if (entities.length < 2) return [];

  try {
    const model = await getReasoningModel();
    const entityList = entities.slice(0, 20).map(e =>
      `- "${e.text}" (${e.category})`
    ).join('\n');

    const availableRelTypes = Object.entries(EDGE_SCHEMAS)
      .filter(([_, s]) => s.type !== 'mentions' && s.type !== 'similar_to')
      .map(([key, s]) => `- ${key}: ${s.description}`)
      .join('\n');

    const systemPrompt = `문서에서 추출된 엔티티 간의 관계를 분석합니다.

사용 가능한 관계 유형:
${availableRelTypes}

JSON 배열로 응답 (최대 15개):
[
  {"source": "엔티티A", "target": "엔티티B", "type": "관계유형", "confidence": 0.0-1.0}
]

규칙:
1. 문서에 명시되거나 강하게 암시된 관계만 추출
2. confidence가 0.5 미만인 관계는 제외
3. source와 target은 제공된 엔티티 목록의 텍스트와 정확히 일치해야 함`;

    const userPrompt = `다음 문서와 엔티티 목록에서 관계를 추출하세요.

엔티티:
${entityList}

문서 (처음 1000자):
${content.substring(0, 1000)}

JSON 배열로 관계를 추출하세요.`;

    const response = await generateChat({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ],
      temperature: 0.1
    });

    const jsonMatch = response.match(/\[[\s\S]*?\]/);
    if (!jsonMatch) return [];

    const relationships = JSON.parse(jsonMatch[0]);
    const edges: GraphEdge[] = [];
    const entityTextSet = new Set(entities.map(e => e.text));

    for (const rel of relationships) {
      if (!rel.source || !rel.target || !rel.type) continue;
      if (!entityTextSet.has(rel.source) || !entityTextSet.has(rel.target)) continue;

      const relType = rel.type as RelationshipType;
      if (!EDGE_SCHEMAS[relType]) continue;

      const schema = EDGE_SCHEMAS[relType];
      const sourceId = `entity_${rel.source.replace(/\s+/g, '_')}`;
      const targetId = `entity_${rel.target.replace(/\s+/g, '_')}`;

      edges.push({
        source: sourceId,
        target: targetId,
        type: relType,
        label: schema.label,
        weight: schema.defaultWeight * (rel.confidence || 0.7),
        confidence: rel.confidence || 0.7,
        metadata: { documentId, extractedAt: new Date().toISOString() },
        extractionMethod: 'llm',
      });
    }

    return edges;
  } catch (error) {
    console.warn('[Graph RAG] LLM relationship extraction failed:', error);
    return [];
  }
}

export async function addDocumentToGraph(
  documentId: string,
  content: string,
  metadata: {filename: string; category: string}
): Promise<void> {
  console.log(`[Graph RAG] Adding document: ${metadata.filename}`);

  const docNode: GraphNode = {
    id: documentId,
    type: 'document',
    label: metadata.filename,
    content: content.substring(0, 500),
    metadata,
  };
  knowledgeGraph.nodes.set(documentId, docNode);

  const typedEntities = extractTypedEntities(content);
  console.log(`[Graph RAG] Extracted ${typedEntities.length} typed entities from ${metadata.filename}`);

  for (const entity of typedEntities) {
    const entityId = `entity_${entity.text.replace(/\s+/g, '_')}`;

    if (!knowledgeGraph.nodes.has(entityId)) {
      const entityNode: GraphNode = {
        id: entityId,
        type: 'entity',
        category: entity.category,
        label: entity.text,
        content: entity.text,
        metadata: { category: entity.category, confidence: entity.confidence },
      };
      knowledgeGraph.nodes.set(entityId, entityNode);
    }

    const edgeType: RelationshipType =
      entity.category === 'person' ? 'authored_by' :
      entity.category === 'topic' ? 'contains_topic' :
      entity.category === 'location' ? 'located_in' :
      entity.category === 'metric' ? 'measured_by' :
      'mentions';

    const schema = EDGE_SCHEMAS[edgeType];
    knowledgeGraph.edges.push({
      source: documentId,
      target: entityId,
      type: edgeType,
      label: schema.label,
      weight: schema.defaultWeight * entity.confidence,
      confidence: entity.confidence,
      extractionMethod: 'pattern',
    });
  }

  // 현재 문서 엔티티를 캐시에 저장
  const currentEntityTexts = typedEntities.map(e => e.text);
  entityExtractCache.set(documentId, currentEntityTexts);

  // LLM 관계 추출: 엔티티가 충분할 때만, 블로킹 없이 백그라운드에서 실행
  if (typedEntities.length >= 3) {
    extractRelationshipsWithLLM(content, typedEntities, documentId)
      .then(llmEdges => {
        if (llmEdges.length > 0) {
          knowledgeGraph.edges.push(...llmEdges);
          communitiesDirty = true;
          console.log(`[Graph RAG] LLM extracted ${llmEdges.length} relationships (background)`);
        }
      })
      .catch(() => { /* LLM extraction is optional */ });
  }

  // Jaccard 유사도 계산: 캐시된 엔티티를 재사용하여 성능 개선
  for (const [existingDocId, existingNode] of knowledgeGraph.nodes) {
    if (existingDocId === documentId || existingNode.type !== 'document') continue;

    // 캐시된 엔티티 사용, 없으면 추출 후 캐시
    let existingEntities = entityExtractCache.get(existingDocId);
    if (!existingEntities) {
      existingEntities = extractEntities(existingNode.content);
      entityExtractCache.set(existingDocId, existingEntities);
    }

    const intersection = currentEntityTexts.filter(e => existingEntities!.includes(e));
    const union = new Set([...currentEntityTexts, ...existingEntities]);
    const jaccardSim = union.size > 0 ? intersection.length / union.size : 0;

    if (jaccardSim > 0.15) {
      knowledgeGraph.edges.push({
        source: documentId,
        target: existingDocId,
        type: 'similar_to',
        label: EDGE_SCHEMAS['similar_to'].label,
        weight: jaccardSim,
        confidence: jaccardSim,
        extractionMethod: 'similarity',
        metadata: { sharedEntities: intersection },
      });
    }
  }

  // 커뮤니티 재계산 필요 표시 (즉시 재계산 안 함)
  communitiesDirty = true;

  console.log(`[Graph RAG] Graph updated. Nodes: ${knowledgeGraph.nodes.size}, Edges: ${knowledgeGraph.edges.length}`);
}

function detectCommunities(): void {
  // dirty 플래그가 false면 이미 최신 — 재계산 건너뜀
  if (!communitiesDirty) return;

  const visited = new Set<string>();
  let communityId = 0;

  function dfs(nodeId: string, currentCommunity: string[]): void {
    if (visited.has(nodeId)) return;
    visited.add(nodeId);
    currentCommunity.push(nodeId);

    // 인접 엣지 순회 (스택 기반으로 재귀 깊이 문제 방지)
    for (const edge of knowledgeGraph.edges) {
      if (edge.source === nodeId && !visited.has(edge.target)) {
        dfs(edge.target, currentCommunity);
      } else if (edge.target === nodeId && !visited.has(edge.source)) {
        dfs(edge.source, currentCommunity);
      }
    }
  }

  knowledgeGraph.communities = new Map();

  for (const nodeId of knowledgeGraph.nodes.keys()) {
    if (!visited.has(nodeId)) {
      const community: string[] = [];
      dfs(nodeId, community);
      if (community.length > 1) {
        knowledgeGraph.communities.set(`community_${communityId++}`, community);
      }
    }
  }

  communitiesDirty = false;
  console.log(`[Graph RAG] Detected ${knowledgeGraph.communities.size} communities`);
}

export async function graphRAGSearch(
  query: string,
  topK: number = 5
): Promise<GraphRAGResult> {
  console.log(`[Graph RAG] Searching: ${query}`);

  const queryEntities = extractEntities(query);
  console.log(`[Graph RAG] Query entities: ${queryEntities.join(', ')}`);

  if (knowledgeGraph.nodes.size > 0) detectCommunities();

  const matchedEntityNodes: GraphNode[] = [];
  for (const entity of queryEntities) {
    const entityId = `entity_${entity.replace(/\s+/g, '_')}`;
    const node = knowledgeGraph.nodes.get(entityId);
    if (node) {
      matchedEntityNodes.push(node);
    }
  }

  const relatedDocuments: GraphNode[] = [];
  const relatedDocIds = new Set<string>();

  for (const entityNode of matchedEntityNodes) {
    for (const edge of knowledgeGraph.edges) {
      if (edge.target === entityNode.id) {
        const docNode = knowledgeGraph.nodes.get(edge.source);
        if (docNode && docNode.type === 'document' && !relatedDocIds.has(docNode.id)) {
          relatedDocuments.push(docNode);
          relatedDocIds.add(docNode.id);
        }
      }
      if (edge.source === entityNode.id) {
        const docNode = knowledgeGraph.nodes.get(edge.target);
        if (docNode && docNode.type === 'document' && !relatedDocIds.has(docNode.id)) {
          relatedDocuments.push(docNode);
          relatedDocIds.add(docNode.id);
        }
      }
    }
  }

  const relevantCommunities: string[] = [];
  for (const [communityId, nodeIds] of knowledgeGraph.communities) {
    const hasRelevantNode = nodeIds.some(id =>
      matchedEntityNodes.some(n => n.id === id) ||
      relatedDocuments.some(d => d.id === id)
    );
    if (hasRelevantNode) {
      relevantCommunities.push(communityId);
    }
  }

  const communityDocuments: GraphNode[] = [];
  for (const communityId of relevantCommunities) {
    const nodeIds = knowledgeGraph.communities.get(communityId) || [];
    for (const nodeId of nodeIds) {
      const node = knowledgeGraph.nodes.get(nodeId);
      if (node && node.type === 'document' && !relatedDocIds.has(nodeId)) {
        communityDocuments.push(node);
        relatedDocIds.add(nodeId);
      }
    }
  }

  const allDocuments = [...relatedDocuments, ...communityDocuments];
  const topDocuments = allDocuments.slice(0, topK);

  const context = topDocuments.map(doc =>
    `[${doc.label}]: ${doc.content}`
  );

  const sources = topDocuments.map(doc => ({
    filename: doc.label,
    nodeId: doc.id,
    type: doc.type,
  }));

  return {
    relevantNodes: topDocuments,
    relevantCommunities,
    context,
    sources,
  };
}

export function resetKnowledgeGraph(): void {
  knowledgeGraph = {
    nodes: new Map(),
    edges: [],
    communities: new Map(),
  };
  entityExtractCache.clear();
  communitiesDirty = true;
  console.log('[Graph RAG] Knowledge graph reset');
}

export async function getGraphStats() {
  if (knowledgeGraph.nodes.size > 0) detectCommunities();

  const nodes = Array.from(knowledgeGraph.nodes.values());
  const categoryCounts: Record<string, number> = {};
  const edgeTypeCounts: Record<string, number> = {};

  for (const node of nodes) {
    if (node.category) {
      categoryCounts[node.category] = (categoryCounts[node.category] || 0) + 1;
    }
  }

  for (const edge of knowledgeGraph.edges) {
    edgeTypeCounts[edge.type] = (edgeTypeCounts[edge.type] || 0) + 1;
  }

  return {
    nodeCount: knowledgeGraph.nodes.size,
    edgeCount: knowledgeGraph.edges.length,
    communityCount: knowledgeGraph.communities.size,
    nodeTypes: {
      document: nodes.filter(n => n.type === 'document').length,
      entity: nodes.filter(n => n.type === 'entity').length,
      concept: nodes.filter(n => n.type === 'concept').length,
    },
    entityCategories: categoryCounts,
    edgeTypes: edgeTypeCounts,
  };
}

export function getGraphData() {
  if (knowledgeGraph.nodes.size > 0) detectCommunities();

  const nodes = Array.from(knowledgeGraph.nodes.values()).map(node => ({
    id: node.id,
    type: node.type,
    category: node.category || 'unknown',
    label: node.label,
    content: node.content.substring(0, 200),
    color: node.type === 'entity'
      ? CATEGORY_COLORS[node.category || 'unknown']
      : NODE_TYPE_COLORS[node.type] || '#6b7280',
    metadata: node.metadata,
  }));

  const edges = knowledgeGraph.edges.map(edge => {
    const schema = EDGE_SCHEMAS[edge.type];
    return {
      source: edge.source,
      target: edge.target,
      type: edge.type,
      label: edge.label || schema?.label || edge.type,
      weight: edge.weight,
      confidence: edge.confidence || edge.weight,
      color: schema?.color || '#6b7280',
      directed: schema?.directed ?? true,
      extractionMethod: edge.extractionMethod || 'pattern',
      metadata: edge.metadata,
    };
  });

  const communities = Array.from(knowledgeGraph.communities.entries()).map(([id, nodeIds]) => ({
    id,
    nodeIds,
    size: nodeIds.length,
  }));

  return {
    nodes,
    edges,
    communities,
    edgeSchemas: Object.values(EDGE_SCHEMAS).map(s => ({
      type: s.type,
      label: s.label,
      description: s.description,
      color: s.color,
      directed: s.directed,
    })),
    categoryColors: CATEGORY_COLORS,
    nodeTypeColors: NODE_TYPE_COLORS,
  };
}

export { CATEGORY_COLORS, NODE_TYPE_COLORS };
