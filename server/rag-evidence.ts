import type { DocumentChunkWithCitation } from "./citation-system";

type RetrievedChunk = Omit<DocumentChunkWithCitation, "id" | "similarity"> & {
  similarity?: number;
};

export function buildRagEvidence(
  question: string,
  attachments: readonly RetrievedChunk[],
  knowledge: readonly RetrievedChunk[],
  budget = 8_000,
) {
  const evidence: Array<{ citation: string; source: "attachment" | "knowledge_base"; filename: string; content: string }> = [];
  const citationDocuments: DocumentChunkWithCitation[] = [];
  let size = 2; // Serialized array delimiters, independent of the user question.
  const sources = [
    { kind: "attachment", chunks: attachments },
    { kind: "knowledge_base", chunks: knowledge },
  ] as const;
  for (const { kind, chunks } of sources) {
    for (const chunk of chunks) {
      const content = chunk.content.trim();
      if (!content) continue;
      const item = {
        citation: `[${evidence.length + 1}]`,
        source: kind,
        filename: (chunk.metadata.filename || "").slice(0, 256),
        content: "",
      };
      const remaining = budget - size - JSON.stringify(item).length - (evidence.length > 0 ? 1 : 0);
      if (remaining < 1) return { prompt: JSON.stringify({ question, evidence }), citationDocuments };
      // JSON escaping can grow faster than input length. Keep the evidence inside the wire budget.
      const limit = Math.min(remaining, content.length);
      let low = 0;
      let high = limit;
      while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        if (JSON.stringify(content.slice(0, middle)).length - 2 <= remaining) low = middle;
        else high = middle - 1;
      }
      item.content = content.slice(0, low).replace(/[\uD800-\uDBFF]$/, "").trimEnd();
      if (!item.content) continue;
      size += JSON.stringify(item).length + (evidence.length > 0 ? 1 : 0);
      evidence.push(item);
      citationDocuments.push({
        id: item.citation,
        content: item.content,
        similarity: chunk.similarity ?? 0,
        metadata: chunk.metadata,
      });
    }
  }

  return { prompt: JSON.stringify({ question, evidence }), citationDocuments };
}
