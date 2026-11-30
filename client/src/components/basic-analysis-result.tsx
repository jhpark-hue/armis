import { useState, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { ArrowUp, ArrowDown, ArrowUpDown } from "lucide-react";
import { cn } from "@/lib/utils";

interface BasicAnalysisResultProps {
  data: any[];
  summary?: string;
  visualizable?: boolean;
  chartType?: string;
}

type SortDirection = 'asc' | 'desc' | null;

export function BasicAnalysisResult({ data, summary, visualizable, chartType }: BasicAnalysisResultProps) {
  const [sortColumn, setSortColumn] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<SortDirection>(null);

  if (!data || data.length === 0) {
    return (
      <Card data-testid="basic-analysis-result-empty">
        <CardContent className="pt-6">
          <p className="text-sm text-muted-foreground">데이터가 없습니다.</p>
        </CardContent>
      </Card>
    );
  }

  const columns = Object.keys(data[0]);
  const displayLimit = 100;

  // 정렬된 데이터 계산
  const sortedData = useMemo(() => {
    if (!sortColumn || !sortDirection) {
      return data;
    }

    return [...data].sort((a, b) => {
      const aVal = a[sortColumn];
      const bVal = b[sortColumn];

      // null/undefined 처리
      if (aVal == null && bVal == null) return 0;
      if (aVal == null) return sortDirection === 'asc' ? 1 : -1;
      if (bVal == null) return sortDirection === 'asc' ? -1 : 1;

      // 숫자 비교
      if (typeof aVal === 'number' && typeof bVal === 'number') {
        return sortDirection === 'asc' ? aVal - bVal : bVal - aVal;
      }

      // 문자열 비교 (숫자로 파싱 가능한 경우)
      const aNum = parseFloat(String(aVal).replace(/,/g, ''));
      const bNum = parseFloat(String(bVal).replace(/,/g, ''));
      if (!isNaN(aNum) && !isNaN(bNum)) {
        return sortDirection === 'asc' ? aNum - bNum : bNum - aNum;
      }

      // 일반 문자열 비교 (한글 포함)
      const aStr = String(aVal);
      const bStr = String(bVal);
      const comparison = aStr.localeCompare(bStr, 'ko');
      return sortDirection === 'asc' ? comparison : -comparison;
    });
  }, [data, sortColumn, sortDirection]);

  const displayData = sortedData.slice(0, displayLimit);
  const hasMore = data.length > displayLimit;

  // 컬럼 헤더 클릭 핸들러
  const handleSort = (column: string) => {
    if (sortColumn === column) {
      // 같은 컬럼 클릭: asc → desc → null 순환
      if (sortDirection === 'asc') {
        setSortDirection('desc');
      } else if (sortDirection === 'desc') {
        setSortColumn(null);
        setSortDirection(null);
      }
    } else {
      // 다른 컬럼 클릭: 오름차순으로 시작
      setSortColumn(column);
      setSortDirection('asc');
    }
  };

  // 정렬 아이콘 렌더링
  const renderSortIcon = (column: string) => {
    if (sortColumn !== column) {
      return <ArrowUpDown className="h-3.5 w-3.5 text-muted-foreground/50" />;
    }
    if (sortDirection === 'asc') {
      return <ArrowUp className="h-3.5 w-3.5 text-primary" />;
    }
    if (sortDirection === 'desc') {
      return <ArrowDown className="h-3.5 w-3.5 text-primary" />;
    }
    return <ArrowUpDown className="h-3.5 w-3.5 text-muted-foreground/50" />;
  };

  return (
    <Card className="w-full" data-testid="basic-analysis-result">
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle className="text-base">분석 결과</CardTitle>
          <div className="flex items-center gap-2">
            {visualizable && chartType && (
              <Badge variant="secondary" className="text-xs">
                {chartType === 'bar' && '막대 차트'}
                {chartType === 'line' && '선 차트'}
                {chartType === 'scatter' && '산점도'}
              </Badge>
            )}
            <Badge variant="outline" className="text-xs">
              {data.length.toLocaleString()}개 행
            </Badge>
          </div>
        </div>
        {summary && (
          <p className="text-sm text-muted-foreground mt-2">{summary}</p>
        )}
      </CardHeader>
      <CardContent>
        <div className="rounded-md border overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                {columns.map((col) => (
                  <TableHead 
                    key={col} 
                    className={cn(
                      "font-semibold cursor-pointer select-none hover-elevate transition-colors",
                      sortColumn === col && "bg-muted/50"
                    )}
                    onClick={() => handleSort(col)}
                    data-testid={`sort-header-${col}`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span>{col}</span>
                      {renderSortIcon(col)}
                    </div>
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {displayData.map((row, idx) => (
                <TableRow key={idx} data-testid={`table-row-${idx}`}>
                  {columns.map((col) => (
                    <TableCell key={col} className="font-mono text-sm">
                      {row[col] !== null && row[col] !== undefined
                        ? typeof row[col] === 'number'
                          ? row[col].toLocaleString()
                          : String(row[col])
                        : '-'}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        {hasMore && (
          <p className="text-xs text-muted-foreground mt-2 text-center">
            처음 {displayLimit}개 행만 표시됩니다. 전체 {data.length.toLocaleString()}개 행 중
          </p>
        )}
        {sortColumn && sortDirection && (
          <p className="text-xs text-muted-foreground mt-2 text-center">
            {sortColumn} 기준 {sortDirection === 'asc' ? '오름차순' : '내림차순'} 정렬됨
          </p>
        )}
      </CardContent>
    </Card>
  );
}
