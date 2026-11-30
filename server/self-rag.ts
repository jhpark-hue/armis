/**
 * Self-RAG Implementation
 * LLM이 자체적으로 검색 필요성 판단 및 결과 검증
 * 
 * 참조: Self-RAG (Asai et al., 2024)
 * - Critique-generate loop for output assessment
 * - Determines when and how much to retrieve
 */

import { generateChatStream } from "./ai-client";
import { vectorStore } from "./vector-store";
import { getReasoningModel } from "./model-selector";
import { 
  extractCitations, 
  formatCitationsForLLMContext,
  injectCitationPrompt,
  type Citation, 
  type CitationResult 
} from "./citation-system";

export interface SelfRAGConfig {
  similarityThreshold: number;
  maxRetrievalAttempts: number;
  verificationThreshold: number;
}

export interface RetrievalDecision {
  shouldRetrieve: boolean;
  confidence: number;
  reasoning: string;
}

export interface VerificationResult {
  isRelevant: boolean;
  confidence: number;
  reasoning: string;
}

export interface SelfRAGResult {
  context: string[];
  sources: Array<{filename: string; similarity: number; chunkIndex: number}>;
  retrievalDecision: RetrievalDecision;
  verificationResult: VerificationResult | null;
  usedSelfRAG: boolean;
  citations?: CitationResult;
  citationPrompt?: string;
}

const DEFAULT_CONFIG: SelfRAGConfig = {
  similarityThreshold: 0.5,
  maxRetrievalAttempts: 3,
  verificationThreshold: 0.7,
};

/**
 * LLM이 검색 필요성 판단
 */
export async function decideRetrieval(
  query: string,
  conversationHistory: Array<{role: string; content: string}>,
  config: SelfRAGConfig = DEFAULT_CONFIG
): Promise<RetrievalDecision> {
  const systemPrompt = `당신은 검색 필요성을 판단하는 전문가입니다.

사용자 질문을 분석하여 외부 지식 베이스 검색이 필요한지 판단하세요.

검색이 필요한 경우:
- 특정 문서, 파일, 데이터를 언급하는 경우
- 과거 대화 내용을 참조하는 경우
- 도메인 특화 지식이 필요한 경우
- "첨부", "파일", "문서" 등의 키워드가 있는 경우

검색이 불필요한 경우:
- 일반 상식 질문
- 수학 계산
- 간단한 대화
- 통계 분석 요청

응답 형식:
{
  "shouldRetrieve": true/false,
  "confidence": 0.0-1.0,
  "reasoning": "판단 근거"
}`;

  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: `질문: ${query}\n\n이 질문에 대해 지식 베이스 검색이 필요한가요?` }
  ];

  try {
    // Admin에서 활성화된 추론 모델 사용
    const modelPath = await getReasoningModel();
    
    let fullResponse = '';
    for await (const chunk of generateChatStream({
      model: modelPath,
      messages: messages as any,
      temperature: 0.1,
      stream: true,
    })) {
      fullResponse += chunk;
    }

    // JSON 추출 (코드 블록 제거)
    const jsonMatch = fullResponse.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const decision = JSON.parse(jsonMatch[0]);
      return {
        shouldRetrieve: decision.shouldRetrieve || false,
        confidence: decision.confidence || 0.5,
        reasoning: decision.reasoning || 'No reasoning provided',
      };
    }

    // JSON 파싱 실패 시 폴백: 키워드 기반 판단
    const keywords = ['첨부', '파일', '문서', '업로드', 'attachment', 'file', 'document'];
    const hasKeyword = keywords.some(kw => query.toLowerCase().includes(kw));
    
    return {
      shouldRetrieve: hasKeyword,
      confidence: hasKeyword ? 0.8 : 0.3,
      reasoning: hasKeyword ? 'Keyword-based fallback: found file/document mention' : 'Keyword-based fallback: no file/document mention',
    };
  } catch (error) {
    console.error('❌ Self-RAG retrieval decision error:', error);
    // 에러 시 보수적으로 검색 수행
    return {
      shouldRetrieve: true,
      confidence: 0.5,
      reasoning: 'Error in LLM decision, defaulting to retrieval',
    };
  }
}

/**
 * 검색 결과의 관련성 검증
 */
export async function verifyRetrievedContent(
  query: string,
  retrievedDocs: Array<{content: string; metadata: any; similarity?: number}>,
  config: SelfRAGConfig = DEFAULT_CONFIG
): Promise<VerificationResult> {
  if (retrievedDocs.length === 0) {
    return {
      isRelevant: false,
      confidence: 0,
      reasoning: 'No documents retrieved',
    };
  }

  const systemPrompt = `당신은 검색 결과의 관련성을 검증하는 전문가입니다.

사용자 질문과 검색된 문서 내용을 비교하여 관련성을 평가하세요.

평가 기준:
- 문서가 질문에 직접적으로 답하는가?
- 문서에 필요한 정보가 포함되어 있는가?
- 문서의 내용이 질문과 일치하는가?

응답 형식:
{
  "isRelevant": true/false,
  "confidence": 0.0-1.0,
  "reasoning": "평가 근거"
}`;

  const docSummary = retrievedDocs.map((doc, idx) => 
    `문서 ${idx + 1} (유사도: ${doc.similarity?.toFixed(2) || 'N/A'}):\n${doc.content.substring(0, 200)}...`
  ).join('\n\n');

  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: `질문: ${query}\n\n검색된 문서:\n${docSummary}\n\n이 문서들이 질문과 관련이 있나요?` }
  ];

  try {
    // Admin에서 활성화된 추론 모델 사용
    const modelPath = await getReasoningModel();
    
    let fullResponse = '';
    for await (const chunk of generateChatStream({
      model: modelPath,
      messages: messages as any,
      temperature: 0.1,
      stream: true,
    })) {
      fullResponse += chunk;
    }

    // JSON 추출
    const jsonMatch = fullResponse.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const verification = JSON.parse(jsonMatch[0]);
      return {
        isRelevant: verification.isRelevant || false,
        confidence: verification.confidence || 0.5,
        reasoning: verification.reasoning || 'No reasoning provided',
      };
    }

    // JSON 파싱 실패 시 폴백: 유사도 기반 판단
    const avgSimilarity = retrievedDocs.reduce((sum, doc) => sum + (doc.similarity || 0), 0) / retrievedDocs.length;
    const isRelevant = avgSimilarity >= config.verificationThreshold;
    
    return {
      isRelevant,
      confidence: avgSimilarity,
      reasoning: `Similarity-based fallback: average similarity ${avgSimilarity.toFixed(2)}`,
    };
  } catch (error) {
    console.error('❌ Self-RAG verification error:', error);
    // 에러 시 유사도 기반 판단
    const avgSimilarity = retrievedDocs.reduce((sum, doc) => sum + (doc.similarity || 0), 0) / retrievedDocs.length;
    return {
      isRelevant: avgSimilarity >= config.similarityThreshold,
      confidence: avgSimilarity,
      reasoning: 'Error in LLM verification, using similarity threshold',
    };
  }
}

/**
 * Self-RAG 메인 프로세스
 */
export async function selfRAG(
  query: string,
  conversationId: string,
  conversationHistory: Array<{role: string; content: string}>,
  config: SelfRAGConfig = DEFAULT_CONFIG
): Promise<SelfRAGResult> {
  console.log('🤖 Self-RAG: Starting retrieval decision...');

  // 1단계: 검색 필요성 판단
  const retrievalDecision = await decideRetrieval(query, conversationHistory, config);
  console.log(`🤖 Self-RAG: Retrieval decision: ${retrievalDecision.shouldRetrieve} (confidence: ${retrievalDecision.confidence.toFixed(2)})`);
  console.log(`🤖 Self-RAG: Reasoning: ${retrievalDecision.reasoning}`);

  if (!retrievalDecision.shouldRetrieve || retrievalDecision.confidence < 0.5) {
    console.log('🤖 Self-RAG: Skipping retrieval (not needed or low confidence)');
    return {
      context: [],
      sources: [],
      retrievalDecision,
      verificationResult: null,
      usedSelfRAG: false,
    };
  }

  // 2단계: 검색 수행
  console.log('🤖 Self-RAG: Performing retrieval...');
  const conversationDocs = await vectorStore.search(conversationId, query, 3);
  const knowledgeDocs = await vectorStore.searchKnowledgeBase(query, 3);
  const allDocs = [...conversationDocs, ...knowledgeDocs];

  if (allDocs.length === 0) {
    console.log('🤖 Self-RAG: No documents found');
    return {
      context: [],
      sources: [],
      retrievalDecision,
      verificationResult: {
        isRelevant: false,
        confidence: 0,
        reasoning: 'No documents retrieved',
      },
      usedSelfRAG: true,
    };
  }

  // 3단계: 검색 결과 검증
  console.log(`🤖 Self-RAG: Verifying ${allDocs.length} retrieved documents...`);
  const verificationResult = await verifyRetrievedContent(query, allDocs, config);
  console.log(`🤖 Self-RAG: Verification: ${verificationResult.isRelevant} (confidence: ${verificationResult.confidence.toFixed(2)})`);
  console.log(`🤖 Self-RAG: Reasoning: ${verificationResult.reasoning}`);

  if (!verificationResult.isRelevant || verificationResult.confidence < config.verificationThreshold) {
    console.log('🤖 Self-RAG: Retrieved content not relevant, returning empty context');
    return {
      context: [],
      sources: [],
      retrievalDecision,
      verificationResult,
      usedSelfRAG: true,
    };
  }

  // 4단계: 관련 문서만 반환
  const relevantDocs = allDocs.filter(doc => (doc.similarity || 0) >= config.similarityThreshold);
  
  // Citation 시스템 적용
  const citationDocs = relevantDocs.map(doc => ({
    id: doc.id,
    content: doc.content,
    similarity: doc.similarity || 0,
    metadata: doc.metadata,
  }));
  const citations = extractCitations(citationDocs);
  const citationPrompt = injectCitationPrompt();
  const citationContext = formatCitationsForLLMContext(citations.citations);
  
  const context = relevantDocs.map((doc, idx) => {
    const truncated = doc.content.length > 500 
      ? doc.content.substring(0, 500).replace(/\s+\S*$/, '') + '...'
      : doc.content;
    return `[${idx + 1}] [${doc.metadata.filename}]: ${truncated}`;
  });
  
  // 컨텍스트에 인용 정보 추가
  if (citationContext) {
    context.push(`\n${citationContext}`);
  }

  const sources = relevantDocs.map(doc => ({
    filename: doc.metadata.filename,
    similarity: doc.similarity || 0,
    chunkIndex: doc.metadata.chunkIndex || 0,
  }));

  console.log(`🤖 Self-RAG: Returning ${relevantDocs.length} relevant documents with ${citations.citations.length} citations`);

  return {
    context,
    sources,
    retrievalDecision,
    verificationResult,
    usedSelfRAG: true,
    citations,
    citationPrompt,
  };
}
