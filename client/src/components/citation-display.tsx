/**
 * Citation Display Component - RAG 검색 결과 출처 표시
 */

import { FileText, ExternalLink, ChevronDown, ChevronUp } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';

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

interface CitationDisplayProps {
  citations: Citation[];
  compact?: boolean;
}

function getSimilarityColor(similarity: number): string {
  if (similarity >= 0.8) return 'text-green-600 dark:text-green-400';
  if (similarity >= 0.6) return 'text-yellow-600 dark:text-yellow-400';
  return 'text-orange-600 dark:text-orange-400';
}

function getSimilarityBadgeVariant(similarity: number): 'default' | 'secondary' | 'outline' {
  if (similarity >= 0.8) return 'default';
  if (similarity >= 0.6) return 'secondary';
  return 'outline';
}

export function CitationBadge({ citation }: { citation: Citation }) {
  const similarityPercent = Math.round(citation.similarity * 100);
  
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge 
          variant={getSimilarityBadgeVariant(citation.similarity)}
          className="cursor-pointer text-xs"
          data-testid={`citation-badge-${citation.id}`}
        >
          {citation.id}
        </Badge>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-xs">
        <div className="space-y-1">
          <p className="font-medium">{citation.documentName}</p>
          <p className="text-xs text-muted-foreground">
            유사도: <span className={getSimilarityColor(citation.similarity)}>{similarityPercent}%</span>
          </p>
          {citation.snippet && (
            <p className="text-xs italic">"{citation.snippet}"</p>
          )}
        </div>
      </TooltipContent>
    </Tooltip>
  );
}

export function CitationList({ citations, compact = false }: CitationDisplayProps) {
  const [isOpen, setIsOpen] = useState(!compact);

  if (citations.length === 0) {
    return null;
  }

  if (compact) {
    return (
      <Collapsible open={isOpen} onOpenChange={setIsOpen}>
        <CollapsibleTrigger asChild>
          <Button variant="ghost" size="sm" className="gap-1 text-xs text-muted-foreground" data-testid="button-toggle-citations">
            <FileText className="h-3 w-3" />
            참조 문서 ({citations.length})
            {isOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="mt-2">
          <div className="space-y-1">
            {citations.map((citation) => (
              <CitationItem key={citation.id} citation={citation} compact />
            ))}
          </div>
        </CollapsibleContent>
      </Collapsible>
    );
  }

  return (
    <Card className="mt-4" data-testid="card-citations">
      <CardHeader className="py-3">
        <CardTitle className="flex items-center gap-2 text-sm">
          <FileText className="h-4 w-4" />
          참조 문서 ({citations.length})
        </CardTitle>
      </CardHeader>
      <CardContent className="py-2">
        <div className="space-y-2">
          {citations.map((citation) => (
            <CitationItem key={citation.id} citation={citation} />
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function CitationItem({ citation, compact = false }: { citation: Citation; compact?: boolean }) {
  const similarityPercent = Math.round(citation.similarity * 100);
  const chunkInfo = citation.totalChunks > 1 
    ? `${citation.chunkIndex + 1}/${citation.totalChunks}`
    : null;

  if (compact) {
    return (
      <div 
        className="flex items-center gap-2 text-xs text-muted-foreground"
        data-testid={`citation-item-${citation.id}`}
      >
        <Badge variant="outline" className="text-xs">{citation.id}</Badge>
        <span className="truncate flex-1">{citation.documentName}</span>
        <span className={getSimilarityColor(citation.similarity)}>{similarityPercent}%</span>
      </div>
    );
  }

  return (
    <div 
      className="flex items-start gap-3 p-2 rounded-md bg-muted/50"
      data-testid={`citation-item-${citation.id}`}
    >
      <Badge variant="secondary" className="shrink-0">{citation.id}</Badge>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-medium text-sm truncate">{citation.documentName}</span>
          {chunkInfo && (
            <Badge variant="outline" className="text-xs">
              {chunkInfo}
            </Badge>
          )}
          {citation.category && (
            <Badge variant="outline" className="text-xs">
              {citation.category}
            </Badge>
          )}
        </div>
        {citation.snippet && (
          <p className="text-xs text-muted-foreground mt-1 line-clamp-2 italic">
            "{citation.snippet}"
          </p>
        )}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <span className={`text-sm font-medium ${getSimilarityColor(citation.similarity)}`}>
          {similarityPercent}%
        </span>
        {citation.fileUrl && (
          <Button variant="ghost" size="icon" className="h-6 w-6" asChild>
            <a href={citation.fileUrl} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="h-3 w-3" />
            </a>
          </Button>
        )}
      </div>
    </div>
  );
}

// Alias for easier import
export const CitationDisplay = CitationList;

export function InlineCitation({ 
  text, 
  citations 
}: { 
  text: string; 
  citations: Citation[];
}) {
  const citationMap = new Map(citations.map(c => [c.id, c]));
  const citationRegex = /\[(\d+)\]/g;
  
  const parts: (string | { type: 'citation'; citation: Citation })[] = [];
  let lastIndex = 0;
  let match;

  while ((match = citationRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    
    const citationId = `[${match[1]}]`;
    const citation = citationMap.get(citationId);
    
    if (citation) {
      parts.push({ type: 'citation', citation });
    } else {
      parts.push(match[0]);
    }
    
    lastIndex = match.index + match[0].length;
  }
  
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return (
    <span>
      {parts.map((part, index) => {
        if (typeof part === 'string') {
          return <span key={index}>{part}</span>;
        }
        return <CitationBadge key={index} citation={part.citation} />;
      })}
    </span>
  );
}
