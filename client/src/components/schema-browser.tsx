/**
 * 스키마 브라우저 컴포넌트
 * Enterprise급 데이터셋 미리보기 - 컬럼 타입, 샘플값, 통계 정보 표시
 */

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Database, Columns, Eye, BarChart3, ChevronDown, Hash, Calendar, Type, ToggleLeft } from "lucide-react";
import { useState } from "react";

interface ColumnInfo {
  name: string;
  dtype_raw: string;
  semantic_type: string;
  semantic_type_korean: string;
  non_null_count: number;
  null_count: number;
  null_pct: number;
  unique_count: number;
  unique_pct: number;
  sample_values: string[];
  statistics: Record<string, any>;
}

interface SchemaBrowserData {
  success: boolean;
  type?: string;
  datasetName?: string;
  dataset_shape?: {
    rows: number;
    columns: number;
    memory_usage_mb: number;
  };
  columns_info?: ColumnInfo[];
  data_preview?: {
    columns: string[];
    rows: string[][];
    total_rows: number;
  };
  quick_stats?: {
    numeric_columns: number;
    categorical_columns: number;
    total_missing_values: number;
    missing_pct: number;
    complete_rows: number;
    complete_rows_pct: number;
    duplicate_rows: number;
  };
  error?: string;
}

interface SchemaBrowserProps {
  data: SchemaBrowserData;
}

const TYPE_ICONS: Record<string, React.ReactNode> = {
  numeric: <Hash className="h-3 w-3" />,
  categorical: <Type className="h-3 w-3" />,
  datetime: <Calendar className="h-3 w-3" />,
  boolean: <ToggleLeft className="h-3 w-3" />,
  string: <Type className="h-3 w-3" />,
  text: <Type className="h-3 w-3" />,
};

const TYPE_COLORS: Record<string, string> = {
  numeric: 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200',
  categorical: 'bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-200',
  datetime: 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200',
  boolean: 'bg-orange-100 text-orange-800 dark:bg-orange-900 dark:text-orange-200',
  string: 'bg-gray-100 text-gray-800 dark:bg-gray-900 dark:text-gray-200',
  text: 'bg-gray-100 text-gray-800 dark:bg-gray-900 dark:text-gray-200',
};

function ColumnCard({ column }: { column: ColumnInfo }) {
  const [isOpen, setIsOpen] = useState(false);
  
  return (
    <Collapsible open={isOpen} onOpenChange={setIsOpen}>
      <CollapsibleTrigger asChild>
        <div 
          className="flex items-center justify-between p-3 bg-muted/50 rounded-lg cursor-pointer hover-elevate"
          data-testid={`column-card-${column.name}`}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="text-muted-foreground">
              {TYPE_ICONS[column.semantic_type] || <Type className="h-3 w-3" />}
            </span>
            <span className="font-mono text-sm truncate">{column.name}</span>
            <Badge 
              variant="secondary" 
              className={`text-xs ${TYPE_COLORS[column.semantic_type] || ''}`}
            >
              {column.semantic_type_korean}
            </Badge>
          </div>
          <div className="flex items-center gap-2">
            {column.null_pct > 0 && (
              <Badge variant="outline" className="text-xs">
                {column.null_pct}% 결측
              </Badge>
            )}
            <ChevronDown className={`h-4 w-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
          </div>
        </div>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="px-3 py-2 space-y-2 text-sm border-l-2 border-muted ml-3">
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div>
              <span className="text-muted-foreground">비결측값:</span>{' '}
              <span className="font-medium">{column.non_null_count.toLocaleString('ko-KR')}</span>
            </div>
            <div>
              <span className="text-muted-foreground">고유값:</span>{' '}
              <span className="font-medium">{column.unique_count.toLocaleString('ko-KR')} ({column.unique_pct}%)</span>
            </div>
          </div>
          
          {column.sample_values.length > 0 && (
            <div>
              <span className="text-xs text-muted-foreground">샘플값:</span>
              <div className="flex flex-wrap gap-1 mt-1">
                {column.sample_values.map((val, idx) => (
                  <Badge key={idx} variant="outline" className="text-xs font-mono">
                    {val}
                  </Badge>
                ))}
              </div>
            </div>
          )}
          
          {Object.keys(column.statistics).length > 0 && (
            <div>
              <span className="text-xs text-muted-foreground">통계:</span>
              <div className="grid grid-cols-3 gap-1 mt-1 text-xs">
                {column.semantic_type === 'numeric' && (
                  <>
                    {column.statistics.min !== undefined && (
                      <div>최소: <span className="font-mono">{column.statistics.min}</span></div>
                    )}
                    {column.statistics.max !== undefined && (
                      <div>최대: <span className="font-mono">{column.statistics.max}</span></div>
                    )}
                    {column.statistics.mean !== undefined && (
                      <div>평균: <span className="font-mono">{column.statistics.mean?.toFixed(2)}</span></div>
                    )}
                  </>
                )}
                {column.semantic_type === 'categorical' && column.statistics.top_values && (
                  <div className="col-span-3">
                    상위값: {Object.entries(column.statistics.top_values).slice(0, 3).map(([k, v]) => (
                      <span key={k} className="mr-2">{k} ({String(v)})</span>
                    ))}
                  </div>
                )}
                {column.semantic_type === 'datetime' && (
                  <>
                    {column.statistics.min && <div>시작: {column.statistics.min.split('T')[0]}</div>}
                    {column.statistics.max && <div>종료: {column.statistics.max.split('T')[0]}</div>}
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function SchemaBrowser({ data }: SchemaBrowserProps) {
  if (!data || !data.success) {
    return (
      <Card className="mt-4" data-testid="card-schema-error">
        <CardContent className="pt-4">
          <p className="text-sm text-destructive">
            스키마 분석에 실패했습니다: {data?.error || "알 수 없는 오류"}
          </p>
        </CardContent>
      </Card>
    );
  }

  const { datasetName, dataset_shape, columns_info = [], data_preview, quick_stats } = data;

  return (
    <Card className="mt-4" data-testid="card-schema-browser">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <CardTitle className="text-base flex items-center gap-2">
            <Database className="h-4 w-4 text-primary" />
            스키마 브라우저
          </CardTitle>
          <div className="flex items-center gap-2 flex-wrap">
            {datasetName && (
              <Badge variant="outline" data-testid="badge-dataset-name">
                {datasetName}
              </Badge>
            )}
            {dataset_shape && (
              <Badge variant="secondary">
                {dataset_shape.rows.toLocaleString('ko-KR')}행 x {dataset_shape.columns}열
              </Badge>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent>
        <Tabs defaultValue="columns" className="w-full">
          <TabsList className="grid w-full grid-cols-3 mb-4">
            <TabsTrigger value="columns" className="text-xs" data-testid="tab-columns">
              <Columns className="h-3 w-3 mr-1" />
              컬럼 정보
            </TabsTrigger>
            <TabsTrigger value="preview" className="text-xs" data-testid="tab-preview">
              <Eye className="h-3 w-3 mr-1" />
              미리보기
            </TabsTrigger>
            <TabsTrigger value="stats" className="text-xs" data-testid="tab-stats">
              <BarChart3 className="h-3 w-3 mr-1" />
              요약 통계
            </TabsTrigger>
          </TabsList>

          <TabsContent value="columns">
            <ScrollArea className="h-80">
              <div className="space-y-2">
                {columns_info.map((col) => (
                  <ColumnCard key={col.name} column={col} />
                ))}
              </div>
            </ScrollArea>
          </TabsContent>

          <TabsContent value="preview">
            {data_preview && (
              <ScrollArea className="h-80">
                <Table>
                  <TableHeader>
                    <TableRow>
                      {data_preview.columns.map((col, idx) => (
                        <TableHead key={idx} className="text-xs font-mono whitespace-nowrap">
                          {col}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data_preview.rows.map((row, rowIdx) => (
                      <TableRow key={rowIdx}>
                        {row.map((cell, cellIdx) => (
                          <TableCell key={cellIdx} className="text-xs font-mono py-1 max-w-32 truncate">
                            {cell || <span className="text-muted-foreground italic">null</span>}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </ScrollArea>
            )}
          </TabsContent>

          <TabsContent value="stats">
            {quick_stats && (
              <div className="grid grid-cols-2 gap-3" data-testid="section-quick-stats">
                <div className="p-3 bg-muted/50 rounded-lg text-center">
                  <div className="text-2xl font-semibold text-blue-600 dark:text-blue-400">
                    {quick_stats.numeric_columns}
                  </div>
                  <div className="text-xs text-muted-foreground">숫자 컬럼</div>
                </div>
                <div className="p-3 bg-muted/50 rounded-lg text-center">
                  <div className="text-2xl font-semibold text-purple-600 dark:text-purple-400">
                    {quick_stats.categorical_columns}
                  </div>
                  <div className="text-xs text-muted-foreground">범주형 컬럼</div>
                </div>
                <div className="p-3 bg-muted/50 rounded-lg text-center">
                  <div className="text-2xl font-semibold">
                    {quick_stats.complete_rows_pct}%
                  </div>
                  <div className="text-xs text-muted-foreground">완전한 행</div>
                </div>
                <div className="p-3 bg-muted/50 rounded-lg text-center">
                  <div className="text-2xl font-semibold text-amber-600 dark:text-amber-400">
                    {quick_stats.duplicate_rows}
                  </div>
                  <div className="text-xs text-muted-foreground">중복 행</div>
                </div>
                <div className="col-span-2 p-3 bg-muted/50 rounded-lg text-center">
                  <div className="text-lg font-semibold">
                    {quick_stats.total_missing_values.toLocaleString('ko-KR')}
                    <span className="text-sm font-normal text-muted-foreground ml-1">
                      ({quick_stats.missing_pct}%)
                    </span>
                  </div>
                  <div className="text-xs text-muted-foreground">총 결측값</div>
                </div>
              </div>
            )}
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}
