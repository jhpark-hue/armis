/**
 * Citation System - RAG 검색 결과 출처 인용
 * 
 * Medium 기사 참조:
 * - 출처 인용(citation)으로 환각 방지
 * - 응답에 참조 문서 정보 포함
 */

export interface Citation {
  id: string;
  documentName: string;
  chunkIndex: number;
  totalChunks: number;
  similarity: number;
  snippet: string;
  category?: string;
  fileType?: string;
  fileUrl?: string;
}

export interface CitationResult {
  citations: Citation[];
  formattedCitations: string;
  citationMap: Map<string, Citation>;
}

export interface DocumentChunkWithCitation {
  id: string;
  content: string;
  similarity: number;
  metadata: {
    filename: string;
    fileType: string;
    fileUrl?: string;
    chunkIndex: number;
    totalChunks: number;
    documentId?: string;
    category?: string;
  };
}

export function extractCitations(
  documents: DocumentChunkWithCitation[],
  snippetLength: number = 100
): CitationResult {
  const citations: Citation[] = [];
  const citationMap = new Map<string, Citation>();

  for (let i = 0; i < documents.length; i++) {
    const doc = documents[i];
    const citationId = `[${i + 1}]`;
    
    const citation: Citation = {
      id: citationId,
      documentName: doc.metadata.filename || '알 수 없는 문서',
      chunkIndex: doc.metadata.chunkIndex || 0,
      totalChunks: doc.metadata.totalChunks || 1,
      similarity: doc.similarity || 0,
      snippet: truncateText(doc.content, snippetLength),
      category: doc.metadata.category,
      fileType: doc.metadata.fileType,
      fileUrl: doc.metadata.fileUrl,
    };
    
    citations.push(citation);
    citationMap.set(citationId, citation);
  }

  return {
    citations,
    formattedCitations: formatCitationsForDisplay(citations),
    citationMap,
  };
}

function truncateText(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return text.substring(0, maxLength).trim() + '...';
}

export function formatCitationsForDisplay(citations: Citation[]): string {
  if (citations.length === 0) return '';

  const lines: string[] = ['\n---\n**참조 문서:**'];
  
  for (const citation of citations) {
    const similarityPercent = Math.round(citation.similarity * 100);
    const chunkInfo = citation.totalChunks > 1 
      ? ` (${citation.chunkIndex + 1}/${citation.totalChunks})`
      : '';
    
    lines.push(
      `${citation.id} **${citation.documentName}**${chunkInfo} - 유사도: ${similarityPercent}%`
    );
    
    if (citation.snippet) {
      lines.push(`   > "${citation.snippet}"`);
    }
  }

  return lines.join('\n');
}

export function formatCitationsForLLMContext(citations: Citation[]): string {
  if (citations.length === 0) return '';

  const lines: string[] = ['검색된 문서 정보:'];
  
  for (const citation of citations) {
    lines.push(
      `${citation.id} 문서: "${citation.documentName}" (유사도: ${Math.round(citation.similarity * 100)}%)`
    );
  }

  lines.push('\n답변 시 관련 출처를 [1], [2] 형식으로 인용하세요.');

  return lines.join('\n');
}

export function injectCitationPrompt(): string {
  return `
답변할 때 다음 규칙을 따르세요:
1. 검색된 문서에서 정보를 인용할 때 출처 번호를 표시하세요. 예: "매출이 증가했습니다 [1]"
2. 여러 문서를 참조할 경우 각각 표시하세요. 예: "A는 증가하고 [1], B는 감소했습니다 [2]"
3. 문서에 없는 정보는 추측하지 말고, "제공된 문서에서 확인할 수 없습니다"라고 답하세요.
4. 출처가 명확하지 않은 일반 지식은 인용 없이 답변해도 됩니다.
`;
}

export interface CitationStats {
  totalCitations: number;
  avgSimilarity: number;
  topDocument: string | null;
  categoryCounts: Record<string, number>;
}

export function analyzeCitations(citations: Citation[]): CitationStats {
  if (citations.length === 0) {
    return {
      totalCitations: 0,
      avgSimilarity: 0,
      topDocument: null,
      categoryCounts: {},
    };
  }

  const avgSimilarity = citations.reduce((sum, c) => sum + c.similarity, 0) / citations.length;
  
  const sortedByRelevance = [...citations].sort((a, b) => b.similarity - a.similarity);
  const topDocument = sortedByRelevance[0]?.documentName || null;

  const categoryCounts: Record<string, number> = {};
  for (const citation of citations) {
    const category = citation.category || '미분류';
    categoryCounts[category] = (categoryCounts[category] || 0) + 1;
  }

  return {
    totalCitations: citations.length,
    avgSimilarity,
    topDocument,
    categoryCounts,
  };
}
