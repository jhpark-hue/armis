import { useState, useRef } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import Papa from "papaparse";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Plus, Upload, Trash2, Save, X, Database, FileText, GitMerge, Play, TrendingUp, AlertCircle, Shield, Columns, Edit2, Sparkles, BarChart3, AlertTriangle, Loader2, Download, ArrowRightLeft, RefreshCw, CheckCircle2, XCircle, Clock, Workflow, Link2, GitBranch, FileBarChart, ChevronDown, ChevronUp, BookOpen, Layers } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { AnalysisDataset } from "@shared/schema";
import { AddColumnDialog } from "@/components/dataset/add-column-dialog";
import { EditColumnDialog } from "@/components/dataset/edit-column-dialog";
import { MetricRegistryDialog } from "@/components/dataset/metric-registry-dialog";
import { ColumnMetadataDialog } from "@/components/dataset/column-metadata-dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";

type DataType = "structured" | "unstructured" | "hybrid";

// ===== PyJanitor 스타일 데이터 클리닝 유틸리티 =====

interface DataQualityReport {
  totalRows: number;
  totalColumns: number;
  emptyColumns: string[];
  emptyRows: number[];
  missingValuesByColumn: Record<string, { count: number; percentage: number }>;
  duplicateRows: number;
  specialFormatsDetected: {
    percentColumns: string[];
    currencyColumns: string[];
    dateColumns: string[];
  };
}

interface CleaningOptions {
  cleanColumnNames: boolean;      // snake_case 변환
  removeEmptyColumns: boolean;    // 빈 열 제거
  removeEmptyRows: boolean;       // 빈 행 제거
  convertPercentages: boolean;    // "5%" → 0.05
  convertCurrency: boolean;       // "₩1,000" → 1000
  trimWhitespace: boolean;        // 공백 제거
  fillEmptyWithZero: boolean;     // 빈 셀을 0으로 채우기
  fillEmptyWithNA: boolean;       // 빈 셀을 N/A로 채우기
}

const defaultCleaningOptions: CleaningOptions = {
  cleanColumnNames: true,
  removeEmptyColumns: true,
  removeEmptyRows: true,
  convertPercentages: true,
  convertCurrency: true,
  trimWhitespace: true,
  fillEmptyWithZero: false,
  fillEmptyWithNA: false,
};

// PyJanitor clean_names() 스타일 컬럼명 정규화
function cleanColumnName(col: string, idx: number): string {
  if (!col || col.trim() === '') return `column_${idx + 1}`;
  
  return col
    .replace(/^\uFEFF/, '')         // BOM 제거
    .trim()                          // 앞뒤 공백 제거
    .toLowerCase()                   // 소문자화
    .replace(/[\r\n\t]+/g, ' ')     // 개행/탭 → 공백
    .replace(/\s+/g, '_')           // 공백 → 밑줄
    .replace(/[^a-z0-9가-힣ㄱ-ㅎㅏ-ㅣ_]/g, '') // 특수문자 제거 (한글 유지)
    .replace(/_+/g, '_')            // 연속 밑줄 제거
    .replace(/^_|_$/g, '')          // 앞뒤 밑줄 제거
    .replace(/^([0-9])/, '_$1')     // 숫자로 시작하면 밑줄 추가
    .substring(0, 64) || `column_${idx + 1}`;
}

// 빈 열 감지
function detectEmptyColumns(columns: string[], rows: any[][]): string[] {
  return columns.filter((col, idx) => 
    rows.every(row => {
      const val = row[idx];
      return val === null || val === undefined || val === '' || 
             (typeof val === 'string' && val.trim() === '');
    })
  );
}

// 빈 행 감지 (인덱스 반환)
function detectEmptyRows(rows: any[][]): number[] {
  return rows.map((row, idx) => ({
    idx,
    isEmpty: row.every(cell => 
      cell === null || cell === undefined || cell === '' ||
      (typeof cell === 'string' && cell.trim() === '')
    )
  })).filter(r => r.isEmpty).map(r => r.idx);
}

// 백분율 문자열 감지 및 변환
function isPercentageValue(value: any): boolean {
  if (typeof value !== 'string') return false;
  return /^-?\d+(\.\d+)?%$/.test(value.trim());
}

function parsePercentage(value: string): number {
  return parseFloat(value.replace('%', '')) / 100;
}

// 통화 문자열 감지 및 변환
function isCurrencyValue(value: any): boolean {
  if (typeof value !== 'string') return false;
  return /^[₩$€¥£]?[\d,]+(\.\d+)?$/.test(value.trim().replace(/\s/g, ''));
}

function parseCurrency(value: string): number {
  return parseFloat(value.replace(/[₩$€¥£,\s]/g, ''));
}

// 특수 포맷 컬럼 감지
function detectSpecialFormatColumns(columns: string[], rows: any[][]): {
  percentColumns: string[];
  currencyColumns: string[];
  dateColumns: string[];
} {
  const percentColumns: string[] = [];
  const currencyColumns: string[] = [];
  const dateColumns: string[] = [];
  
  columns.forEach((col, idx) => {
    const sampleValues = rows.slice(0, Math.min(100, rows.length))
      .map(row => row[idx])
      .filter(v => v !== null && v !== undefined && v !== '');
    
    if (sampleValues.length === 0) return;
    
    const percentCount = sampleValues.filter(isPercentageValue).length;
    const currencyCount = sampleValues.filter(isCurrencyValue).length;
    
    // 80% 이상이 해당 포맷이면 해당 타입으로 분류
    if (percentCount / sampleValues.length >= 0.8) {
      percentColumns.push(col);
    } else if (currencyCount / sampleValues.length >= 0.8) {
      currencyColumns.push(col);
    }
  });
  
  return { percentColumns, currencyColumns, dateColumns };
}

// 결측값 통계 계산
function calculateMissingValues(columns: string[], rows: any[][]): Record<string, { count: number; percentage: number }> {
  const result: Record<string, { count: number; percentage: number }> = {};
  const totalRows = rows.length;
  
  columns.forEach((col, idx) => {
    const missingCount = rows.filter(row => {
      const val = row[idx];
      return val === null || val === undefined || val === '' ||
             (typeof val === 'string' && val.trim() === '');
    }).length;
    
    result[col] = {
      count: missingCount,
      percentage: totalRows > 0 ? Math.round((missingCount / totalRows) * 100 * 10) / 10 : 0
    };
  });
  
  return result;
}

// 중복 행 감지
function countDuplicateRows(rows: any[][]): number {
  const seen = new Set<string>();
  let duplicates = 0;
  
  rows.forEach(row => {
    const key = JSON.stringify(row);
    if (seen.has(key)) {
      duplicates++;
    } else {
      seen.add(key);
    }
  });
  
  return duplicates;
}

// 데이터 품질 리포트 생성
function generateQualityReport(columns: string[], rows: any[][]): DataQualityReport {
  return {
    totalRows: rows.length,
    totalColumns: columns.length,
    emptyColumns: detectEmptyColumns(columns, rows),
    emptyRows: detectEmptyRows(rows),
    missingValuesByColumn: calculateMissingValues(columns, rows),
    duplicateRows: countDuplicateRows(rows),
    specialFormatsDetected: detectSpecialFormatColumns(columns, rows),
  };
}

// 데이터 클리닝 적용
function applyDataCleaning(
  columns: string[],
  rows: any[][],
  options: CleaningOptions
): { columns: string[]; rows: any[][] } {
  let cleanedColumns = [...columns];
  let cleanedRows = rows.map(row => [...row]);
  
  // 1. 빈 행 제거
  if (options.removeEmptyRows) {
    const emptyRowIndices = new Set(detectEmptyRows(cleanedRows));
    cleanedRows = cleanedRows.filter((_, idx) => !emptyRowIndices.has(idx));
  }
  
  // 2. 빈 열 제거
  if (options.removeEmptyColumns) {
    const emptyColNames = new Set(detectEmptyColumns(cleanedColumns, cleanedRows));
    const keepIndices = cleanedColumns.map((col, idx) => ({ col, idx }))
      .filter(({ col }) => !emptyColNames.has(col))
      .map(({ idx }) => idx);
    
    cleanedColumns = keepIndices.map(idx => cleanedColumns[idx]);
    cleanedRows = cleanedRows.map(row => keepIndices.map(idx => row[idx]));
  }
  
  // 3. 값 정리 (공백 제거, 포맷 변환, 빈 셀 채우기)
  cleanedRows = cleanedRows.map(row => 
    row.map((cell, colIdx) => {
      let value = cell;
      
      // 공백 제거
      if (options.trimWhitespace && typeof value === 'string') {
        value = value.trim();
      }
      
      // 빈 셀 처리 (0 또는 N/A로 채우기)
      const isEmpty = value === null || value === undefined || value === '' || 
                      (typeof value === 'string' && value.trim() === '');
      if (isEmpty) {
        if (options.fillEmptyWithZero) {
          return 0;
        } else if (options.fillEmptyWithNA) {
          return 'N/A';
        }
        return value;
      }
      
      // 백분율 변환
      if (options.convertPercentages && isPercentageValue(value)) {
        value = parsePercentage(value);
      }
      
      // 통화 변환
      if (options.convertCurrency && isCurrencyValue(value) && !isPercentageValue(cell)) {
        value = parseCurrency(value);
      }
      
      return value;
    })
  );
  
  return { columns: cleanedColumns, rows: cleanedRows };
}

function DuckDBPreviewRows({ datasetId, columns }: { datasetId: string; columns: string[] }) {
  const { data, isLoading } = useQuery<{ columns: string[]; data: any[][]; pagination: any }>({
    queryKey: ['/api/analysis-datasets', datasetId, 'data', 10],
    queryFn: () => fetch(`/api/analysis-datasets/${datasetId}/data?limit=10`).then(r => r.json()),
    staleTime: 5 * 60 * 1000,
  });

  if (isLoading) {
    return (
      <TableRow>
        <TableCell colSpan={columns.length + 1} className="text-center py-4 text-muted-foreground text-sm">
          <Loader2 className="h-4 w-4 animate-spin inline mr-2" />
          데이터 로딩 중...
        </TableCell>
      </TableRow>
    );
  }

  const rows = data?.data ?? [];
  if (rows.length === 0) {
    return (
      <TableRow>
        <TableCell colSpan={columns.length + 1} className="text-center py-4 text-muted-foreground text-sm">
          미리보기 데이터 없음 (서버 재시작 시 DuckDB 휘발)
        </TableCell>
      </TableRow>
    );
  }

  return (
    <>
      {rows.slice(0, 10).map((row: any[], rowIdx: number) => (
        <TableRow key={rowIdx}>
          <TableCell className="font-medium sticky left-0 bg-card z-10 border-r">{rowIdx + 1}</TableCell>
          {columns.map((col, colIdx) => {
            const val = Array.isArray(row) ? row[colIdx] : (row as any)[col];
            const display = val === null || val === undefined ? '' : String(val);
            return (
              <TableCell key={colIdx} className="whitespace-nowrap max-w-[200px] truncate" title={display}>
                {display}
              </TableCell>
            );
          })}
        </TableRow>
      ))}
    </>
  );
}

export function AnalysisData() {
  const { toast } = useToast();
  const [showUploadForm, setShowUploadForm] = useState(false);
  const [editingDataset, setEditingDataset] = useState<AnalysisDataset | null>(null);
  const [datasetName, setDatasetName] = useState("");
  const [dataType, setDataType] = useState<DataType>("structured");
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [parsedData, setParsedData] = useState<{ columns: string[], rows: any[][], totalRows?: number } | null>(null);
  const [editedData, setEditedData] = useState<any[][] | null>(null);
  const [maskPII, setMaskPII] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [showAddColumnDialog, setShowAddColumnDialog] = useState(false);
  const [selectedDatasetForColumn, setSelectedDatasetForColumn] = useState<AnalysisDataset | null>(null);
  const [selectedDatasetForMetrics, setSelectedDatasetForMetrics] = useState<AnalysisDataset | null>(null);
  const [selectedDatasetForColMeta, setSelectedDatasetForColMeta] = useState<AnalysisDataset | null>(null);
  const [showEditColumnDialog, setShowEditColumnDialog] = useState(false);
  const [editingColumnName, setEditingColumnName] = useState<string | null>(null);
  const [editingColumnMeta, setEditingColumnMeta] = useState<any>(null);
  
  // PyJanitor 스타일 데이터 클리닝 상태
  const [cleaningOptions, setCleaningOptions] = useState<CleaningOptions>(defaultCleaningOptions);
  const [qualityReport, setQualityReport] = useState<DataQualityReport | null>(null);
  const [rawParsedData, setRawParsedData] = useState<{ columns: string[], rows: any[][] } | null>(null);
  const [originalColumns, setOriginalColumns] = useState<string[] | null>(null); // 원본 헤더 보존
  const [isCleaningApplied, setIsCleaningApplied] = useState(false);

  // JSON API 데이터 소스 상태
  const [showApiImport, setShowApiImport] = useState(false);
  const [apiUrl, setApiUrl] = useState("");
  const [apiDataPath, setApiDataPath] = useState("");
  const [isLoadingApi, setIsLoadingApi] = useState(false);
  
  // 클립보드 붙여넣기 상태
  const [clipboardText, setClipboardText] = useState("");
  
  // 데이터 블렌딩/JOIN 상태
  const [showBlendDialog, setShowBlendDialog] = useState(false);
  const [blendSourceId, setBlendSourceId] = useState("");
  const [blendTargetId, setBlendTargetId] = useState("");
  const [blendJoinColumn, setBlendJoinColumn] = useState("");
  
  // Parquet 파일 업로드 상태
  const [isLoadingParquet, setIsLoadingParquet] = useState(false);
  const parquetInputRef = useRef<HTMLInputElement>(null);
  
  // 대용량 CSV 서버사이드 업로드 상태
  const [isUploadingCsv, setIsUploadingCsv] = useState(false);
  const [csvUploadProgress, setCsvUploadProgress] = useState<string | null>(null);
  const LARGE_FILE_THRESHOLD_MB = 5; // 5MB 초과 시 서버사이드 파싱

  // EDA 보고서 상태 (ID가 설정되면 해당 데이터셋의 보고서가 표시됨)
  const [edaReportDatasetId, setEdaReportDatasetId] = useState<string | null>(null);

  // Helper: 행에서 컬럼 값 추출 (배열 또는 객체 처리)
  const getCellValue = (row: any, colIndex: number, columns: string[]): any => {
    if (Array.isArray(row)) {
      return row[colIndex] ?? '';
    } else if (typeof row === 'object' && row !== null) {
      return row[columns[colIndex]] ?? '';
    }
    return '';
  };

  const { data: datasets = [], isLoading } = useQuery<AnalysisDataset[]>({
    queryKey: ["/api/analysis-datasets"],
  });

  // EDA 보고서 쿼리
  interface EDAReport {
    generatedAt: string;
    basicInfo: {
      datasetName: string;
      totalRows: number;
      totalColumns: number;
      createdAt: string;
      filename: string;
    };
    qualitySummary: {
      numericColumns: number;
      categoricalColumns: number;
      datetimeColumns: number;
      avgMissingPercent: number;
      avgOutlierPercent: number;
      columnsWithHighMissing: string[];
      columnsWithHighOutliers: string[];
    };
    columnAnalysis: Array<{
      columnName: string;
      columnIndex: number;
      inferredType: string;
      type: string;
      nullCount: number;
      nullPercent: number;
      uniqueCount: number;
      cardinality: string;
      min?: number;
      max?: number;
      mean?: number;
      median?: number;
      std?: number;
      outlierCount?: number;
      outlierPercent?: number;
      distribution?: string;
      topValues?: Array<{ value: string; count: number; percent: number }>;
    }>;
    correlationMatrix: Record<string, Record<string, number>> | null;
    highCorrelations: Array<{ col1: string; col2: string; correlation: number }>;
    recommendations: string[];
  }

  const { data: edaReportData, isLoading: isLoadingEda } = useQuery<{ report: EDAReport | null }>({
    queryKey: ["/api/analysis-datasets", edaReportDatasetId, "eda-report"],
    queryFn: async () => {
      if (!edaReportDatasetId) return { report: null };
      const response = await fetch(`/api/analysis-datasets/${edaReportDatasetId}/eda-report`);
      return response.json();
    },
    enabled: !!edaReportDatasetId,
  });

  const createDatasetMutation = useMutation({
    mutationFn: async (data: any) => {
      return await apiRequest("/api/analysis-datasets", {
        method: "POST",
        body: JSON.stringify(data),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/analysis-datasets"] });
      toast({
        title: "분석 데이터 추가 완료",
        description: "데이터셋이 성공적으로 저장되었습니다.",
      });
      resetForm();
    },
    onError: () => {
      toast({
        title: "분석 데이터 추가 실패",
        description: "데이터셋 저장 중 오류가 발생했습니다.",
        variant: "destructive",
      });
    },
  });

  const updateDatasetMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string, data: any }) => {
      return await apiRequest(`/api/analysis-datasets/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/analysis-datasets"] });
      toast({
        title: "데이터 수정 완료",
        description: "데이터가 성공적으로 수정되었습니다.",
      });
      setEditingDataset(null);
      setEditedData(null);
    },
    onError: () => {
      toast({
        title: "데이터 수정 실패",
        description: "데이터 수정 중 오류가 발생했습니다.",
        variant: "destructive",
      });
    },
  });

  const deleteDatasetMutation = useMutation({
    mutationFn: async (id: string) => {
      return await apiRequest(`/api/analysis-datasets/${id}`, {
        method: "DELETE",
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/analysis-datasets"] });
      toast({
        title: "데이터셋 삭제 완료",
        description: "데이터셋이 성공적으로 삭제되었습니다.",
      });
    },
    onError: () => {
      toast({
        title: "데이터셋 삭제 실패",
        variant: "destructive",
      });
    },
  });

  const toggleHelpEnabledMutation = useMutation({
    mutationFn: async ({ id, helpEnabled }: { id: string; helpEnabled: boolean }) => {
      return await apiRequest(`/api/analysis-datasets/${id}/help-enabled`, {
        method: "PATCH",
        body: JSON.stringify({ helpEnabled }),
        headers: { "Content-Type": "application/json" },
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/analysis-datasets"] });
    },
    onError: () => {
      toast({
        title: "분석 도움말 설정 변경 실패",
        variant: "destructive",
      });
    },
  });

  const analyzeMetadataMutation = useMutation({
    mutationFn: async (id: string) => {
      return await apiRequest(`/api/datasets/${id}/analyze-metadata`, {
        method: "POST",
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/analysis-datasets"] });
      toast({
        title: "메타데이터 분석 완료",
        description: "데이터셋이 성공적으로 분석되었습니다.",
      });
    },
    onError: (error: any) => {
      toast({
        title: "메타데이터 분석 실패",
        description: error.message || "분석 중 오류가 발생했습니다.",
        variant: "destructive",
      });
    },
  });

  const runBatchJobMutation = useMutation({
    mutationFn: async (jobName: string) => {
      return await apiRequest(`/api/batch/run/${jobName}`, {
        method: "POST",
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/analysis-datasets"] });
      toast({
        title: "배치 작업 완료",
        description: "모든 데이터셋이 성공적으로 분석되었습니다.",
      });
    },
    onError: (error: any) => {
      toast({
        title: "배치 작업 실패",
        description: error.message || "배치 실행 중 오류가 발생했습니다.",
        variant: "destructive",
      });
    },
  });

  const sanitizeColumnName = (name: string, index: number): string => {
    if (!name || typeof name !== 'string') {
      return `Column_${index + 1}`;
    }
    
    let sanitized = name
      .replace(/^\uFEFF/, '')
      .trim()
      .replace(/[\r\n\t]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    
    if (!sanitized || sanitized === '') {
      return `Column_${index + 1}`;
    }
    
    sanitized = sanitized
      .replace(/[^\w\s가-힣ㄱ-ㅎㅏ-ㅣ一-龥ぁ-ゔァ-ヴー々〆〤]/g, '_')
      .replace(/^[0-9]/, '_$&');
    
    if (sanitized.length > 64) {
      sanitized = sanitized.substring(0, 64);
    }
    
    return sanitized;
  };

  // CSV 파싱 (원본 헤더 보존, 기본 sanitize만 적용)
  const parseCSV = (text: string): { columns: string[], rows: any[][], originalColumns: string[] } => {
    const result = Papa.parse(text, {
      header: false,
      skipEmptyLines: false, // 빈 행도 일단 포함 (나중에 클리닝)
      dynamicTyping: false,
    });
    
    if (result.errors.length > 0) {
      console.error('CSV parsing errors:', result.errors);
    }
    
    const data = result.data as string[][];
    
    if (data.length === 0) {
      return { columns: [], rows: [], originalColumns: [] };
    }
    
    const rawColumns = data[0];
    // 기본 sanitize만 적용 (cleanColumnNames 옵션은 클리닝 적용 시 처리)
    const columns = rawColumns.map((col, idx) => sanitizeColumnName(col, idx));
    
    const columnCounts = new Map<string, number>();
    const uniqueColumns = columns.map((col) => {
      const count = columnCounts.get(col) || 0;
      columnCounts.set(col, count + 1);
      
      if (count > 0) {
        return `${col}_${count}`;
      }
      return col;
    });
    
    const rows = data.slice(1);
    
    console.log('CSV 파싱 완료:', {
      originalColumns: rawColumns,
      sanitizedColumns: uniqueColumns,
      rowCount: rows.length
    });
    
    return { columns: uniqueColumns, rows, originalColumns: rawColumns };
  };

  // 데이터 클리닝 적용 핸들러
  const handleApplyCleaning = () => {
    if (!rawParsedData || !originalColumns) return;
    
    const cleaned = applyDataCleaning(
      rawParsedData.columns,
      rawParsedData.rows,
      cleaningOptions
    );
    
    // 클리닝된 컬럼명 적용 (옵션에 따라)
    // 빈 열이 제거되었을 수 있으므로 인덱스 매핑 필요
    const keptColumnIndices: number[] = [];
    const emptyColNames = new Set(detectEmptyColumns(rawParsedData.columns, rawParsedData.rows));
    rawParsedData.columns.forEach((col, idx) => {
      if (!cleaningOptions.removeEmptyColumns || !emptyColNames.has(col)) {
        keptColumnIndices.push(idx);
      }
    });
    
    const finalColumns = keptColumnIndices.map((origIdx, newIdx) => {
      const origColName = originalColumns[origIdx] || `Column_${origIdx + 1}`;
      return cleaningOptions.cleanColumnNames 
        ? cleanColumnName(origColName, newIdx)
        : sanitizeColumnName(origColName, newIdx);
    });
    
    // 중복 컬럼명 처리
    const columnCounts = new Map<string, number>();
    const uniqueColumns = finalColumns.map((col) => {
      const count = columnCounts.get(col) || 0;
      columnCounts.set(col, count + 1);
      return count > 0 ? `${col}_${count}` : col;
    });
    
    setParsedData({ columns: uniqueColumns, rows: cleaned.rows });
    setEditedData(cleaned.rows);
    setIsCleaningApplied(true);
    
    // 클리닝 결과 요약 토스트
    const removedRows = rawParsedData.rows.length - cleaned.rows.length;
    const removedCols = rawParsedData.columns.length - uniqueColumns.length;
    
    toast({
      title: "데이터 클리닝 완료",
      description: `${removedRows}개 행, ${removedCols}개 열 제거됨. 총 ${cleaned.rows.length}행 × ${uniqueColumns.length}열`,
    });
  };

  // 클리닝 취소 (원본으로 복원)
  const handleResetCleaning = () => {
    if (!rawParsedData) return;
    
    setParsedData(rawParsedData);
    setEditedData(rawParsedData.rows);
    setIsCleaningApplied(false);
    
    toast({
      title: "원본 데이터 복원",
      description: "클리닝 적용 전 상태로 되돌렸습니다.",
    });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setCsvFile(file);
    setApiUrl("");

    const fileSizeMB = file.size / (1024 * 1024);
    const isLargeFile = fileSizeMB >= LARGE_FILE_THRESHOLD_MB;

    if (isLargeFile) {
      // 대용량 파일: 처음 301행(헤더+300행)만 파싱하여 미리보기
      Papa.parse(file, {
        header: false,
        skipEmptyLines: true,
        preview: 301,
        complete: (result) => {
          const data = result.data as string[][];
          if (data.length === 0) {
            toast({ title: "CSV 오류", description: "파일을 읽을 수 없습니다.", variant: "destructive" });
            return;
          }
          const rawCols = data[0];
          const columnCounts = new Map<string, number>();
          const columns = rawCols.map((col, idx) => {
            const s = sanitizeColumnName(col, idx);
            const count = columnCounts.get(s) || 0;
            columnCounts.set(s, count + 1);
            return count > 0 ? `${s}_${count}` : s;
          });
          const previewRows = data.slice(1);
          setRawParsedData({ columns, rows: previewRows });
          setOriginalColumns(rawCols);
          const report = generateQualityReport(columns, previewRows);
          setQualityReport(report);
          setParsedData({ columns, rows: previewRows });
          setEditedData(previewRows);
          setIsCleaningApplied(false);
          toast({
            title: `대용량 파일 감지 (${fileSizeMB.toFixed(1)}MB)`,
            description: `처음 ${previewRows.length}행 미리보기 표시. 저장 시 서버에서 전체 데이터를 처리합니다.`,
          });
        },
        error: () => {
          toast({ title: "CSV 파싱 오류", description: "파일 형식을 확인해주세요.", variant: "destructive" });
        }
      });
    } else {
      // 소용량 파일: 기존 방식 (전체 클라이언트 파싱)
      const reader = new FileReader();
      reader.onload = (event) => {
        const text = event.target?.result as string;
        const parsed = parseCSV(text);
        setRawParsedData({ columns: parsed.columns, rows: parsed.rows });
        setOriginalColumns(parsed.originalColumns);
        const report = generateQualityReport(parsed.columns, parsed.rows);
        setQualityReport(report);
        setParsedData({ columns: parsed.columns, rows: parsed.rows });
        setEditedData(parsed.rows);
        setIsCleaningApplied(false);
        const issues = [];
        if (report.emptyColumns.length > 0) issues.push(`빈 열 ${report.emptyColumns.length}개`);
        if (report.emptyRows.length > 0) issues.push(`빈 행 ${report.emptyRows.length}개`);
        if (report.duplicateRows > 0) issues.push(`중복 행 ${report.duplicateRows}개`);
        if (issues.length > 0) {
          toast({
            title: "데이터 품질 이슈 감지",
            description: `${issues.join(', ')} 발견. 클리닝 옵션을 확인하세요.`,
            variant: "default",
          });
        }
      };
      reader.readAsText(file);
    }
  };

  const getStorageType = (dataType: DataType): string => {
    switch (dataType) {
      case "structured":
        return "duckdb";
      case "unstructured":
        return "pgvector";
      case "hybrid":
        return "polyglot";
      default:
        return "duckdb";
    }
  };

  // Parquet 파일 업로드 핸들러 (서버에서 파싱)
  const handleParquetUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.name.toLowerCase().endsWith('.parquet')) {
      toast({
        title: "지원하지 않는 파일 형식",
        description: "Parquet 파일(.parquet)만 업로드 가능합니다.",
        variant: "destructive",
      });
      return;
    }

    // 5GB 제한 확인
    const maxSize = 5 * 1024 * 1024 * 1024; // 5GB
    if (file.size > maxSize) {
      toast({
        title: "파일 크기 초과",
        description: "최대 5GB까지 업로드 가능합니다.",
        variant: "destructive",
      });
      return;
    }

    setIsLoadingParquet(true);

    try {
      const formData = new FormData();
      formData.append('file', file);

      const response = await fetch('/api/parse-parquet', {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Parquet 파싱 실패');
      }

      const result = await response.json();

      // 품질 리포트 생성
      const report = generateQualityReport(result.columns, result.rows);
      setQualityReport(report);
      setRawParsedData({ columns: result.columns, rows: result.rows });
      setOriginalColumns(result.columns);
      setParsedData({ columns: result.columns, rows: result.rows, totalRows: result.totalRows });
      setEditedData(result.rows);
      setIsCleaningApplied(false);
      setCsvFile(file); // 파일 참조 저장
      setApiUrl("");

      const sizeInMB = (file.size / 1024 / 1024).toFixed(2);
      const previewRows = result.rows?.length ?? 0;
      toast({
        title: "Parquet 파일 로드 완료",
        description: result.truncated
          ? `전체 ${result.totalRows.toLocaleString()}행 × ${result.columns.length}열 (${sizeInMB} MB) — 미리보기 ${previewRows}행 표시 중. 저장 시 전체 데이터가 처리됩니다.`
          : `${result.totalRows.toLocaleString()}행 × ${result.columns.length}열 (${sizeInMB} MB)`,
      });

      // 품질 이슈 알림
      const issues = [];
      if (report.emptyColumns.length > 0) issues.push(`빈 열 ${report.emptyColumns.length}개`);
      if (report.emptyRows.length > 0) issues.push(`빈 행 ${report.emptyRows.length}개`);
      if (report.duplicateRows > 0) issues.push(`중복 행 ${report.duplicateRows}개`);
      
      if (issues.length > 0) {
        toast({
          title: "데이터 품질 이슈 감지",
          description: `${issues.join(', ')} 발견. 클리닝 옵션을 확인하세요.`,
          variant: "default",
        });
      }

    } catch (error: any) {
      toast({
        title: "Parquet 파일 처리 실패",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setIsLoadingParquet(false);
      // input 초기화
      if (parquetInputRef.current) {
        parquetInputRef.current.value = '';
      }
    }
  };

  // 클립보드 데이터 파싱 (탭/줄바꿈 구분)
  const handleParseClipboard = () => {
    if (!clipboardText.trim()) {
      toast({
        title: "데이터를 입력해주세요",
        variant: "destructive",
      });
      return;
    }

    try {
      const lines = clipboardText.trim().split("\n");
      if (lines.length < 2) {
        throw new Error("최소 2줄 이상의 데이터가 필요합니다 (헤더 + 데이터)");
      }

      // 첫 줄은 헤더
      const columns = lines[0].split("\t").map(c => c.trim());
      const rows = lines.slice(1).map(line => 
        line.split("\t").map(cell => cell.trim())
      );

      // 품질 리포트 생성
      const report = generateQualityReport(columns, rows);
      setQualityReport(report);
      setRawParsedData({ columns, rows });
      setParsedData({ columns, rows });
      setEditedData(rows);
      setOriginalColumns(columns);
      setIsCleaningApplied(false);
      setClipboardText("");
      setCsvFile(null);
      setApiUrl("");

      toast({
        title: "클립보드 데이터 로드 완료",
        description: `${rows.length}개 행, ${columns.length}개 컬럼`,
      });
    } catch (error: any) {
      toast({
        title: "데이터 파싱 실패",
        description: error.message,
        variant: "destructive",
      });
    }
  };

  // 데이터 블렌딩 (LEFT JOIN)
  const handleBlendData = () => {
    if (!blendSourceId || !blendTargetId || !blendJoinColumn) {
      toast({
        title: "모든 필드를 선택해주세요",
        variant: "destructive",
      });
      return;
    }

    const sourceDataset = datasets.find(d => d.id === blendSourceId);
    const targetDataset = datasets.find(d => d.id === blendTargetId);

    if (!sourceDataset || !targetDataset) return;

    const sourceColumns = (sourceDataset.columns as any) as string[];
    const targetColumns = (targetDataset.columns as any) as string[];
    const sourceData = (sourceDataset.data as any) as any[][];
    const targetData = (targetDataset.data as any) as any[][];

    const sourceJoinIdx = sourceColumns.indexOf(blendJoinColumn);
    const targetJoinIdx = targetColumns.indexOf(blendJoinColumn);

    if (sourceJoinIdx === -1 || targetJoinIdx === -1) {
      toast({
        title: "조인 컬럼을 찾을 수 없습니다",
        variant: "destructive",
      });
      return;
    }

    // LEFT JOIN 수행
    const targetLookup = new Map();
    targetData.forEach(row => {
      targetLookup.set(row[targetJoinIdx], row);
    });

    // 새 컬럼 인덱스 (타겟에서 조인 컬럼 제외)
    const newColIndices = targetColumns.map((_, i) => i).filter(i => i !== targetJoinIdx);
    const newCols = newColIndices.map(i => targetColumns[i]);
    const blendedColumns = [...sourceColumns, ...newCols];
    
    const blendedRows = sourceData.map(srcRow => {
      const key = srcRow[sourceJoinIdx];
      const targetRow = targetLookup.get(key);
      // null 값을 유지하면서 컬럼 정렬 보장
      const extraCols = targetRow 
        ? newColIndices.map(i => targetRow[i] ?? "")
        : new Array(newCols.length).fill("");
      return [...srcRow, ...extraCols];
    });

    // 결과를 새 데이터셋으로 설정
    setParsedData({ columns: blendedColumns, rows: blendedRows });
    setEditedData(blendedRows);
    setDatasetName(`${sourceDataset.name}_${targetDataset.name}_blend`);
    setShowBlendDialog(false);
    setShowUploadForm(true);

    toast({
      title: "데이터 블렌딩 완료",
      description: `${blendedRows.length}개 행, ${blendedColumns.length}개 컬럼으로 병합됨`,
    });
  };

  // JSON API 데이터 가져오기
  const handleFetchApiData = async () => {
    if (!apiUrl) {
      toast({
        title: "URL을 입력해주세요",
        variant: "destructive",
      });
      return;
    }

    setIsLoadingApi(true);
    try {
      const response = await fetch(apiUrl);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const jsonData = await response.json();
      
      // 데이터 경로로 접근 (예: "data.results" → data.results)
      let targetData = jsonData;
      if (apiDataPath) {
        const paths = apiDataPath.split(".");
        for (const p of paths) {
          if (targetData && typeof targetData === "object" && p in targetData) {
            targetData = targetData[p];
          }
        }
      }

      // 배열이 아닌 경우 배열로 변환
      if (!Array.isArray(targetData)) {
        targetData = [targetData];
      }

      if (targetData.length === 0) {
        throw new Error("데이터가 비어 있습니다");
      }

      // 첫 번째 객체에서 컬럼 추출
      const firstRow = targetData[0];
      const columns = Object.keys(firstRow);
      
      // 행 데이터를 배열 형태로 변환
      const rows = targetData.map((item: any) => 
        columns.map(col => item[col] ?? "")
      );

      // 품질 리포트 생성
      const report = generateQualityReport(columns, rows);
      setQualityReport(report);
      setRawParsedData({ columns, rows });
      setParsedData({ columns, rows });
      setEditedData(rows);
      setOriginalColumns(columns);
      setIsCleaningApplied(false);
      setShowApiImport(false);
      setCsvFile(null);

      toast({
        title: "API 데이터 로드 완료",
        description: `${rows.length}개 행, ${columns.length}개 컬럼`,
      });
    } catch (error: any) {
      toast({
        title: "API 데이터 로드 실패",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setIsLoadingApi(false);
    }
  };

  const handleSaveDataset = async () => {
    if (!datasetName || !parsedData) {
      toast({
        title: "입력 오류",
        description: "데이터셋 이름과 데이터를 모두 입력해주세요.",
        variant: "destructive",
      });
      return;
    }

    // 대용량 CSV 파일: 서버사이드 업로드 (5MB 초과)
    const fileSizeMB = csvFile ? csvFile.size / (1024 * 1024) : 0;
    if (csvFile && fileSizeMB >= LARGE_FILE_THRESHOLD_MB) {
      setIsUploadingCsv(true);
      setCsvUploadProgress(`${csvFile.name} (${fileSizeMB.toFixed(1)}MB) 업로드 중...`);
      try {
        const formData = new FormData();
        formData.append('file', csvFile);
        formData.append('name', datasetName);
        formData.append('dataType', dataType);
        formData.append('maskPII', String(maskPII));
        
        const response = await fetch('/api/analysis-datasets/upload-csv', {
          method: 'POST',
          body: formData,
        });
        
        if (!response.ok) {
          const errData = await response.json().catch(() => ({}));
          throw new Error(errData.error || `서버 오류 (${response.status})`);
        }
        
        const dataset = await response.json();
        queryClient.invalidateQueries({ queryKey: ['/api/analysis-datasets'] });
        toast({
          title: "데이터셋 저장 완료",
          description: `${(dataset.rowCount || 0).toLocaleString()}행 처리 완료`,
        });
        resetForm();
      } catch (err: any) {
        toast({
          title: "업로드 실패",
          description: err.message || "서버 업로드 중 오류가 발생했습니다.",
          variant: "destructive",
        });
      } finally {
        setIsUploadingCsv(false);
        setCsvUploadProgress(null);
      }
      return;
    }

    // 소용량 파일 또는 비CSV 소스: 기존 JSON 전송 방식
    const dataToSave = editedData || parsedData.rows;
    
    // 소스 유형에 따른 filename 결정
    let filename: string;
    if (csvFile?.name) {
      filename = csvFile.name;
    } else if (apiUrl) {
      filename = `api://${apiUrl}`;
    } else {
      filename = `clipboard://${datasetName}`;
    }

    createDatasetMutation.mutate({
      name: datasetName,
      filename,
      dataType,
      storageType: getStorageType(dataType),
      columns: parsedData.columns,
      data: dataToSave,
      rowCount: parsedData.totalRows || dataToSave.length,
      maskPII,
    });
  };

  const handleUpdateDataset = () => {
    if (!editingDataset || !editedData) return;

    const columns = (editingDataset.columns as any) as string[];
    
    updateDatasetMutation.mutate({
      id: editingDataset.id,
      data: {
        data: editedData,
        rowCount: editedData.length,
      },
    });
  };

  const handleCellEdit = (rowIndex: number, colIndex: number, value: string) => {
    if (!editedData) return;
    const newData = [...editedData];
    newData[rowIndex] = [...newData[rowIndex]];
    newData[rowIndex][colIndex] = value;
    setEditedData(newData);
  };

  const resetForm = () => {
    setShowUploadForm(false);
    setDatasetName("");
    setDataType("structured");
    setCsvFile(null);
    setParsedData(null);
    setEditedData(null);
    setRawParsedData(null);
    setOriginalColumns(null);
    setQualityReport(null);
    setIsCleaningApplied(false);
    setCleaningOptions(defaultCleaningOptions);
    setApiUrl("");
    setApiDataPath("");
    setClipboardText("");
    setIsUploadingCsv(false);
    setCsvUploadProgress(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  // 템플릿 데이터 초기화 헬퍼 (품질 리포트 및 클리닝 상태 설정)
  const initializeTemplateData = (columns: string[], rows: any[][]) => {
    setRawParsedData({ columns, rows });
    setOriginalColumns(columns); // 템플릿은 이미 정리된 컬럼명 사용
    
    const report = generateQualityReport(columns, rows);
    setQualityReport(report);
    
    setParsedData({ columns, rows });
    setEditedData(rows);
    setIsCleaningApplied(false);
    setCsvFile(null);
    setApiUrl("");
  };

  const createHealthCheckupTemplate = () => {
    const columns = [
      'age_group',
      'department',
      'gender',
      '간장질환_수치', '고혈압_수치', '당뇨_수치', '비만_수치',
      '이상지질혈증_수치', '신장질환_수치', '기타흉부질환_수치',
      '난청_수치', '빈혈_수치', '기타_일반_수치',
      '심혈관계_특수_수치', '신경계_특수_수치', '위장관계_특수_수치',
      '내분비계_특수_수치', '호흡기계_특수_수치',
    ];

    const sampleRows = [
      ['20-29', '영업부', '남', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0'],
      ['30-39', '기획부', '여', '1', '0', '0', '1', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0'],
      ['40-49', '개발부', '남', '0', '1', '1', '0', '1', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0'],
      ['50-59', '총무부', '여', '1', '1', '0', '1', '0', '0', '0', '0', '0', '0', '1', '0', '0', '0', '0'],
      ['30-39', '영업부', '남', '0', '0', '1', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '1'],
      ['40-49', '기획부', '여', '0', '1', '0', '0', '1', '0', '0', '0', '0', '0', '0', '1', '0', '0', '0'],
      ['20-29', '개발부', '남', '0', '0', '0', '1', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0'],
      ['50-59', '총무부', '남', '1', '1', '1', '0', '1', '0', '0', '0', '0', '0', '0', '0', '1', '0', '0'],
      ['30-39', '영업부', '여', '0', '0', '0', '0', '0', '0', '0', '0', '0', '1', '0', '0', '0', '0', '0'],
      ['40-49', '기획부', '남', '1', '0', '1', '1', '0', '0', '0', '0', '0', '0', '0', '0', '0', '1', '0'],
    ];

    setDatasetName("건강검진 샘플 데이터");
    setDataType("structured");
    initializeTemplateData(columns, sampleRows);
    
    toast({
      title: "건강검진 템플릿 생성",
      description: "샘플 데이터가 로드되었습니다. 필요에 따라 수정하세요.",
    });
  };

  const createCustomerPurchaseTemplate = () => {
    const columns = [
      '고객ID',
      '연령대',
      '성별',
      '출발역',
      '도착역',
      '노선',
      '거리',
      '영수총액',
      '좌석등급',
      '구매일자',
      '출발일자',
      '리드타임',
      '요일',
    ];

    const sampleRows = [
      ['C001', '30대', '남', '서울', '부산', '경부선', '417', '59800', '일반실', '2024-01-15', '2024-01-20', '5', '토'],
      ['C002', '40대', '여', '서울', '광주', '호남선', '268', '42500', '우등실', '2024-01-16', '2024-01-16', '0', '화'],
      ['C003', '50대', '남', '서울', '대전', '경부선', '166', '25700', '일반실', '2024-01-10', '2024-01-17', '7', '수'],
      ['C004', '20대', '여', '서울', '강릉', '경강선', '237', '35000', '일반실', '2024-01-18', '2024-01-18', '0', '목'],
      ['C005', '60대', '남', '서울', '부산', '경부선', '417', '75000', '특실', '2024-01-05', '2024-01-19', '14', '금'],
      ['C006', '30대', '여', '용산', '목포', '호남선', '319', '48500', '일반실', '2024-01-19', '2024-01-19', '0', '금'],
      ['C007', '40대', '남', '서울', '동대구', '경부선', '294', '38000', '일반실', '2024-01-12', '2024-01-21', '9', '일'],
      ['C008', '50대', '여', '서울', '부산', '경부선', '417', '68000', '우등실', '2024-01-20', '2024-01-21', '1', '일'],
      ['C009', '20대', '남', '서울', '광주', '호남선', '268', '42500', '일반실', '2024-01-21', '2024-01-22', '1', '월'],
      ['C010', '30대', '여', '서울', '강릉', '경강선', '237', '35000', '일반실', '2024-01-18', '2024-01-25', '7', '목'],
    ];

    setDatasetName("고객구매패턴 샘플 데이터");
    setDataType("structured");
    initializeTemplateData(columns, sampleRows);
    
    toast({
      title: "고객구매패턴 템플릿 생성",
      description: "샘플 데이터가 로드되었습니다. 연령대별, 노선별 구매 패턴 분석이 가능합니다.",
    });
  };

  const handleEditDataset = (dataset: AnalysisDataset) => {
    setEditingDataset(dataset);
    setEditedData((dataset.data as any) as any[][]);
  };

  const handleCancelEdit = () => {
    setEditingDataset(null);
    setEditedData(null);
  };

  if (isLoading) {
    return <div className="p-6">로딩 중...</div>;
  }

  if (editingDataset) {
    const columns = Array.isArray(editingDataset.columns) ? editingDataset.columns : [];
    let convertedData: any[][] = [];
    
    // 데이터 형식 처리
    if (Array.isArray(editingDataset.data) && editingDataset.data.length > 0) {
      if (typeof editingDataset.data[0] === 'object' && !Array.isArray(editingDataset.data[0])) {
        // 객체의 배열 → 배열의 배열로 변환
        convertedData = editingDataset.data.map((obj: any) => 
          columns.map(col => obj[col] ?? '')
        );
      } else {
        // 이미 배열의 배열
        convertedData = editingDataset.data;
      }
    }
    
    const dataRows = editedData || convertedData;

    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-semibold">{editingDataset.name} 편집</h2>
            <p className="text-sm text-muted-foreground">
              파일: {editingDataset.filename} | 행: {dataRows.length}개
            </p>
          </div>
          <div className="flex gap-2">
            <Button
              onClick={handleUpdateDataset}
              disabled={updateDatasetMutation.isPending}
              data-testid="button-save-dataset"
            >
              <Save className="mr-2 h-4 w-4" />
              저장
            </Button>
            <Button
              variant="outline"
              onClick={handleCancelEdit}
              data-testid="button-cancel-edit"
            >
              <X className="mr-2 h-4 w-4" />
              취소
            </Button>
          </div>
        </div>

        <Card>
          <CardContent className="p-4">
            <div className="relative border rounded-md">
              <div 
                className="overflow-auto"
                style={{ maxHeight: 'calc(100vh - 300px)', minHeight: '400px' }}
              >
                <Table className="w-full">
                  <TableHeader className="sticky top-0 bg-card z-20">
                    <TableRow>
                      <TableHead className="w-12 whitespace-nowrap sticky left-0 bg-card z-30 border-r">#</TableHead>
                      {columns.map((col, idx) => (
                        <TableHead key={idx} className="whitespace-nowrap min-w-[120px]">
                          <span className="truncate max-w-[150px]" title={col}>{col}</span>
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {dataRows.map((row, rowIdx) => (
                      <TableRow key={rowIdx}>
                        <TableCell className="font-medium sticky left-0 bg-card z-10 border-r">{rowIdx + 1}</TableCell>
                        {columns.map((col, colIdx) => (
                          <TableCell key={colIdx}>
                            <Input
                              value={getCellValue(row, colIdx, columns)}
                              onChange={(e) => handleCellEdit(rowIdx, colIdx, e.target.value)}
                              className="min-w-[100px]"
                              data-testid={`input-cell-${rowIdx}-${colIdx}`}
                            />
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (showUploadForm) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-2xl font-semibold">분석 데이터 추가</h2>
          <Button variant="outline" onClick={resetForm} data-testid="button-cancel-upload">
            <X className="mr-2 h-4 w-4" />
            취소
          </Button>
        </div>

        <Card>
          <CardContent className="p-6 space-y-4">
            <div>
              <label className="text-sm font-medium mb-2 block">데이터셋 이름</label>
              <Input
                value={datasetName}
                onChange={(e) => setDatasetName(e.target.value)}
                placeholder="예: 고객 구매 데이터"
                data-testid="input-dataset-name"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-sm font-medium">데이터 소스</label>
                <div className="flex gap-2">
                  <Button 
                    variant="outline" 
                    size="sm"
                    onClick={createHealthCheckupTemplate}
                    data-testid="button-template-health"
                  >
                    <Shield className="mr-2 h-3 w-3" />
                    건강검진 템플릿
                  </Button>
                  <Button 
                    variant="outline" 
                    size="sm"
                    onClick={createCustomerPurchaseTemplate}
                    data-testid="button-template-customer"
                  >
                    <TrendingUp className="mr-2 h-3 w-3" />
                    고객구매패턴 템플릿
                  </Button>
                </div>
              </div>
              
              <Tabs defaultValue="file" className="w-full">
                <TabsList className="grid w-full grid-cols-4">
                  <TabsTrigger value="file">CSV</TabsTrigger>
                  <TabsTrigger value="parquet">Parquet</TabsTrigger>
                  <TabsTrigger value="api">JSON API</TabsTrigger>
                  <TabsTrigger value="clipboard">클립보드</TabsTrigger>
                </TabsList>
                <TabsContent value="file" className="mt-2">
                  <Input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv"
                    onChange={handleFileChange}
                    data-testid="input-csv-file"
                  />
                </TabsContent>
                <TabsContent value="parquet" className="mt-2 space-y-2">
                  <Input
                    ref={parquetInputRef}
                    type="file"
                    accept=".parquet"
                    onChange={handleParquetUpload}
                    disabled={isLoadingParquet}
                    data-testid="input-parquet-file"
                  />
                  <p className="text-xs text-muted-foreground">
                    Apache Parquet 형식 (최대 5GB, 미리보기 50,000행)
                  </p>
                  {isLoadingParquet && (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Parquet 파일 파싱 중...
                    </div>
                  )}
                </TabsContent>
                <TabsContent value="api" className="mt-2 space-y-3">
                  <div>
                    <Label className="text-sm">API URL</Label>
                    <Input
                      value={apiUrl}
                      onChange={(e) => setApiUrl(e.target.value)}
                      placeholder="https://api.example.com/data"
                      data-testid="input-api-url"
                    />
                  </div>
                  <div>
                    <Label className="text-sm">데이터 경로 (선택)</Label>
                    <Input
                      value={apiDataPath}
                      onChange={(e) => setApiDataPath(e.target.value)}
                      placeholder="data.results (중첩된 JSON 경로)"
                      data-testid="input-api-path"
                    />
                    <p className="text-xs text-muted-foreground mt-1">
                      JSON 응답에서 데이터 배열 위치 (예: data.items)
                    </p>
                  </div>
                  <Button 
                    onClick={handleFetchApiData}
                    disabled={isLoadingApi}
                    className="w-full"
                    data-testid="button-fetch-api"
                  >
                    {isLoadingApi ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        로딩 중...
                      </>
                    ) : (
                      <>
                        <Download className="mr-2 h-4 w-4" />
                        API 데이터 가져오기
                      </>
                    )}
                  </Button>
                </TabsContent>
                <TabsContent value="clipboard" className="mt-2 space-y-3">
                  <div>
                    <Label className="text-sm">엑셀/스프레드시트에서 복사한 데이터</Label>
                    <textarea
                      className="w-full h-32 p-2 border rounded-md text-sm font-mono resize-none"
                      value={clipboardText}
                      onChange={(e) => setClipboardText(e.target.value)}
                      placeholder={"열1\t열2\t열3\n값1\t값2\t값3\n값4\t값5\t값6"}
                      data-testid="textarea-clipboard"
                    />
                    <p className="text-xs text-muted-foreground mt-1">
                      탭으로 구분된 데이터 (첫 줄은 헤더)
                    </p>
                  </div>
                  <Button 
                    onClick={handleParseClipboard}
                    className="w-full"
                    data-testid="button-parse-clipboard"
                  >
                    <Upload className="mr-2 h-4 w-4" />
                    클립보드 데이터 가져오기
                  </Button>
                </TabsContent>
              </Tabs>
            </div>

            <div className="flex items-center justify-between p-4 border rounded-md">
              <div className="flex items-center space-x-3">
                <Shield className="h-5 w-5 text-primary" />
                <div>
                  <Label className="text-sm font-medium">개인정보 가명처리</Label>
                  <p className="text-xs text-muted-foreground">
                    이름, 전화번호, 주민번호, 이메일 등을 자동으로 마스킹합니다
                  </p>
                </div>
              </div>
              <Switch
                checked={maskPII}
                onCheckedChange={setMaskPII}
                data-testid="switch-mask-pii"
              />
            </div>

            <div>
              <Label className="text-sm font-medium mb-2 block">데이터 타입</Label>
              <Select value={dataType} onValueChange={(value: DataType) => setDataType(value)}>
                <SelectTrigger data-testid="select-data-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="structured">
                    <div className="flex items-center gap-2">
                      <Database className="h-4 w-4" />
                      <span>정형 데이터 (DuckDB - 970배 빠른 분석)</span>
                    </div>
                  </SelectItem>
                  <SelectItem value="unstructured">
                    <div className="flex items-center gap-2">
                      <FileText className="h-4 w-4" />
                      <span>비정형 데이터 (벡터 DB - 임베딩 검색)</span>
                    </div>
                  </SelectItem>
                  <SelectItem value="hybrid">
                    <div className="flex items-center gap-2">
                      <GitMerge className="h-4 w-4" />
                      <span>복합 데이터 (Polyglot - 최적 조합)</span>
                    </div>
                  </SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground mt-2">
                {dataType === "structured" && "숫자, 날짜 등 정형화된 데이터 분석에 최적 (DuckDB - MySQL 대비 970배 성능)"}
                {dataType === "unstructured" && "텍스트, 이미지 등 비정형 데이터에 최적 (벡터 임베딩 기반 유사도 검색)"}
                {dataType === "hybrid" && "정형+비정형 혼합 데이터에 최적 (2025년 Polyglot Persistence 논문 기반)"}
              </p>
            </div>

            {/* 데이터 품질 리포트 및 클리닝 옵션 */}
            {qualityReport && rawParsedData && (
              <Accordion type="single" collapsible defaultValue="quality">
                <AccordionItem value="quality" className="border rounded-md">
                  <AccordionTrigger className="px-4 hover:no-underline">
                    <div className="flex items-center gap-2">
                      <BarChart3 className="h-4 w-4 text-primary" />
                      <span className="font-medium">데이터 품질 리포트</span>
                      {(qualityReport.emptyColumns.length > 0 || qualityReport.emptyRows.length > 0 || qualityReport.duplicateRows > 0) && (
                        <Badge variant="secondary" className="ml-2">
                          <AlertTriangle className="h-3 w-3 mr-1" />
                          이슈 감지
                        </Badge>
                      )}
                    </div>
                  </AccordionTrigger>
                  <AccordionContent className="px-4 pb-4">
                    <div className="space-y-4">
                      {/* 기본 통계 */}
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        <div className="p-3 border rounded-md text-center">
                          <p className="text-2xl font-bold text-primary">{qualityReport.totalRows}</p>
                          <p className="text-xs text-muted-foreground">총 행</p>
                        </div>
                        <div className="p-3 border rounded-md text-center">
                          <p className="text-2xl font-bold text-primary">{qualityReport.totalColumns}</p>
                          <p className="text-xs text-muted-foreground">총 열</p>
                        </div>
                        <div className="p-3 border rounded-md text-center">
                          <p className={`text-2xl font-bold ${qualityReport.emptyRows.length > 0 ? 'text-amber-500' : 'text-green-500'}`}>
                            {qualityReport.emptyRows.length}
                          </p>
                          <p className="text-xs text-muted-foreground">빈 행</p>
                        </div>
                        <div className="p-3 border rounded-md text-center">
                          <p className={`text-2xl font-bold ${qualityReport.duplicateRows > 0 ? 'text-amber-500' : 'text-green-500'}`}>
                            {qualityReport.duplicateRows}
                          </p>
                          <p className="text-xs text-muted-foreground">중복 행</p>
                        </div>
                      </div>

                      {/* 빈 열 목록 */}
                      {qualityReport.emptyColumns.length > 0 && (
                        <div className="p-3 border border-amber-200 bg-amber-50 dark:bg-amber-950 dark:border-amber-800 rounded-md">
                          <p className="text-sm font-medium text-amber-700 dark:text-amber-300 mb-1">
                            빈 열 감지: {qualityReport.emptyColumns.length}개
                          </p>
                          <p className="text-xs text-amber-600 dark:text-amber-400">
                            {qualityReport.emptyColumns.join(', ')}
                          </p>
                        </div>
                      )}

                      {/* 특수 포맷 감지 */}
                      {(qualityReport.specialFormatsDetected.percentColumns.length > 0 || 
                        qualityReport.specialFormatsDetected.currencyColumns.length > 0) && (
                        <div className="p-3 border border-blue-200 bg-blue-50 dark:bg-blue-950 dark:border-blue-800 rounded-md">
                          <p className="text-sm font-medium text-blue-700 dark:text-blue-300 mb-1">
                            특수 포맷 감지
                          </p>
                          {qualityReport.specialFormatsDetected.percentColumns.length > 0 && (
                            <p className="text-xs text-blue-600 dark:text-blue-400">
                              백분율: {qualityReport.specialFormatsDetected.percentColumns.join(', ')}
                            </p>
                          )}
                          {qualityReport.specialFormatsDetected.currencyColumns.length > 0 && (
                            <p className="text-xs text-blue-600 dark:text-blue-400">
                              통화: {qualityReport.specialFormatsDetected.currencyColumns.join(', ')}
                            </p>
                          )}
                        </div>
                      )}

                      {/* 결측값 요약 */}
                      {Object.entries(qualityReport.missingValuesByColumn)
                        .filter(([_, info]) => info.count > 0)
                        .length > 0 && (
                        <div className="p-3 border rounded-md">
                          <p className="text-sm font-medium mb-2">결측값 요약</p>
                          <div className="grid grid-cols-2 md:grid-cols-3 gap-2 text-xs">
                            {Object.entries(qualityReport.missingValuesByColumn)
                              .filter(([_, info]) => info.count > 0)
                              .slice(0, 6)
                              .map(([col, info]) => (
                                <div key={col} className="flex justify-between p-1 bg-muted rounded">
                                  <span className="truncate max-w-[100px]" title={col}>{col}</span>
                                  <span className="text-muted-foreground">{info.percentage}%</span>
                                </div>
                              ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </AccordionContent>
                </AccordionItem>

                <AccordionItem value="cleaning" className="border rounded-md mt-2">
                  <AccordionTrigger className="px-4 hover:no-underline">
                    <div className="flex items-center gap-2">
                      <Sparkles className="h-4 w-4 text-primary" />
                      <span className="font-medium">데이터 클리닝 옵션</span>
                      {isCleaningApplied && (
                        <Badge variant="default" className="ml-2">적용됨</Badge>
                      )}
                    </div>
                  </AccordionTrigger>
                  <AccordionContent className="px-4 pb-4">
                    <div className="space-y-3">
                      {/* 클리닝 옵션 토글 */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="flex items-center justify-between p-2 border rounded-md">
                          <div>
                            <Label className="text-sm">컬럼명 정규화</Label>
                            <p className="text-xs text-muted-foreground">snake_case 변환, 특수문자 제거</p>
                          </div>
                          <Switch
                            checked={cleaningOptions.cleanColumnNames}
                            onCheckedChange={(v) => setCleaningOptions({...cleaningOptions, cleanColumnNames: v})}
                            data-testid="switch-clean-names"
                          />
                        </div>

                        <div className="flex items-center justify-between p-2 border rounded-md">
                          <div>
                            <Label className="text-sm">빈 열 제거</Label>
                            <p className="text-xs text-muted-foreground">모든 값이 비어있는 열 삭제</p>
                          </div>
                          <Switch
                            checked={cleaningOptions.removeEmptyColumns}
                            onCheckedChange={(v) => setCleaningOptions({...cleaningOptions, removeEmptyColumns: v})}
                            data-testid="switch-remove-empty-cols"
                          />
                        </div>

                        <div className="flex items-center justify-between p-2 border rounded-md">
                          <div>
                            <Label className="text-sm">빈 행 제거</Label>
                            <p className="text-xs text-muted-foreground">모든 값이 비어있는 행 삭제</p>
                          </div>
                          <Switch
                            checked={cleaningOptions.removeEmptyRows}
                            onCheckedChange={(v) => setCleaningOptions({...cleaningOptions, removeEmptyRows: v})}
                            data-testid="switch-remove-empty-rows"
                          />
                        </div>

                        <div className="flex items-center justify-between p-2 border rounded-md">
                          <div>
                            <Label className="text-sm">공백 제거</Label>
                            <p className="text-xs text-muted-foreground">셀 값 앞뒤 공백 제거</p>
                          </div>
                          <Switch
                            checked={cleaningOptions.trimWhitespace}
                            onCheckedChange={(v) => setCleaningOptions({...cleaningOptions, trimWhitespace: v})}
                            data-testid="switch-trim-whitespace"
                          />
                        </div>

                        <div className="flex items-center justify-between p-2 border rounded-md">
                          <div>
                            <Label className="text-sm">백분율 변환</Label>
                            <p className="text-xs text-muted-foreground">"5%" → 0.05 숫자로 변환</p>
                          </div>
                          <Switch
                            checked={cleaningOptions.convertPercentages}
                            onCheckedChange={(v) => setCleaningOptions({...cleaningOptions, convertPercentages: v})}
                            data-testid="switch-convert-percent"
                          />
                        </div>

                        <div className="flex items-center justify-between p-2 border rounded-md">
                          <div>
                            <Label className="text-sm">통화 변환</Label>
                            <p className="text-xs text-muted-foreground">"₩1,000" → 1000 숫자로 변환</p>
                          </div>
                          <Switch
                            checked={cleaningOptions.convertCurrency}
                            onCheckedChange={(v) => setCleaningOptions({...cleaningOptions, convertCurrency: v})}
                            data-testid="switch-convert-currency"
                          />
                        </div>

                        <div className="flex items-center justify-between p-2 border rounded-md">
                          <div>
                            <Label className="text-sm">빈 셀 → 0</Label>
                            <p className="text-xs text-muted-foreground">빈 셀을 숫자 0으로 채우기</p>
                          </div>
                          <Switch
                            checked={cleaningOptions.fillEmptyWithZero}
                            onCheckedChange={(v) => setCleaningOptions({
                              ...cleaningOptions, 
                              fillEmptyWithZero: v,
                              fillEmptyWithNA: v ? false : cleaningOptions.fillEmptyWithNA
                            })}
                            data-testid="switch-fill-zero"
                          />
                        </div>

                        <div className="flex items-center justify-between p-2 border rounded-md">
                          <div>
                            <Label className="text-sm">빈 셀 → N/A</Label>
                            <p className="text-xs text-muted-foreground">빈 셀을 "N/A"로 채우기</p>
                          </div>
                          <Switch
                            checked={cleaningOptions.fillEmptyWithNA}
                            onCheckedChange={(v) => setCleaningOptions({
                              ...cleaningOptions, 
                              fillEmptyWithNA: v,
                              fillEmptyWithZero: v ? false : cleaningOptions.fillEmptyWithZero
                            })}
                            data-testid="switch-fill-na"
                          />
                        </div>
                      </div>

                      {/* 클리닝 적용/취소 버튼 */}
                      <div className="flex gap-2 pt-2">
                        <Button
                          variant="default"
                          size="sm"
                          onClick={handleApplyCleaning}
                          disabled={isCleaningApplied}
                          data-testid="button-apply-cleaning"
                        >
                          <Sparkles className="mr-2 h-4 w-4" />
                          클리닝 적용
                        </Button>
                        {isCleaningApplied && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={handleResetCleaning}
                            data-testid="button-reset-cleaning"
                          >
                            <X className="mr-2 h-4 w-4" />
                            원본 복원
                          </Button>
                        )}
                      </div>
                    </div>
                  </AccordionContent>
                </AccordionItem>
              </Accordion>
            )}

            {parsedData && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">데이터 미리보기</p>
                  <p className="text-sm text-muted-foreground">
                    {parsedData.columns.length}개 컬럼, {parsedData.rows.length}개 행
                    {isCleaningApplied && <Badge variant="outline" className="ml-2">클리닝 적용됨</Badge>}
                  </p>
                </div>
                
                <div className="relative border rounded-md">
                  <div 
                    className="overflow-auto"
                    style={{ maxHeight: '350px' }}
                  >
                    <Table className="w-full">
                      <TableHeader className="sticky top-0 bg-card z-20">
                        <TableRow>
                          <TableHead className="w-12 whitespace-nowrap sticky left-0 bg-card z-30 border-r">#</TableHead>
                          {parsedData.columns.map((col, idx) => (
                            <TableHead key={idx} className="whitespace-nowrap min-w-[120px]">
                              <span className="truncate max-w-[150px]" title={col}>{col}</span>
                            </TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {editedData?.slice(0, 10).map((row, rowIdx) => (
                          <TableRow key={rowIdx}>
                            <TableCell className="font-medium sticky left-0 bg-card z-10 border-r">{rowIdx + 1}</TableCell>
                            {parsedData.columns.map((col, colIdx) => (
                              <TableCell key={colIdx}>
                                <Input
                                  value={getCellValue(row, colIdx, parsedData.columns)}
                                  onChange={(e) => handleCellEdit(rowIdx, colIdx, e.target.value)}
                                  className="min-w-[100px]"
                                  data-testid={`input-preview-cell-${rowIdx}-${colIdx}`}
                                />
                              </TableCell>
                            ))}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>
                {parsedData.rows.length > 10 && (
                  <p className="text-sm text-muted-foreground text-center">
                    처음 10개 행만 표시됩니다. 저장 후 전체 데이터를 편집할 수 있습니다.
                  </p>
                )}
              </div>
            )}

            {csvUploadProgress && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground bg-muted rounded-md px-3 py-2">
                <Loader2 className="h-4 w-4 animate-spin flex-shrink-0" />
                <span>{csvUploadProgress}</span>
              </div>
            )}
            <Button
              onClick={handleSaveDataset}
              disabled={!datasetName || !parsedData || createDatasetMutation.isPending || isUploadingCsv}
              className="w-full"
              data-testid="button-submit-dataset"
            >
              {isUploadingCsv ? (
                <><Loader2 className="mr-2 h-4 w-4 animate-spin" />서버 처리 중...</>
              ) : (
                <><Save className="mr-2 h-4 w-4" />데이터셋 저장</>
              )}
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-[calc(100vh-200px)] min-h-[500px]">
      <div className="flex items-center justify-between flex-shrink-0 mb-4">
        <div>
          <h2 className="text-2xl font-semibold">분석 데이터</h2>
          <p className="text-sm text-muted-foreground">
            CSV 파일을 업로드하여 분석에 사용할 데이터를 관리합니다
          </p>
        </div>
        <div className="flex gap-2">
          <Button 
            variant="outline" 
            onClick={() => runBatchJobMutation.mutate('analyze_all_datasets')}
            disabled={runBatchJobMutation.isPending || datasets.length === 0}
            data-testid="button-run-batch"
          >
            <Play className="mr-2 h-4 w-4" />
            전체 배치 분석
          </Button>
          <Button 
            variant="outline"
            onClick={() => setShowBlendDialog(true)}
            disabled={datasets.length < 2}
            data-testid="button-blend-data"
          >
            <GitMerge className="mr-2 h-4 w-4" />
            데이터 블렌딩
          </Button>
          <Button onClick={() => setShowUploadForm(true)} data-testid="button-add-dataset">
            <Plus className="mr-2 h-4 w-4" />
            분석 데이터 추가
          </Button>
        </div>
      </div>

      {/* 데이터 연계 현황 섹션 - 전체 배치 분석 앞에 위치 */}
      {datasets.length > 0 && (
        <Accordion type="single" collapsible className="mb-4 flex-shrink-0">
          <AccordionItem value="integration-status">
            <AccordionTrigger className="text-base" data-testid="accordion-integration-status">
              <div className="flex items-center gap-2">
                <ArrowRightLeft className="h-4 w-4" />
                데이터 연계 현황
                <Badge variant="secondary" className="ml-2">{datasets.length}개 데이터셋</Badge>
              </div>
            </AccordionTrigger>
            <AccordionContent>
              <Card>
                <CardContent className="p-4 space-y-4">
                  {/* 요약 통계 */}
                  <div className="grid grid-cols-4 gap-3">
                    <Card className="p-3" data-testid="card-main-summary-csv">
                      <div className="text-2xl font-bold text-primary">{datasets.filter(d => d.filename?.endsWith('.csv')).length}</div>
                      <div className="text-xs text-muted-foreground">CSV 파일</div>
                    </Card>
                    <Card className="p-3" data-testid="card-main-summary-parquet">
                      <div className="text-2xl font-bold text-secondary-foreground">{datasets.filter(d => d.filename?.endsWith('.parquet')).length}</div>
                      <div className="text-xs text-muted-foreground">Parquet</div>
                    </Card>
                    <Card className="p-3" data-testid="card-main-summary-api">
                      <div className="text-2xl font-bold">{datasets.filter(d => d.filename?.startsWith('api://')).length}</div>
                      <div className="text-xs text-muted-foreground">API 연동</div>
                    </Card>
                    <Card className="p-3" data-testid="card-main-summary-total">
                      <div className="text-2xl font-bold">{datasets.reduce((acc, d) => acc + (d.rowCount || (Array.isArray(d.data) ? d.data.length : 0)), 0).toLocaleString()}</div>
                      <div className="text-xs text-muted-foreground">총 레코드</div>
                    </Card>
                  </div>

                  {/* 데이터 리니지 시각화 */}
                  <div className="relative bg-muted/30 rounded-lg p-4">
                    <p className="text-xs font-medium text-muted-foreground mb-3">데이터 리니지</p>
                    <div className="flex justify-between items-start">
                      {/* 소스 */}
                      <div className="space-y-2">
                        <p className="text-xs font-medium text-muted-foreground">소스</p>
                        {datasets.map(dataset => (
                          <div 
                            key={dataset.id}
                            className="bg-blue-100 dark:bg-blue-900/30 border border-blue-300 dark:border-blue-700 rounded-md p-2 text-xs"
                            data-testid={`lineage-source-${dataset.id}`}
                          >
                            <div className="font-medium truncate max-w-[120px]">{dataset.name}</div>
                            <div className="text-muted-foreground">
                              {dataset.filename?.endsWith('.csv') ? 'CSV' : 
                               dataset.filename?.endsWith('.parquet') ? 'Parquet' : 
                               dataset.filename?.startsWith('api://') ? 'API' : 
                               dataset.filename?.startsWith('clipboard://') ? '클립보드' : 'File'}
                            </div>
                          </div>
                        ))}
                      </div>
                      
                      {/* 연결선 */}
                      <div className="flex items-center px-4 h-full">
                        <div className="border-t-2 border-dashed border-muted-foreground/50 w-12"></div>
                        <ArrowRightLeft className="h-4 w-4 text-muted-foreground mx-2" />
                        <div className="border-t-2 border-dashed border-muted-foreground/50 w-12"></div>
                      </div>

                      {/* 분석 플랫폼 */}
                      <div className="space-y-2">
                        <p className="text-xs font-medium text-muted-foreground">분석 플랫폼</p>
                        <div 
                          className="bg-yellow-100 dark:bg-yellow-900/30 border border-yellow-300 dark:border-yellow-700 rounded-md p-2 text-xs"
                          data-testid="lineage-transform-duckdb"
                        >
                          <div className="font-medium">DuckDB</div>
                          <div className="text-muted-foreground">OLAP 분석</div>
                        </div>
                        <div 
                          className="bg-yellow-100 dark:bg-yellow-900/30 border border-yellow-300 dark:border-yellow-700 rounded-md p-2 text-xs"
                          data-testid="lineage-transform-python"
                        >
                          <div className="font-medium">Python Stats</div>
                          <div className="text-muted-foreground">고급 분석</div>
                        </div>
                      </div>

                      {/* 연결선 */}
                      <div className="flex items-center px-4 h-full">
                        <div className="border-t-2 border-dashed border-muted-foreground/50 w-12"></div>
                        <ArrowRightLeft className="h-4 w-4 text-muted-foreground mx-2" />
                        <div className="border-t-2 border-dashed border-muted-foreground/50 w-12"></div>
                      </div>

                      {/* 타겟 */}
                      <div className="space-y-2">
                        <p className="text-xs font-medium text-muted-foreground">저장소</p>
                        <div 
                          className="bg-green-100 dark:bg-green-900/30 border border-green-300 dark:border-green-700 rounded-md p-2 text-xs"
                          data-testid="lineage-target-postgres"
                        >
                          <div className="font-medium">PostgreSQL</div>
                          <div className="text-muted-foreground">RAG + 메타데이터</div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 등록된 데이터셋 목록 */}
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>데이터셋</TableHead>
                        <TableHead>소스 유형</TableHead>
                        <TableHead>컬럼 수</TableHead>
                        <TableHead>레코드 수</TableHead>
                        <TableHead>상태</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {datasets.map((dataset) => (
                        <TableRow key={dataset.id} data-testid={`row-lineage-dataset-${dataset.id}`}>
                          <TableCell className="font-medium">{dataset.name}</TableCell>
                          <TableCell>
                            <Badge variant="outline">
                              {dataset.filename?.endsWith('.csv') ? 'CSV' : 
                               dataset.filename?.endsWith('.parquet') ? 'Parquet' : 
                               dataset.filename?.startsWith('api://') ? 'API' : 
                               dataset.filename?.startsWith('clipboard://') ? '클립보드' : 'File'}
                            </Badge>
                          </TableCell>
                          <TableCell>{Array.isArray(dataset.columns) ? dataset.columns.length : 0}</TableCell>
                          <TableCell>{(dataset.rowCount || (Array.isArray(dataset.data) ? dataset.data.length : 0)).toLocaleString()}</TableCell>
                          <TableCell>
                            <Badge variant="default" data-testid={`badge-dataset-status-${dataset.id}`}>
                              <CheckCircle2 className="mr-1 h-3 w-3" />
                              연동됨
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      )}

      {datasets.length === 0 ? (
        <Card className="flex-1">
          <CardContent className="flex flex-col items-center justify-center py-12 h-full">
            <Upload className="h-12 w-12 text-muted-foreground mb-4" />
            <p className="text-lg font-medium mb-2">등록된 데이터셋이 없습니다</p>
            <p className="text-sm text-muted-foreground mb-4">
              CSV 파일을 업로드하여 분석 데이터를 추가하세요
            </p>
            <Button onClick={() => setShowUploadForm(true)}>
              <Plus className="mr-2 h-4 w-4" />
              첫 데이터셋 추가하기
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="flex-1 overflow-y-auto space-y-4">
          {datasets.map((dataset) => {
            const columns = Array.isArray(dataset.columns) ? dataset.columns : [];
            let dataRows: any[][] = [];
            
            // 데이터 형식 처리: 객체 배열 또는 배열의 배열
            if (Array.isArray(dataset.data)) {
              if (dataset.data.length > 0) {
                if (typeof dataset.data[0] === 'object' && !Array.isArray(dataset.data[0])) {
                  // 객체의 배열 → 배열의 배열로 변환
                  dataRows = dataset.data.map((obj: any) => 
                    columns.map(col => obj[col] ?? '')
                  );
                } else {
                  // 이미 배열의 배열
                  dataRows = dataset.data;
                }
              }
            }
            
            return (
              <Card key={dataset.id} data-testid={`card-dataset-${dataset.id}`}>
                <CardHeader>
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-2">
                        <CardTitle className="text-lg">{dataset.name}</CardTitle>
                        {dataset.dataType === "structured" && (
                          <Badge variant="outline" className="text-blue-600 border-blue-600">
                            <Database className="h-3 w-3 mr-1" />
                            정형
                          </Badge>
                        )}
                        {dataset.dataType === "unstructured" && (
                          <Badge variant="outline" className="text-purple-600 border-purple-600">
                            <FileText className="h-3 w-3 mr-1" />
                            비정형
                          </Badge>
                        )}
                        {dataset.dataType === "hybrid" && (
                          <Badge variant="outline" className="text-orange-600 border-orange-600">
                            <GitMerge className="h-3 w-3 mr-1" />
                            복합
                          </Badge>
                        )}
                        <Badge variant="secondary" className="text-xs">
                          {dataset.storageType === "duckdb" && "DuckDB"}
                          {dataset.storageType === "pgvector" && "pgvector"}
                          {dataset.storageType === "polyglot" && "Polyglot"}
                        </Badge>
                      </div>
                      <div className="flex flex-wrap gap-4 text-sm text-muted-foreground">
                        <span>파일: {dataset.filename}</span>
                        {dataset.storageType === "pgvector" ? (
                          <>
                            <span>컬럼: {columns.length}개</span>
                            <span>임베딩: 768차원</span>
                            <span>벡터 수: {dataset.rowCount}개</span>
                          </>
                        ) : dataset.dataType === "unstructured" ? (
                          <>
                            <span>컬럼: {columns.length}개 (비정형)</span>
                            <span>행: {dataset.rowCount}개</span>
                          </>
                        ) : (
                          <>
                            <span>컬럼: {columns.length}개</span>
                            <span>행: {dataset.rowCount}개</span>
                          </>
                        )}
                        <span>등록일: {new Date(dataset.createdAt).toLocaleDateString('ko-KR')}</span>
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-2">
                      {/* 분석 도움말 활성/비활성 토글 */}
                      <div className="flex items-center gap-2 self-end">
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs text-muted-foreground">분석 도움말</span>
                              {!(dataset as any).helpEnabled && (dataset as any).metricCount === 0 && (
                                <Badge variant="outline" className="text-[10px] px-1 py-0 text-amber-600 border-amber-400">
                                  메트릭 필요
                                </Badge>
                              )}
                              {!(dataset as any).helpEnabled && (dataset as any).metricCount > 0 && (
                                <Badge variant="outline" className="text-[10px] px-1 py-0 text-blue-600 border-blue-400">
                                  메트릭 {(dataset as any).metricCount}개
                                </Badge>
                              )}
                              <Switch
                                checked={(dataset as any).helpEnabled !== false}
                                onCheckedChange={(checked) =>
                                  toggleHelpEnabledMutation.mutate({ id: String(dataset.id), helpEnabled: checked })
                                }
                                disabled={toggleHelpEnabledMutation.isPending}
                                data-testid={`switch-help-enabled-${dataset.id}`}
                              />
                            </div>
                          </TooltipTrigger>
                          <TooltipContent side="left" className="max-w-[220px]">
                            <p className="text-xs">
                              {(dataset as any).helpEnabled !== false
                                ? "활성: 채팅 화면에서 분석 도움말을 표시합니다."
                                : "비활성: 메트릭이 정의된 경우에만 분석 도움말을 표시합니다."}
                            </p>
                          </TooltipContent>
                        </Tooltip>
                      </div>
                      <div className="flex gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          const datasetIdStr = String(dataset.id);
                          if (edaReportDatasetId === datasetIdStr) {
                            setEdaReportDatasetId(null);
                          } else {
                            setEdaReportDatasetId(datasetIdStr);
                          }
                        }}
                        data-testid={`button-eda-report-${dataset.id}`}
                      >
                        <FileBarChart className="h-4 w-4 mr-1" />
                        EDA 보고서
                        {edaReportDatasetId === String(dataset.id) ? (
                          <ChevronUp className="h-3 w-3 ml-1" />
                        ) : (
                          <ChevronDown className="h-3 w-3 ml-1" />
                        )}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setSelectedDatasetForColumn(dataset);
                          setShowAddColumnDialog(true);
                        }}
                        data-testid={`button-add-column-${dataset.id}`}
                      >
                        <Columns className="h-4 w-4 mr-1" />
                        칼럼 추가
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setSelectedDatasetForMetrics(dataset)}
                        data-testid={`button-metric-registry-${dataset.id}`}
                      >
                        <BookOpen className="h-4 w-4 mr-1" />
                        메트릭
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setSelectedDatasetForColMeta(dataset)}
                        data-testid={`button-col-metadata-${dataset.id}`}
                      >
                        <Layers className="h-4 w-4 mr-1" />
                        컬럼 메타
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleEditDataset(dataset)}
                        data-testid={`button-edit-${dataset.id}`}
                      >
                        편집
                      </Button>
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={() => deleteDatasetMutation.mutate(dataset.id)}
                        disabled={deleteDatasetMutation.isPending}
                        data-testid={`button-delete-${dataset.id}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  {/* pgvector 전용: 벡터 DB 정보 카드 */}
                  {dataset.storageType === "pgvector" ? (
                    <div className="border rounded-md p-4 bg-muted/20">
                      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                        <div className="flex flex-col gap-1">
                          <span className="text-xs text-muted-foreground">스토리지</span>
                          <span className="font-semibold text-sm">pgvector</span>
                        </div>
                        <div className="flex flex-col gap-1">
                          <span className="text-xs text-muted-foreground">임베딩 차원</span>
                          <span className="font-semibold text-sm">768차원</span>
                        </div>
                        <div className="flex flex-col gap-1">
                          <span className="text-xs text-muted-foreground">벡터 수</span>
                          <span className="font-semibold text-sm">{dataset.rowCount.toLocaleString()}개</span>
                        </div>
                        <div className="flex flex-col gap-1">
                          <span className="text-xs text-muted-foreground">의미 필드</span>
                          <span className="font-semibold text-sm">{columns.length}개</span>
                        </div>
                      </div>
                      {columns.length > 0 && (
                        <div className="mt-3 pt-3 border-t">
                          <p className="text-xs text-muted-foreground mb-2">임베딩 대상 필드</p>
                          <div className="flex flex-wrap gap-1">
                            {columns.map((col, idx) => (
                              <Badge key={idx} variant="secondary" className="text-xs font-mono">
                                {col}
                              </Badge>
                            ))}
                          </div>
                        </div>
                      )}
                      <p className="text-xs text-muted-foreground mt-3">
                        벡터 임베딩(nomic-embed-text) 기반 유사도 검색에 사용됩니다.
                      </p>
                    </div>
                  ) : (
                  <div className="relative border rounded-md">
                    <div 
                      className="overflow-auto"
                      style={{ maxHeight: '280px', maxWidth: '100%' }}
                    >
                      <Table className="w-full">
                        <TableHeader className="sticky top-0 bg-card z-20">
                          <TableRow>
                            <TableHead className="w-12 whitespace-nowrap sticky left-0 bg-card z-30 border-r">#</TableHead>
                            {columns.map((col, idx) => {
                              const generatedColumns = (dataset.generatedColumns as Record<string, any>) || {};
                              const isGenerated = Boolean(generatedColumns[col]);
                              const columnMappings = (dataset.columnMappings as Record<string, string>) || {};
                              const englishName = columnMappings[col];
                              return (
                                <TableHead key={idx} className="whitespace-nowrap min-w-[120px]">
                                  <div className="flex flex-col gap-0.5">
                                    <div className="flex items-center gap-1">
                                      <span className="truncate max-w-[150px]" title={col}>{col}</span>
                                      {isGenerated && (
                                        <Tooltip>
                                          <TooltipTrigger asChild>
                                            <Button
                                              variant="ghost"
                                              size="icon"
                                              className="h-5 w-5 flex-shrink-0"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                setSelectedDatasetForColumn(dataset);
                                                setEditingColumnName(col);
                                                setEditingColumnMeta(generatedColumns[col]);
                                                setShowEditColumnDialog(true);
                                              }}
                                              data-testid={`button-edit-column-${col}`}
                                            >
                                              <Edit2 className="h-3 w-3" />
                                            </Button>
                                          </TooltipTrigger>
                                          <TooltipContent>
                                            <p>생성된 칼럼 편집</p>
                                          </TooltipContent>
                                        </Tooltip>
                                      )}
                                    </div>
                                    {englishName && englishName !== col && (
                                      <span className="text-[10px] text-muted-foreground font-mono truncate" title={`${col}=${englishName}`}>
                                        = {englishName}
                                      </span>
                                    )}
                                  </div>
                              </TableHead>
                            );
                          })}
                        </TableRow>
                        </TableHeader>
                        <TableBody>
                          {dataRows.length > 0 ? (
                            dataRows.slice(0, 10).map((row, rowIdx) => (
                              <TableRow key={rowIdx}>
                                <TableCell className="font-medium sticky left-0 bg-card z-10 border-r">{rowIdx + 1}</TableCell>
                                {columns.map((col, colIdx) => (
                                  <TableCell key={colIdx} className="whitespace-nowrap max-w-[200px] truncate" title={String(getCellValue(row, colIdx, columns))}>
                                    {getCellValue(row, colIdx, columns)}
                                  </TableCell>
                                ))}
                              </TableRow>
                            ))
                          ) : dataset.storageType === 'duckdb' && dataset.duckdbPath ? (
                            <DuckDBPreviewRows datasetId={String(dataset.id)} columns={columns} />
                          ) : (
                            <TableRow>
                              <TableCell colSpan={columns.length + 1} className="text-center py-4 text-muted-foreground text-sm">
                                데이터 없음
                              </TableCell>
                            </TableRow>
                          )}
                        </TableBody>
                      </Table>
                    </div>
                  </div>
                  )}
                  {dataset.storageType !== "pgvector" && dataRows.length > 10 && (
                    <p className="text-sm text-muted-foreground text-center mt-2">
                      처음 10개 행만 표시됩니다. 편집 버튼을 클릭하면 전체 데이터를 볼 수 있습니다.
                    </p>
                  )}
                  
                  {dataset.recommendedModels && Array.isArray(dataset.recommendedModels) && dataset.recommendedModels.length > 0 && (
                    <div className="mt-4 p-4 bg-muted/30 rounded-lg border border-primary/20">
                      <div className="flex items-start gap-2 mb-3">
                        <TrendingUp className="h-5 w-5 text-primary mt-0.5" />
                        <div className="flex-1">
                          <h4 className="font-medium text-sm mb-1">추천 통계 모델</h4>
                          <p className="text-xs text-muted-foreground">
                            자동 분석 결과: 이 데이터셋에 적합한 통계 기법
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {dataset.recommendedModels.map((model: string) => (
                          <Badge key={model} variant="secondary" className="text-xs">
                            {model === 'chi_square' && '카이제곱 검정'}
                            {model === 'anova' && 'ANOVA 분석'}
                            {model === 'did' && 'DID 분석'}
                            {model === 'rfm' && 'RFM 고객분석'}
                            {model === 'clustering' && '계층적 군집화'}
                            {model === 'association' && '연관규칙 분석'}
                            {model === 'text_statistics' && '텍스트 통계 분석'}
                            {model === 'timeseries' && '시계열 분석'}
                            {model === 'differencing' && '차분 분석'}
                            {model === 'difference_in_differences' && '이중차분법'}
                            {!['chi_square', 'anova', 'did', 'rfm', 'clustering', 'association', 'text_statistics', 'timeseries', 'differencing', 'difference_in_differences'].includes(model) && model}
                          </Badge>
                        ))}
                      </div>
                      {dataset.lastAnalyzedAt && (
                        <p className="text-xs text-muted-foreground mt-2">
                          마지막 분석: {new Date(dataset.lastAnalyzedAt).toLocaleString('ko-KR')}
                        </p>
                      )}
                    </div>
                  )}
                  
                  {(!dataset.recommendedModels || !Array.isArray(dataset.recommendedModels) || dataset.recommendedModels.length === 0) && (
                    <div className="mt-4 p-4 bg-muted/30 rounded-lg border border-muted">
                      <div className="flex items-start gap-2 mb-3">
                        <AlertCircle className="h-5 w-5 text-muted-foreground mt-0.5" />
                        <div className="flex-1">
                          <h4 className="font-medium text-sm mb-1">메타데이터 분석 필요</h4>
                          <p className="text-xs text-muted-foreground">
                            {dataset.storageType === "pgvector" || dataset.dataType === "unstructured"
                              ? "임베딩 수, 차원, 적용 가능한 분석 방법을 자동으로 파악합니다."
                              : "이 데이터셋은 아직 분석되지 않았습니다. 분석을 실행하여 적용 가능한 통계 모델을 확인하세요."}
                          </p>
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => analyzeMetadataMutation.mutate(dataset.id)}
                        disabled={analyzeMetadataMutation.isPending}
                        data-testid={`button-analyze-${dataset.id}`}
                      >
                        <TrendingUp className="mr-2 h-3 w-3" />
                        {dataset.storageType === "pgvector" || dataset.dataType === "unstructured"
                          ? "임베딩 메타데이터 분석"
                          : "메타데이터 분석 실행"}
                      </Button>
                    </div>
                  )}
                </CardContent>

                {/* EDA 보고서 섹션 */}
                {edaReportDatasetId === String(dataset.id) && (
                  <div className="border-t px-6 py-4 bg-muted/20">
                    {isLoadingEda ? (
                      <div className="flex items-center justify-center py-8">
                        <Loader2 className="h-6 w-6 animate-spin mr-2" />
                        <span className="text-muted-foreground">EDA 보고서 생성 중...</span>
                      </div>
                    ) : edaReportData?.report ? (
                      <div className="space-y-6">
                        {/* 보고서 헤더 */}
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <FileBarChart className="h-5 w-5 text-primary" />
                            <h3 className="font-semibold">탐색적 데이터 분석(EDA) 보고서</h3>
                          </div>
                          <Badge variant="outline">
                            생성: {new Date(edaReportData.report.generatedAt).toLocaleString('ko-KR')}
                          </Badge>
                        </div>

                        {/* 기본 정보 */}
                        <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                          <div className="p-3 rounded-lg bg-background border">
                            <p className="text-xs text-muted-foreground mb-1">데이터셋명</p>
                            <p className="font-medium text-sm truncate">{edaReportData.report.basicInfo.datasetName}</p>
                          </div>
                          <div className="p-3 rounded-lg bg-background border">
                            <p className="text-xs text-muted-foreground mb-1">총 행 수</p>
                            <p className="font-medium text-lg">{edaReportData.report.basicInfo.totalRows.toLocaleString()}</p>
                          </div>
                          <div className="p-3 rounded-lg bg-background border">
                            <p className="text-xs text-muted-foreground mb-1">총 컬럼 수</p>
                            <p className="font-medium text-lg">{edaReportData.report.basicInfo.totalColumns}</p>
                          </div>
                          <div className="p-3 rounded-lg bg-background border">
                            <p className="text-xs text-muted-foreground mb-1">파일명</p>
                            <p className="font-medium text-sm truncate">{edaReportData.report.basicInfo.filename}</p>
                          </div>
                          <div className="p-3 rounded-lg bg-background border">
                            <p className="text-xs text-muted-foreground mb-1">생성일</p>
                            <p className="font-medium text-sm">{new Date(edaReportData.report.basicInfo.createdAt).toLocaleDateString('ko-KR')}</p>
                          </div>
                        </div>

                        {/* 품질 요약 */}
                        <div className="p-4 rounded-lg bg-background border">
                          <h4 className="font-medium mb-3 flex items-center gap-2">
                            <BarChart3 className="h-4 w-4 text-primary" />
                            데이터 품질 요약
                          </h4>
                          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                            <div>
                              <p className="text-xs text-muted-foreground">수치형 컬럼</p>
                              <p className="font-semibold text-blue-600">{edaReportData.report.qualitySummary.numericColumns}개</p>
                            </div>
                            <div>
                              <p className="text-xs text-muted-foreground">범주형 컬럼</p>
                              <p className="font-semibold text-green-600">{edaReportData.report.qualitySummary.categoricalColumns}개</p>
                            </div>
                            <div>
                              <p className="text-xs text-muted-foreground">날짜형 컬럼</p>
                              <p className="font-semibold text-purple-600">{edaReportData.report.qualitySummary.datetimeColumns}개</p>
                            </div>
                            <div>
                              <p className="text-xs text-muted-foreground">평균 결측률</p>
                              <p className={`font-semibold ${edaReportData.report.qualitySummary.avgMissingPercent > 10 ? 'text-red-600' : 'text-gray-600'}`}>
                                {edaReportData.report.qualitySummary.avgMissingPercent.toFixed(1)}%
                              </p>
                            </div>
                          </div>
                          {edaReportData.report.qualitySummary.columnsWithHighMissing.length > 0 && (
                            <div className="mt-3 pt-3 border-t">
                              <p className="text-xs text-muted-foreground mb-1">결측률이 높은 컬럼 ({'>'}20%)</p>
                              <div className="flex flex-wrap gap-1">
                                {edaReportData.report.qualitySummary.columnsWithHighMissing.map((col) => (
                                  <Badge key={col} variant="destructive" className="text-xs">{col}</Badge>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>

                        {/* 컬럼별 분석 */}
                        <div className="p-4 rounded-lg bg-background border">
                          <h4 className="font-medium mb-3 flex items-center gap-2">
                            <Columns className="h-4 w-4 text-primary" />
                            컬럼별 상세 분석
                          </h4>
                          <div className="overflow-x-auto">
                            <Table>
                              <TableHeader>
                                <TableRow>
                                  <TableHead className="min-w-[120px]">컬럼명</TableHead>
                                  <TableHead>타입</TableHead>
                                  <TableHead className="text-right">결측치</TableHead>
                                  <TableHead className="text-right">고유값</TableHead>
                                  <TableHead className="text-right">최소</TableHead>
                                  <TableHead className="text-right">최대</TableHead>
                                  <TableHead className="text-right">평균</TableHead>
                                  <TableHead className="text-right">표준편차</TableHead>
                                  <TableHead>주요 값</TableHead>
                                </TableRow>
                              </TableHeader>
                              <TableBody>
                                {edaReportData.report.columnAnalysis.map((col) => (
                                  <TableRow key={col.columnName}>
                                    <TableCell className="font-medium">{col.columnName}</TableCell>
                                    <TableCell>
                                      <Badge variant={col.type === 'numeric' ? 'default' : col.type === 'categorical' ? 'secondary' : 'outline'}>
                                        {col.type === 'numeric' ? '수치형' : col.type === 'categorical' ? '범주형' : '날짜형'}
                                      </Badge>
                                    </TableCell>
                                    <TableCell className="text-right">
                                      <span className={col.nullPercent > 20 ? 'text-red-600 font-medium' : ''}>
                                        {col.nullPercent.toFixed(1)}%
                                      </span>
                                    </TableCell>
                                    <TableCell className="text-right">{col.uniqueCount.toLocaleString()}</TableCell>
                                    <TableCell className="text-right">{col.min !== undefined ? col.min.toLocaleString() : '-'}</TableCell>
                                    <TableCell className="text-right">{col.max !== undefined ? col.max.toLocaleString() : '-'}</TableCell>
                                    <TableCell className="text-right">{col.mean !== undefined ? col.mean.toFixed(2) : '-'}</TableCell>
                                    <TableCell className="text-right">{col.std !== undefined ? col.std.toFixed(2) : '-'}</TableCell>
                                    <TableCell className="max-w-[200px]">
                                      {col.topValues ? (
                                        <div className="flex flex-wrap gap-1">
                                          {col.topValues.slice(0, 3).map((tv, idx) => (
                                            <Badge key={idx} variant="outline" className="text-xs">
                                              {tv.value} ({tv.percent.toFixed(1)}%)
                                            </Badge>
                                          ))}
                                        </div>
                                      ) : '-'}
                                    </TableCell>
                                  </TableRow>
                                ))}
                              </TableBody>
                            </Table>
                          </div>
                        </div>

                        {/* 상관 분석 */}
                        {edaReportData.report.highCorrelations.length > 0 && (
                          <div className="p-4 rounded-lg bg-background border">
                            <h4 className="font-medium mb-3 flex items-center gap-2">
                              <TrendingUp className="h-4 w-4 text-primary" />
                              높은 상관관계 (|r| {'>'} 0.7)
                            </h4>
                            <div className="space-y-2">
                              {edaReportData.report.highCorrelations.map((corr, idx) => (
                                <div key={idx} className="flex items-center gap-4 text-sm">
                                  <span className="font-medium">{corr.col1}</span>
                                  <ArrowRightLeft className="h-4 w-4 text-muted-foreground" />
                                  <span className="font-medium">{corr.col2}</span>
                                  <Badge variant={corr.correlation > 0 ? 'default' : 'destructive'}>
                                    r = {corr.correlation.toFixed(3)}
                                  </Badge>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* 권장 사항 */}
                        {edaReportData.report.recommendations.length > 0 && (
                          <div className="p-4 rounded-lg bg-primary/5 border border-primary/20">
                            <h4 className="font-medium mb-3 flex items-center gap-2">
                              <Sparkles className="h-4 w-4 text-primary" />
                              분석 권장 사항
                            </h4>
                            <ul className="space-y-2">
                              {edaReportData.report.recommendations.map((rec, idx) => (
                                <li key={idx} className="flex items-start gap-2 text-sm">
                                  <CheckCircle2 className="h-4 w-4 text-primary mt-0.5 flex-shrink-0" />
                                  <span>{rec}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="text-center py-8 text-muted-foreground">
                        <AlertCircle className="h-8 w-8 mx-auto mb-2" />
                        <p>EDA 보고서를 불러올 수 없습니다.</p>
                      </div>
                    )}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {selectedDatasetForColumn && (
        <AddColumnDialog
          open={showAddColumnDialog}
          onOpenChange={setShowAddColumnDialog}
          datasetId={selectedDatasetForColumn.id}
          columns={Array.isArray(selectedDatasetForColumn.columns) ? selectedDatasetForColumn.columns : []}
          sampleData={Array.isArray(selectedDatasetForColumn.data) ? selectedDatasetForColumn.data.slice(0, 5) : []}
        />
      )}

      {selectedDatasetForColumn && editingColumnName && editingColumnMeta && (
        <EditColumnDialog
          open={showEditColumnDialog}
          onOpenChange={(open) => {
            setShowEditColumnDialog(open);
            if (!open) {
              setEditingColumnName(null);
              setEditingColumnMeta(null);
            }
          }}
          datasetId={selectedDatasetForColumn.id}
          columnName={editingColumnName}
          columns={Array.isArray(selectedDatasetForColumn.columns) ? selectedDatasetForColumn.columns : []}
          generatedColumnMeta={editingColumnMeta}
        />
      )}

      {/* Semantic Metric Registry 다이얼로그 */}
      {selectedDatasetForMetrics && (
        <MetricRegistryDialog
          open={!!selectedDatasetForMetrics}
          onOpenChange={open => { if (!open) setSelectedDatasetForMetrics(null); }}
          dataset={selectedDatasetForMetrics}
        />
      )}

      {/* 컬럼 비즈니스 메타데이터 다이얼로그 */}
      {selectedDatasetForColMeta && (
        <ColumnMetadataDialog
          open={!!selectedDatasetForColMeta}
          onOpenChange={open => { if (!open) setSelectedDatasetForColMeta(null); }}
          dataset={selectedDatasetForColMeta}
        />
      )}

      {/* 데이터 블렌딩 다이얼로그 */}
      {showBlendDialog && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" data-testid="dialog-blend">
          <Card className="w-[500px] max-h-[80vh] overflow-auto">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <GitMerge className="h-5 w-5" />
                데이터 블렌딩 (LEFT JOIN)
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label className="text-sm font-medium mb-2 block">기준 데이터셋</Label>
                <Select value={blendSourceId} onValueChange={setBlendSourceId}>
                  <SelectTrigger data-testid="select-blend-source">
                    <SelectValue placeholder="데이터셋 선택" />
                  </SelectTrigger>
                  <SelectContent>
                    {datasets.map(d => (
                      <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="text-sm font-medium mb-2 block">조인할 데이터셋</Label>
                <Select value={blendTargetId} onValueChange={setBlendTargetId}>
                  <SelectTrigger data-testid="select-blend-target">
                    <SelectValue placeholder="데이터셋 선택" />
                  </SelectTrigger>
                  <SelectContent>
                    {datasets.filter(d => d.id !== blendSourceId).map(d => (
                      <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {blendSourceId && blendTargetId && (
                <div>
                  <Label className="text-sm font-medium mb-2 block">조인 기준 컬럼</Label>
                  <Select value={blendJoinColumn} onValueChange={setBlendJoinColumn}>
                    <SelectTrigger data-testid="select-blend-column">
                      <SelectValue placeholder="공통 컬럼 선택" />
                    </SelectTrigger>
                    <SelectContent>
                      {(() => {
                        const source = datasets.find(d => d.id === blendSourceId);
                        const target = datasets.find(d => d.id === blendTargetId);
                        if (!source || !target) return null;
                        const srcCols = Array.isArray(source.columns) ? source.columns : [];
                        const tgtCols = Array.isArray(target.columns) ? target.columns : [];
                        const common = srcCols.filter(c => tgtCols.includes(c));
                        return common.map(col => (
                          <SelectItem key={col} value={col}>{col}</SelectItem>
                        ));
                      })()}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground mt-1">
                    두 데이터셋에 공통으로 존재하는 컬럼만 표시됩니다
                  </p>
                </div>
              )}

              <div className="flex gap-2 justify-end pt-4">
                <Button
                  variant="outline"
                  onClick={() => {
                    setShowBlendDialog(false);
                    setBlendSourceId("");
                    setBlendTargetId("");
                    setBlendJoinColumn("");
                  }}
                  data-testid="button-blend-cancel"
                >
                  취소
                </Button>
                <Button
                  onClick={handleBlendData}
                  disabled={!blendSourceId || !blendTargetId || !blendJoinColumn}
                  data-testid="button-blend-execute"
                >
                  <GitMerge className="mr-2 h-4 w-4" />
                  블렌딩 실행
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

interface DataIntegration {
  id: string;
  name: string;
  type: 'etl' | 'db-to-db' | 'api';
  sourceType: string;
  sourceName: string;
  targetType: string;
  targetName: string;
  status: 'active' | 'inactive' | 'error' | 'running';
  lastSync: string;
  nextSync?: string;
  recordCount?: number;
  schedule?: string;
}

interface LineageNode {
  id: string;
  name: string;
  type: 'source' | 'transform' | 'target';
  database?: string;
}

interface LineageEdge {
  source: string;
  target: string;
}

function DataIntegrationPanel() {
  const { toast } = useToast();
  const [selectedIntegration, setSelectedIntegration] = useState<DataIntegration | null>(null);
  const [showLineage, setShowLineage] = useState(false);
  
  const sampleIntegrations: DataIntegration[] = [
    {
      id: '1',
      name: '고객 데이터 ETL',
      type: 'etl',
      sourceType: 'Oracle',
      sourceName: 'CRM_DB.CUSTOMERS',
      targetType: 'PostgreSQL',
      targetName: 'analytics.dim_customers',
      status: 'active',
      lastSync: '2026-01-25 08:30:00',
      nextSync: '2026-01-25 12:30:00',
      recordCount: 125430,
      schedule: '매일 4시간마다',
    },
    {
      id: '2',
      name: '매출 데이터 동기화',
      type: 'db-to-db',
      sourceType: 'MySQL',
      sourceName: 'sales_db.transactions',
      targetType: 'DuckDB',
      targetName: 'fact_sales',
      status: 'running',
      lastSync: '2026-01-25 09:15:00',
      recordCount: 2340567,
      schedule: '실시간',
    },
    {
      id: '3',
      name: '외부 API 연계',
      type: 'api',
      sourceType: 'REST API',
      sourceName: 'https://api.weather.gov/data',
      targetType: 'PostgreSQL',
      targetName: 'external.weather_data',
      status: 'active',
      lastSync: '2026-01-25 09:00:00',
      nextSync: '2026-01-25 10:00:00',
      recordCount: 8760,
      schedule: '매시간',
    },
    {
      id: '4',
      name: '레거시 시스템 마이그레이션',
      type: 'etl',
      sourceType: 'CSV Files',
      sourceName: '/data/legacy/*.csv',
      targetType: 'PostgreSQL',
      targetName: 'staging.legacy_data',
      status: 'error',
      lastSync: '2026-01-24 23:00:00',
      recordCount: 0,
      schedule: '매일 자정',
    },
  ];

  const sampleLineageNodes: LineageNode[] = [
    { id: 'src1', name: 'CRM_DB.CUSTOMERS', type: 'source', database: 'Oracle' },
    { id: 'src2', name: 'sales_db.transactions', type: 'source', database: 'MySQL' },
    { id: 'trans1', name: 'ETL Transform', type: 'transform' },
    { id: 'trans2', name: 'Data Cleaning', type: 'transform' },
    { id: 'tgt1', name: 'dim_customers', type: 'target', database: 'PostgreSQL' },
    { id: 'tgt2', name: 'fact_sales', type: 'target', database: 'DuckDB' },
  ];

  const sampleLineageEdges: LineageEdge[] = [
    { source: 'src1', target: 'trans1' },
    { source: 'trans1', target: 'trans2' },
    { source: 'trans2', target: 'tgt1' },
    { source: 'src2', target: 'trans1' },
    { source: 'trans1', target: 'tgt2' },
  ];

  const getStatusBadge = (status: DataIntegration['status']) => {
    switch (status) {
      case 'active':
        return <Badge variant="default" data-testid="badge-status-active"><CheckCircle2 className="mr-1 h-3 w-3" />활성</Badge>;
      case 'running':
        return <Badge variant="secondary" data-testid="badge-status-running"><RefreshCw className="mr-1 h-3 w-3 animate-spin" />실행 중</Badge>;
      case 'error':
        return <Badge variant="destructive" data-testid="badge-status-error"><XCircle className="mr-1 h-3 w-3" />오류</Badge>;
      default:
        return <Badge variant="outline" data-testid="badge-status-inactive"><Clock className="mr-1 h-3 w-3" />비활성</Badge>;
    }
  };

  const getTypeBadge = (type: DataIntegration['type']) => {
    switch (type) {
      case 'etl':
        return <Badge variant="outline" data-testid="badge-type-etl"><Workflow className="mr-1 h-3 w-3" />ETL</Badge>;
      case 'db-to-db':
        return <Badge variant="outline" data-testid="badge-type-db"><Link2 className="mr-1 h-3 w-3" />DB-to-DB</Badge>;
      case 'api':
        return <Badge variant="outline" data-testid="badge-type-api"><ArrowRightLeft className="mr-1 h-3 w-3" />API</Badge>;
    }
  };

  const handleSync = (integration: DataIntegration) => {
    toast({
      title: "동기화 시작",
      description: `${integration.name} 연계 작업을 시작합니다.`,
    });
  };

  const handleViewDetails = (integration: DataIntegration) => {
    setSelectedIntegration(integration);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h4 className="font-medium">데이터 연계 현황</h4>
          <p className="text-xs text-muted-foreground">ETL, DB-to-DB, API 연계 상태를 확인합니다</p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowLineage(!showLineage)}
            data-testid="button-toggle-lineage"
          >
            <GitBranch className="mr-2 h-4 w-4" />
            {showLineage ? '목록 보기' : '리니지 보기'}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => toast({ title: "새로고침", description: "연계 상태를 새로고침합니다." })}
            data-testid="button-refresh-integrations"
          >
            <RefreshCw className="mr-2 h-4 w-4" />
            새로고침
          </Button>
        </div>
      </div>

      {showLineage ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <GitBranch className="h-4 w-4" />
              데이터 리니지 (dbt-Workbench 스타일)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="relative bg-muted/30 rounded-lg p-4 min-h-[300px]">
              <div className="flex justify-between items-start">
                <div className="space-y-2">
                  <p className="text-xs font-medium text-muted-foreground mb-2">소스</p>
                  {sampleLineageNodes.filter(n => n.type === 'source').map(node => (
                    <div 
                      key={node.id}
                      className="bg-blue-100 dark:bg-blue-900/30 border border-blue-300 dark:border-blue-700 rounded-md p-2 text-xs"
                      data-testid={`lineage-node-${node.id}`}
                    >
                      <div className="font-medium">{node.name}</div>
                      <div className="text-muted-foreground">{node.database}</div>
                    </div>
                  ))}
                </div>
                
                <div className="flex items-center px-8">
                  <div className="border-t-2 border-dashed border-muted-foreground/50 w-16"></div>
                  <ArrowRightLeft className="h-4 w-4 text-muted-foreground mx-2" />
                  <div className="border-t-2 border-dashed border-muted-foreground/50 w-16"></div>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-medium text-muted-foreground mb-2">변환</p>
                  {sampleLineageNodes.filter(n => n.type === 'transform').map(node => (
                    <div 
                      key={node.id}
                      className="bg-yellow-100 dark:bg-yellow-900/30 border border-yellow-300 dark:border-yellow-700 rounded-md p-2 text-xs"
                      data-testid={`lineage-node-${node.id}`}
                    >
                      <div className="font-medium">{node.name}</div>
                    </div>
                  ))}
                </div>

                <div className="flex items-center px-8">
                  <div className="border-t-2 border-dashed border-muted-foreground/50 w-16"></div>
                  <ArrowRightLeft className="h-4 w-4 text-muted-foreground mx-2" />
                  <div className="border-t-2 border-dashed border-muted-foreground/50 w-16"></div>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-medium text-muted-foreground mb-2">타겟</p>
                  {sampleLineageNodes.filter(n => n.type === 'target').map(node => (
                    <div 
                      key={node.id}
                      className="bg-green-100 dark:bg-green-900/30 border border-green-300 dark:border-green-700 rounded-md p-2 text-xs"
                      data-testid={`lineage-node-${node.id}`}
                    >
                      <div className="font-medium">{node.name}</div>
                      <div className="text-muted-foreground">{node.database}</div>
                    </div>
                  ))}
                </div>
              </div>
              
              <p className="text-xs text-muted-foreground mt-4 text-center">
                실제 환경에서는 D3.js/dagre를 사용한 인터랙티브 리니지 그래프가 표시됩니다
              </p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-4 gap-3">
            <Card className="p-3" data-testid="card-summary-active">
              <div className="text-2xl font-bold text-primary">{sampleIntegrations.filter(i => i.status === 'active').length}</div>
              <div className="text-xs text-muted-foreground">활성 연계</div>
            </Card>
            <Card className="p-3" data-testid="card-summary-running">
              <div className="text-2xl font-bold text-secondary-foreground">{sampleIntegrations.filter(i => i.status === 'running').length}</div>
              <div className="text-xs text-muted-foreground">실행 중</div>
            </Card>
            <Card className="p-3" data-testid="card-summary-error">
              <div className="text-2xl font-bold text-destructive">{sampleIntegrations.filter(i => i.status === 'error').length}</div>
              <div className="text-xs text-muted-foreground">오류</div>
            </Card>
            <Card className="p-3" data-testid="card-summary-total">
              <div className="text-2xl font-bold">{sampleIntegrations.reduce((acc, i) => acc + (i.recordCount || 0), 0).toLocaleString()}</div>
              <div className="text-xs text-muted-foreground">총 레코드</div>
            </Card>
          </div>

          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>연계명</TableHead>
                <TableHead>유형</TableHead>
                <TableHead>소스</TableHead>
                <TableHead>타겟</TableHead>
                <TableHead>상태</TableHead>
                <TableHead>마지막 동기화</TableHead>
                <TableHead>레코드 수</TableHead>
                <TableHead className="text-right">작업</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sampleIntegrations.map((integration) => (
                <TableRow key={integration.id} data-testid={`row-integration-${integration.id}`}>
                  <TableCell className="font-medium">{integration.name}</TableCell>
                  <TableCell>{getTypeBadge(integration.type)}</TableCell>
                  <TableCell>
                    <div className="text-xs">
                      <div className="font-medium">{integration.sourceType}</div>
                      <div className="text-muted-foreground truncate max-w-[150px]">{integration.sourceName}</div>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="text-xs">
                      <div className="font-medium">{integration.targetType}</div>
                      <div className="text-muted-foreground truncate max-w-[150px]">{integration.targetName}</div>
                    </div>
                  </TableCell>
                  <TableCell>{getStatusBadge(integration.status)}</TableCell>
                  <TableCell className="text-xs">{integration.lastSync}</TableCell>
                  <TableCell>{integration.recordCount?.toLocaleString() || '-'}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleSync(integration)}
                        disabled={integration.status === 'running'}
                        data-testid={`button-sync-${integration.id}`}
                      >
                        <RefreshCw className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleViewDetails(integration)}
                        data-testid={`button-details-${integration.id}`}
                      >
                        <FileText className="h-4 w-4" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          {selectedIntegration && (
            <Card className="mt-4 border-primary" data-testid="card-integration-details">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-base">{selectedIntegration.name} 상세 정보</CardTitle>
                  <Button variant="ghost" size="icon" onClick={() => setSelectedIntegration(null)} data-testid="button-close-details">
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 gap-4 text-sm">
                  <div>
                    <Label className="text-muted-foreground">연계 유형</Label>
                    <p className="font-medium">{selectedIntegration.type.toUpperCase()}</p>
                  </div>
                  <div>
                    <Label className="text-muted-foreground">스케줄</Label>
                    <p className="font-medium">{selectedIntegration.schedule || '-'}</p>
                  </div>
                  <div>
                    <Label className="text-muted-foreground">소스</Label>
                    <p className="font-medium">{selectedIntegration.sourceType}: {selectedIntegration.sourceName}</p>
                  </div>
                  <div>
                    <Label className="text-muted-foreground">타겟</Label>
                    <p className="font-medium">{selectedIntegration.targetType}: {selectedIntegration.targetName}</p>
                  </div>
                  <div>
                    <Label className="text-muted-foreground">마지막 동기화</Label>
                    <p className="font-medium">{selectedIntegration.lastSync}</p>
                  </div>
                  <div>
                    <Label className="text-muted-foreground">다음 동기화</Label>
                    <p className="font-medium">{selectedIntegration.nextSync || '-'}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        참고: dbt-Workbench 스타일의 리니지 시각화 및 ETL 오케스트레이션 기능을 제공합니다.
        실제 연계 설정은 "ETL 인프라" 메뉴에서 구성할 수 있습니다.
      </p>
    </div>
  );
}
