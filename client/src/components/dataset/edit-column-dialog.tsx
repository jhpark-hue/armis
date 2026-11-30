import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Edit2, Calculator, Calendar, FileText, GitMerge, Binary, Trash2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";

interface GeneratedColumnMeta {
  transformType: 'categorize' | 'calculate' | 'extract_date' | 'combine' | 'conditional';
  config: any;
  createdAt: string;
  updatedAt?: string;
}

interface EditColumnDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  datasetId: string;
  columnName: string;
  columns: string[];
  generatedColumnMeta: GeneratedColumnMeta;
}

type TransformType = 'categorize' | 'calculate' | 'extract_date' | 'combine' | 'conditional';

export function EditColumnDialog({ 
  open, 
  onOpenChange, 
  datasetId, 
  columnName,
  columns,
  generatedColumnMeta
}: EditColumnDialogProps) {
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [transformType, setTransformType] = useState<TransformType>(generatedColumnMeta.transformType);
  
  const [categorizeSource, setCategorizeSource] = useState("");
  const [categorizeBins, setCategorizeBins] = useState("0,20,40,60,80,100");
  const [categorizeLabels, setCategorizeLabels] = useState("낮음,보통,높음,매우높음,최고");
  
  const [calculateFormula, setCalculateFormula] = useState("");
  
  const [extractDateSource, setExtractDateSource] = useState("");
  const [extractDatePart, setExtractDatePart] = useState("year");
  
  const [combineColumns, setCombineColumns] = useState<string[]>([]);
  const [combineSeparator, setCombineSeparator] = useState(" ");
  
  const [conditionalSource, setConditionalSource] = useState("");
  const [conditionalOperator, setConditionalOperator] = useState("==");
  const [conditionalValue, setConditionalValue] = useState("");
  const [conditionalResult, setConditionalResult] = useState("");
  const [conditionalDefault, setConditionalDefault] = useState("");

  useEffect(() => {
    if (open && generatedColumnMeta) {
      setTransformType(generatedColumnMeta.transformType);
      const config = generatedColumnMeta.config;
      
      switch (generatedColumnMeta.transformType) {
        case 'categorize':
          setCategorizeSource(config.sourceColumn || "");
          setCategorizeBins(config.bins?.join(',') || "0,20,40,60,80,100");
          setCategorizeLabels(config.labels?.join(',') || "낮음,보통,높음,매우높음,최고");
          break;
        case 'calculate':
          setCalculateFormula(config.formula || "");
          break;
        case 'extract_date':
          setExtractDateSource(config.sourceColumn || "");
          setExtractDatePart(config.datePart || "year");
          break;
        case 'combine':
          setCombineColumns(config.sourceColumns || []);
          setCombineSeparator(config.separator || " ");
          break;
        case 'conditional':
          setConditionalSource(config.sourceColumn || "");
          if (config.conditions && config.conditions.length > 0) {
            setConditionalOperator(config.conditions[0].operator || "==");
            setConditionalValue(String(config.conditions[0].value || ""));
            setConditionalResult(String(config.conditions[0].result || ""));
          }
          setConditionalDefault(String(config.defaultValue || ""));
          break;
      }
    }
  }, [open, generatedColumnMeta]);

  const transformTypeOptions = [
    { value: 'categorize', label: '범주화', icon: Binary, description: '숫자를 범주로 변환 (예: 나이 → 연령대)' },
    { value: 'calculate', label: '계산식', icon: Calculator, description: '수식으로 새 값 계산' },
    { value: 'extract_date', label: '날짜 추출', icon: Calendar, description: '날짜에서 연도, 월, 요일 등 추출' },
    { value: 'combine', label: '칼럼 결합', icon: GitMerge, description: '여러 칼럼을 하나로 합치기' },
    { value: 'conditional', label: '조건부 변환', icon: FileText, description: 'If-Then-Else 로직 적용' },
  ];

  const availableColumns = columns.filter(col => col !== columnName);

  const handleSubmit = async () => {
    let config: any = {};

    switch (transformType) {
      case 'categorize':
        if (!categorizeSource) {
          toast({
            title: "입력 오류",
            description: "변환할 칼럼을 선택해주세요.",
            variant: "destructive",
          });
          return;
        }
        const bins = categorizeBins.split(',').map(b => parseFloat(b.trim()));
        const labels = categorizeLabels.split(',').map(l => l.trim());
        
        if (bins.length !== labels.length + 1) {
          toast({
            title: "입력 오류",
            description: "구간 개수는 레이블 개수 + 1 이어야 합니다.",
            variant: "destructive",
          });
          return;
        }
        
        config = { sourceColumn: categorizeSource, bins, labels };
        break;

      case 'calculate':
        if (!calculateFormula.trim()) {
          toast({
            title: "입력 오류",
            description: "계산식을 입력해주세요.",
            variant: "destructive",
          });
          return;
        }
        config = { formula: calculateFormula };
        break;

      case 'extract_date':
        if (!extractDateSource) {
          toast({
            title: "입력 오류",
            description: "날짜 칼럼을 선택해주세요.",
            variant: "destructive",
          });
          return;
        }
        config = { sourceColumn: extractDateSource, datePart: extractDatePart };
        break;

      case 'combine':
        if (combineColumns.length < 2) {
          toast({
            title: "입력 오류",
            description: "최소 2개 이상의 칼럼을 선택해주세요.",
            variant: "destructive",
          });
          return;
        }
        config = { sourceColumns: combineColumns, separator: combineSeparator };
        break;

      case 'conditional':
        if (!conditionalSource || !conditionalValue || !conditionalResult) {
          toast({
            title: "입력 오류",
            description: "모든 조건 필드를 입력해주세요.",
            variant: "destructive",
          });
          return;
        }
        config = {
          sourceColumn: conditionalSource,
          conditions: [{
            operator: conditionalOperator,
            value: conditionalValue,
            result: conditionalResult,
          }],
          defaultValue: conditionalDefault || null,
        };
        break;
    }

    setLoading(true);

    try {
      await apiRequest(`/api/datasets/${datasetId}/columns/${encodeURIComponent(columnName)}`, {
        method: 'PUT',
        body: JSON.stringify({
          transformType,
          config,
        }),
      });

      toast({
        title: "성공",
        description: `'${columnName}' 칼럼이 수정되었습니다.`,
      });

      await queryClient.invalidateQueries({ queryKey: ['/api/analysis-datasets'] });
      await queryClient.invalidateQueries({ queryKey: [`/api/analysis-datasets/${datasetId}`] });
      
      onOpenChange(false);
    } catch (error: any) {
      console.error('Edit column error:', error);
      toast({
        title: "오류 발생",
        description: error.message || "칼럼 수정에 실패했습니다.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);

    try {
      await apiRequest(`/api/datasets/${datasetId}/columns/${encodeURIComponent(columnName)}`, {
        method: 'DELETE',
      });

      toast({
        title: "성공",
        description: `'${columnName}' 칼럼이 삭제되었습니다.`,
      });

      await queryClient.invalidateQueries({ queryKey: ['/api/analysis-datasets'] });
      await queryClient.invalidateQueries({ queryKey: [`/api/analysis-datasets/${datasetId}`] });
      
      onOpenChange(false);
    } catch (error: any) {
      console.error('Delete column error:', error);
      toast({
        title: "오류 발생",
        description: error.message || "칼럼 삭제에 실패했습니다.",
        variant: "destructive",
      });
    } finally {
      setDeleting(false);
    }
  };

  const handleToggleCombineColumn = (column: string) => {
    setCombineColumns(prev => 
      prev.includes(column)
        ? prev.filter(c => c !== column)
        : [...prev, column]
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Edit2 className="h-5 w-5" />
            칼럼 수정: {columnName}
          </DialogTitle>
          <DialogDescription>
            생성된 칼럼의 변환 규칙을 수정합니다
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label data-testid="label-transform-type">변환 타입</Label>
            <Tabs value={transformType} onValueChange={(v) => setTransformType(v as TransformType)}>
              <TabsList className="grid w-full grid-cols-5" data-testid="tabs-edit-transform-type">
                {transformTypeOptions.map(opt => {
                  const Icon = opt.icon;
                  return (
                    <TabsTrigger 
                      key={opt.value} 
                      value={opt.value}
                      className="text-xs"
                      data-testid={`tab-edit-${opt.value}`}
                    >
                      <Icon className="h-3 w-3 mr-1" />
                      {opt.label}
                    </TabsTrigger>
                  );
                })}
              </TabsList>

              <TabsContent value="categorize" className="space-y-4">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-sm">범주화 설정</CardTitle>
                    <CardDescription className="text-xs">
                      숫자 값을 범주로 변환합니다 (예: 점수 → 등급)
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="space-y-2">
                      <Label htmlFor="edit-categorize-source" data-testid="label-edit-categorize-source">변환할 칼럼</Label>
                      <Select value={categorizeSource} onValueChange={setCategorizeSource}>
                        <SelectTrigger id="edit-categorize-source" data-testid="select-edit-categorize-source">
                          <SelectValue placeholder="칼럼 선택" />
                        </SelectTrigger>
                        <SelectContent>
                          {availableColumns.map(col => (
                            <SelectItem key={col} value={col} data-testid={`option-edit-${col}`}>{col}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="edit-bins" data-testid="label-edit-bins">구간 (쉼표로 구분)</Label>
                      <Input
                        id="edit-bins"
                        value={categorizeBins}
                        onChange={(e) => setCategorizeBins(e.target.value)}
                        placeholder="0,20,40,60,80,100"
                        data-testid="input-edit-bins"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="edit-labels" data-testid="label-edit-labels">레이블 (쉼표로 구분)</Label>
                      <Input
                        id="edit-labels"
                        value={categorizeLabels}
                        onChange={(e) => setCategorizeLabels(e.target.value)}
                        placeholder="낮음,보통,높음,매우높음,최고"
                        data-testid="input-edit-labels"
                      />
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="calculate" className="space-y-4">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-sm">계산식 설정</CardTitle>
                    <CardDescription className="text-xs">
                      수식을 사용하여 새 값을 계산합니다
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="space-y-2">
                      <Label htmlFor="edit-formula" data-testid="label-edit-formula">계산식</Label>
                      <Input
                        id="edit-formula"
                        value={calculateFormula}
                        onChange={(e) => setCalculateFormula(e.target.value)}
                        placeholder="예: price * quantity"
                        data-testid="input-edit-formula"
                      />
                      <p className="text-xs text-muted-foreground">
                        사용 가능한 칼럼: {availableColumns.join(', ')}
                      </p>
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="extract_date" className="space-y-4">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-sm">날짜 추출 설정</CardTitle>
                    <CardDescription className="text-xs">
                      날짜에서 연도, 월, 요일 등을 추출합니다
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="space-y-2">
                      <Label htmlFor="edit-extract-source" data-testid="label-edit-extract-source">날짜 칼럼</Label>
                      <Select value={extractDateSource} onValueChange={setExtractDateSource}>
                        <SelectTrigger id="edit-extract-source" data-testid="select-edit-extract-source">
                          <SelectValue placeholder="칼럼 선택" />
                        </SelectTrigger>
                        <SelectContent>
                          {availableColumns.map(col => (
                            <SelectItem key={col} value={col} data-testid={`option-edit-${col}`}>{col}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="edit-date-part" data-testid="label-edit-date-part">추출할 부분</Label>
                      <Select value={extractDatePart} onValueChange={setExtractDatePart}>
                        <SelectTrigger id="edit-date-part" data-testid="select-edit-date-part">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="year">연도</SelectItem>
                          <SelectItem value="month">월</SelectItem>
                          <SelectItem value="day">일</SelectItem>
                          <SelectItem value="dayOfWeek">요일</SelectItem>
                          <SelectItem value="hour">시간</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="combine" className="space-y-4">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-sm">칼럼 결합 설정</CardTitle>
                    <CardDescription className="text-xs">
                      여러 칼럼을 하나로 합칩니다
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="space-y-2">
                      <Label data-testid="label-edit-combine-columns">결합할 칼럼 (2개 이상 선택)</Label>
                      <div className="flex flex-wrap gap-2">
                        {availableColumns.map(col => (
                          <Button
                            key={col}
                            type="button"
                            variant={combineColumns.includes(col) ? "default" : "outline"}
                            size="sm"
                            onClick={() => handleToggleCombineColumn(col)}
                            data-testid={`button-edit-combine-${col}`}
                          >
                            {col}
                          </Button>
                        ))}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        선택된 칼럼: {combineColumns.join(', ') || '없음'}
                      </p>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="edit-separator" data-testid="label-edit-separator">구분자</Label>
                      <Input
                        id="edit-separator"
                        value={combineSeparator}
                        onChange={(e) => setCombineSeparator(e.target.value)}
                        placeholder=" (공백)"
                        data-testid="input-edit-separator"
                      />
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="conditional" className="space-y-4">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-sm">조건부 변환 설정</CardTitle>
                    <CardDescription className="text-xs">
                      조건에 따라 다른 값을 할당합니다
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="space-y-2">
                      <Label htmlFor="edit-conditional-source" data-testid="label-edit-conditional-source">조건 칼럼</Label>
                      <Select value={conditionalSource} onValueChange={setConditionalSource}>
                        <SelectTrigger id="edit-conditional-source" data-testid="select-edit-conditional-source">
                          <SelectValue placeholder="칼럼 선택" />
                        </SelectTrigger>
                        <SelectContent>
                          {availableColumns.map(col => (
                            <SelectItem key={col} value={col} data-testid={`option-edit-${col}`}>{col}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div className="space-y-2">
                        <Label htmlFor="edit-operator" data-testid="label-edit-operator">연산자</Label>
                        <Select value={conditionalOperator} onValueChange={setConditionalOperator}>
                          <SelectTrigger id="edit-operator" data-testid="select-edit-operator">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="==">같음 (==)</SelectItem>
                            <SelectItem value="!=">다름 (!=)</SelectItem>
                            <SelectItem value=">">크다 (&gt;)</SelectItem>
                            <SelectItem value=">=">크거나 같다 (&gt;=)</SelectItem>
                            <SelectItem value="<">작다 (&lt;)</SelectItem>
                            <SelectItem value="<=">작거나 같다 (&lt;=)</SelectItem>
                            <SelectItem value="contains">포함</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="edit-conditional-value" data-testid="label-edit-conditional-value">비교 값</Label>
                        <Input
                          id="edit-conditional-value"
                          value={conditionalValue}
                          onChange={(e) => setConditionalValue(e.target.value)}
                          placeholder="예: 100"
                          data-testid="input-edit-conditional-value"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="edit-conditional-result" data-testid="label-edit-conditional-result">결과 값</Label>
                        <Input
                          id="edit-conditional-result"
                          value={conditionalResult}
                          onChange={(e) => setConditionalResult(e.target.value)}
                          placeholder="예: 합격"
                          data-testid="input-edit-conditional-result"
                        />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="edit-conditional-default" data-testid="label-edit-conditional-default">기본 값 (조건 불일치 시)</Label>
                      <Input
                        id="edit-conditional-default"
                        value={conditionalDefault}
                        onChange={(e) => setConditionalDefault(e.target.value)}
                        placeholder="예: 불합격"
                        data-testid="input-edit-conditional-default"
                      />
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>
            </Tabs>
          </div>
        </div>

        <DialogFooter className="flex justify-between gap-2">
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                variant="destructive"
                disabled={loading || deleting}
                data-testid="button-delete-column"
              >
                <Trash2 className="h-4 w-4 mr-2" />
                삭제
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>칼럼 삭제 확인</AlertDialogTitle>
                <AlertDialogDescription>
                  정말로 '{columnName}' 칼럼을 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel data-testid="button-cancel-delete">취소</AlertDialogCancel>
                <AlertDialogAction onClick={handleDelete} data-testid="button-confirm-delete">
                  {deleting ? "삭제 중..." : "삭제"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={loading || deleting}
              data-testid="button-edit-cancel"
            >
              취소
            </Button>
            <Button
              onClick={handleSubmit}
              disabled={loading || deleting}
              data-testid="button-edit-submit"
            >
              {loading ? "저장 중..." : "변경 사항 저장"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
