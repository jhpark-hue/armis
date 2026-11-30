import { useState, useEffect, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Loader2, BarChart3, LineChart, ScatterChart, AlertCircle, Info } from "lucide-react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import type { AnalysisDataset } from "@shared/schema";
import { useToast } from "@/hooks/use-toast";

interface PythonVisualizationProps {
  datasetId: string;
}

interface VisualizationResult {
  type: string;
  chart_type?: string;
  column?: string;
  columns?: string[];
  image: string;
  statistics?: any;
}

interface ColumnTypeInfo {
  type: string;
  null_count?: number;
  unique_count?: number;
}

const visualizationTypes = [
  {
    id: "distribution",
    label: "분포 분석",
    icon: BarChart3,
    description: "수치형 데이터의 분포를 시각화합니다.",
    requiredColumnType: "numeric",
    subtypes: [
      { value: "histogram", label: "히스토그램", description: "데이터 빈도 분포" },
      { value: "kde", label: "커널 밀도 추정 (KDE)", description: "연속적인 확률 밀도" },
      { value: "boxplot", label: "박스플롯", description: "사분위수 및 이상치" },
    ],
  },
  {
    id: "correlation",
    label: "상관관계 분석",
    icon: ScatterChart,
    description: "수치형 변수들 간의 상관관계를 히트맵으로 표시합니다.",
    requiredColumnType: "numeric",
    subtypes: [],
  },
  {
    id: "timeseries",
    label: "시계열 분석",
    icon: LineChart,
    description: "시간에 따른 수치 변화를 시각화합니다.",
    requiredColumnType: "datetime",
    subtypes: [],
  },
  {
    id: "categorical",
    label: "카테고리 분석",
    icon: BarChart3,
    description: "범주별 수치 합계 또는 평균을 막대그래프로 표시합니다.",
    requiredColumnType: "categorical",
    subtypes: [],
  },
  {
    id: "pairplot",
    label: "변수 관계 분석",
    icon: ScatterChart,
    description: "여러 수치형 변수들 간의 산점도 매트릭스를 생성합니다.",
    requiredColumnType: "numeric",
    subtypes: [],
  },
];

function getColumnType(columnTypes: Record<string, ColumnTypeInfo> | undefined, colName: string): string {
  if (!columnTypes || !columnTypes[colName]) return "unknown";
  const type = columnTypes[colName].type?.toLowerCase() || "unknown";
  if (type === "numeric" || type === "number" || type === "integer" || type === "float") return "numeric";
  if (type === "categorical" || type === "string" || type === "category") return "categorical";
  if (type === "datetime" || type === "date") return "datetime";
  return "unknown";
}

function getColumnTypeBadge(type: string) {
  switch (type) {
    case "numeric":
      return <Badge variant="default" className="text-[10px]">수치</Badge>;
    case "categorical":
      return <Badge variant="secondary" className="text-[10px]">범주</Badge>;
    case "datetime":
      return <Badge variant="outline" className="text-[10px]">날짜</Badge>;
    default:
      return <Badge variant="outline" className="text-[10px]">기타</Badge>;
  }
}

export function PythonVisualization({ datasetId }: PythonVisualizationProps) {
  const { toast } = useToast();
  const [selectedType, setSelectedType] = useState<string>("distribution");
  const [selectedSubtype, setSelectedSubtype] = useState<string>("histogram");
  const [selectedColumn, setSelectedColumn] = useState<string>("");
  const [selectedColumns, setSelectedColumns] = useState<string[]>([]);
  const [visualizationResult, setVisualizationResult] = useState<VisualizationResult | null>(null);

  const { data: dataset, isLoading: datasetLoading } = useQuery<AnalysisDataset>({
    queryKey: ["/api/analysis-datasets", datasetId],
  });

  const columns = useMemo(() => 
    Array.isArray(dataset?.columns) ? dataset.columns : [],
    [dataset?.columns]
  );

  const columnTypes = useMemo(() => 
    (dataset as any)?.columnTypes as Record<string, ColumnTypeInfo> | undefined,
    [dataset]
  );

  const numericColumns = useMemo(() => 
    columns.filter(col => getColumnType(columnTypes, col) === "numeric"),
    [columns, columnTypes]
  );

  const categoricalColumns = useMemo(() => 
    columns.filter(col => getColumnType(columnTypes, col) === "categorical"),
    [columns, columnTypes]
  );

  const datetimeColumns = useMemo(() => 
    columns.filter(col => getColumnType(columnTypes, col) === "datetime"),
    [columns, columnTypes]
  );

  const currentType = visualizationTypes.find(t => t.id === selectedType);

  const getAvailableColumns = useMemo(() => {
    switch (selectedType) {
      case "distribution":
      case "correlation":
      case "pairplot":
        return numericColumns;
      case "timeseries":
        return datetimeColumns;
      case "categorical":
        return categoricalColumns;
      default:
        return columns;
    }
  }, [selectedType, numericColumns, categoricalColumns, datetimeColumns, columns]);

  const getValueColumns = useMemo(() => {
    return numericColumns;
  }, [numericColumns]);

  useEffect(() => {
    setSelectedColumn("");
    setSelectedColumns([]);
  }, [selectedType]);

  const getValidationError = (): string | null => {
    if (selectedType === "distribution") {
      if (numericColumns.length === 0) {
        return "분포 분석을 위한 수치형 컬럼이 없습니다. 수치형 데이터가 포함된 데이터셋을 선택해주세요.";
      }
      if (!selectedColumn) {
        return `분석할 수치형 컬럼을 선택해주세요. 사용 가능: ${numericColumns.join(", ")}`;
      }
    } else if (selectedType === "correlation" || selectedType === "pairplot") {
      if (numericColumns.length < 2) {
        return `${currentType?.label}을 위해 최소 2개 이상의 수치형 컬럼이 필요합니다. 현재: ${numericColumns.length}개`;
      }
    } else if (selectedType === "timeseries") {
      if (datetimeColumns.length === 0) {
        return "시계열 분석을 위한 날짜/시간 컬럼이 없습니다. 날짜 데이터가 포함된 데이터셋을 선택해주세요.";
      }
      if (!selectedColumn) {
        return `날짜 컬럼을 선택해주세요. 사용 가능: ${datetimeColumns.join(", ")}`;
      }
      if (numericColumns.length === 0) {
        return "시계열 분석을 위한 수치형 값 컬럼이 없습니다.";
      }
    } else if (selectedType === "categorical") {
      if (categoricalColumns.length === 0) {
        return "카테고리 분석을 위한 범주형 컬럼이 없습니다. 범주형 데이터가 포함된 데이터셋을 선택해주세요.";
      }
      if (!selectedColumn) {
        return `카테고리 컬럼을 선택해주세요. 사용 가능: ${categoricalColumns.join(", ")}`;
      }
      if (numericColumns.length === 0) {
        return "카테고리별 집계를 위한 수치형 값 컬럼이 없습니다.";
      }
    }
    return null;
  };

  const validationError = getValidationError();

  const visualizeMutation = useMutation({
    mutationFn: async () => {
      if (!dataset || columns.length === 0) {
        throw new Error("유효한 데이터셋 컬럼이 없습니다.");
      }
      
      if (validationError) {
        throw new Error(validationError);
      }
      
      let options: any = {};
      
      if (selectedType === "distribution") {
        options = {
          column: selectedColumn,
          chart_type: selectedSubtype,
        };
      } else if (selectedType === "correlation") {
        const cols = selectedColumns.length > 0 ? selectedColumns : numericColumns.slice(0, Math.min(5, numericColumns.length));
        options = { columns: cols };
      } else if (selectedType === "timeseries") {
        const valueColumns = selectedColumns.length > 0 ? selectedColumns : [numericColumns[0]];
        options = {
          date_column: selectedColumn,
          value_columns: valueColumns,
        };
      } else if (selectedType === "categorical") {
        const valueColumn = selectedColumns[0] || numericColumns[0];
        options = {
          category_column: selectedColumn,
          value_column: valueColumn,
        };
      } else if (selectedType === "pairplot") {
        const cols = selectedColumns.length > 0 ? selectedColumns : numericColumns.slice(0, Math.min(4, numericColumns.length));
        options = { columns: cols };
      }

      const response = await apiRequest("/api/python/visualize", {
        method: "POST",
        body: JSON.stringify({
          datasetId,
          visualizationType: selectedType,
          options,
        }),
      });
      return await response.json();
    },
    onSuccess: (data: any) => {
      setVisualizationResult(data);
      toast({
        title: "시각화 생성 완료",
        description: "Python 시각화가 성공적으로 생성되었습니다.",
      });
    },
    onError: (error: any) => {
      const errorMessage = error.message || "시각화 생성 중 오류가 발생했습니다.";
      let suggestion = "";
      
      if (selectedType === "distribution" && !selectedColumn) {
        suggestion = `수치형 컬럼(${numericColumns.slice(0, 3).join(", ")}${numericColumns.length > 3 ? "..." : ""}) 중 하나를 선택해주세요.`;
      } else if (selectedType === "timeseries" && !selectedColumn) {
        suggestion = `날짜 컬럼(${datetimeColumns.join(", ")}) 중 하나를 선택해주세요.`;
      } else if (selectedType === "categorical" && !selectedColumn) {
        suggestion = `범주형 컬럼(${categoricalColumns.slice(0, 3).join(", ")}${categoricalColumns.length > 3 ? "..." : ""}) 중 하나를 선택해주세요.`;
      }

      toast({
        title: "시각화 생성 실패",
        description: (
          <div className="space-y-1">
            <p>{errorMessage}</p>
            {suggestion && <p className="text-xs text-muted-foreground">{suggestion}</p>}
          </div>
        ),
        variant: "destructive",
      });
    },
  });

  if (datasetLoading) {
    return (
      <Card>
        <CardContent className="p-6">
          <div className="flex items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin" />
            <span className="ml-2">데이터셋 로딩 중...</span>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (!dataset) {
    return (
      <Card>
        <CardContent className="p-6">
          <p className="text-muted-foreground" data-testid="text-dataset-not-found">
            데이터셋을 찾을 수 없습니다.
          </p>
        </CardContent>
      </Card>
    );
  }

  if (columns.length === 0) {
    return (
      <Card>
        <CardContent className="p-6">
          <p className="text-muted-foreground" data-testid="text-no-columns">
            데이터셋에 컬럼이 없습니다.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <BarChart3 className="h-5 w-5" />
          Python 고급 시각화
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* 컬럼 타입 요약 */}
        <div className="flex flex-wrap gap-2 text-xs">
          <span className="text-muted-foreground">컬럼 타입:</span>
          <Badge variant="default">{numericColumns.length} 수치형</Badge>
          <Badge variant="secondary">{categoricalColumns.length} 범주형</Badge>
          <Badge variant="outline">{datetimeColumns.length} 날짜형</Badge>
        </div>

        {/* 시각화 타입 선택 */}
        <div className="space-y-2">
          <Label>시각화 타입</Label>
          <Select value={selectedType} onValueChange={setSelectedType}>
            <SelectTrigger data-testid="select-visualization-type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {visualizationTypes.map((type) => (
                <SelectItem key={type.id} value={type.id}>
                  <div className="flex items-center gap-2">
                    <span>{type.label}</span>
                    {type.requiredColumnType === "numeric" && numericColumns.length < 2 && type.id !== "distribution" && (
                      <Badge variant="outline" className="text-[10px]">수치 컬럼 부족</Badge>
                    )}
                  </div>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {currentType && (
            <p className="text-xs text-muted-foreground flex items-center gap-1">
              <Info className="h-3 w-3" />
              {currentType.description}
            </p>
          )}
        </div>

        {/* 서브타입 선택 (분포 분석만) */}
        {currentType && currentType.subtypes.length > 0 && (
          <div className="space-y-2">
            <Label>차트 타입</Label>
            <Select value={selectedSubtype} onValueChange={setSelectedSubtype}>
              <SelectTrigger data-testid="select-chart-subtype">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {currentType.subtypes.map((subtype) => (
                  <SelectItem key={subtype.value} value={subtype.value}>
                    <div className="flex flex-col">
                      <span>{subtype.label}</span>
                      <span className="text-[10px] text-muted-foreground">{subtype.description}</span>
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {/* 주요 컬럼 선택 */}
        {(selectedType === "distribution" || selectedType === "timeseries" || selectedType === "categorical") && (
          <div className="space-y-2">
            <Label>
              {selectedType === "distribution" ? "분석할 컬럼 (수치형)" :
               selectedType === "timeseries" ? "날짜 컬럼" :
               "카테고리 컬럼 (범주형)"}
            </Label>
            {getAvailableColumns.length === 0 ? (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>
                  {selectedType === "distribution" && "수치형 컬럼이 없습니다. 히스토그램, KDE, 박스플롯은 수치형 데이터가 필요합니다."}
                  {selectedType === "timeseries" && "날짜/시간 컬럼이 없습니다. 시계열 분석은 날짜 데이터가 필요합니다."}
                  {selectedType === "categorical" && "범주형 컬럼이 없습니다. 카테고리 분석은 범주형 데이터가 필요합니다."}
                </AlertDescription>
              </Alert>
            ) : (
              <Select value={selectedColumn} onValueChange={setSelectedColumn}>
                <SelectTrigger data-testid="select-column">
                  <SelectValue placeholder="컬럼 선택" />
                </SelectTrigger>
                <SelectContent>
                  {getAvailableColumns.map((col) => (
                    <SelectItem key={col} value={col}>
                      <div className="flex items-center gap-2">
                        <span>{col}</span>
                        {getColumnTypeBadge(getColumnType(columnTypes, col))}
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        )}

        {/* 값 컬럼 선택 (시계열, 카테고리) */}
        {(selectedType === "timeseries" || selectedType === "categorical") && numericColumns.length > 0 && (
          <div className="space-y-2">
            <Label>값 컬럼 (수치형)</Label>
            <Select 
              value={selectedColumns[0] || ""} 
              onValueChange={(val) => setSelectedColumns([val])}
            >
              <SelectTrigger data-testid="select-value-column">
                <SelectValue placeholder="수치형 값 컬럼 선택" />
              </SelectTrigger>
              <SelectContent>
                {getValueColumns.map((col) => (
                  <SelectItem key={col} value={col}>
                    <div className="flex items-center gap-2">
                      <span>{col}</span>
                      {getColumnTypeBadge("numeric")}
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {/* 유효성 검사 경고 */}
        {validationError && (
          <Alert>
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{validationError}</AlertDescription>
          </Alert>
        )}

        {/* 생성 버튼 */}
        <Button
          className="w-full"
          onClick={() => visualizeMutation.mutate()}
          disabled={visualizeMutation.isPending || !!validationError}
          data-testid="button-generate-visualization"
        >
          {visualizeMutation.isPending ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              시각화 생성 중...
            </>
          ) : (
            <>
              <BarChart3 className="mr-2 h-4 w-4" />
              시각화 생성
            </>
          )}
        </Button>

        {/* 결과 표시 */}
        {visualizationResult && (
          <div className="space-y-4 border-t pt-4">
            <div className="flex items-center justify-between">
              <h4 className="font-semibold">생성된 시각화</h4>
              <Badge variant="default">
                {visualizationResult.chart_type || visualizationResult.type}
              </Badge>
            </div>
            
            <div className="rounded-lg border overflow-hidden">
              <img
                src={visualizationResult.image}
                alt="Python Visualization"
                className="w-full h-auto"
                data-testid="img-visualization-result"
              />
            </div>

            {visualizationResult.statistics && (
              <div className="grid grid-cols-2 gap-4 text-sm">
                {Object.entries(visualizationResult.statistics).map(([key, value]) => (
                  <div key={key} className="space-y-1">
                    <span className="text-muted-foreground">{key}</span>
                    <p className="font-semibold">
                      {typeof value === 'number' ? value.toFixed(2) : String(value)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
