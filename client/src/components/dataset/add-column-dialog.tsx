import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Plus, Calculator, Calendar, FileText, GitMerge, Binary } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

interface AddColumnDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  datasetId: string;
  columns: string[];
  sampleData?: any[];
}

type TransformType = 'categorize' | 'calculate' | 'extract_date' | 'combine' | 'conditional';

export function AddColumnDialog({ 
  open, 
  onOpenChange, 
  datasetId, 
  columns,
  sampleData = []
}: AddColumnDialogProps) {
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [newColumnName, setNewColumnName] = useState("");
  const [transformType, setTransformType] = useState<TransformType>('categorize');
  
  // Categorize 설정
  const [categorizeSource, setCategorizeSource] = useState("");
  const [categorizeBins, setCategorizeBins] = useState("0,20,40,60,80,100");
  const [categorizeLabels, setCategorizeLabels] = useState("낮음,보통,높음,매우높음,최고");
  
  // Calculate 설정
  const [calculateFormula, setCalculateFormula] = useState("");
  
  // Extract Date 설정
  const [extractDateSource, setExtractDateSource] = useState("");
  const [extractDatePart, setExtractDatePart] = useState("year");
  
  // Combine 설정
  const [combineColumns, setCombineColumns] = useState<string[]>([]);
  const [combineSeparator, setCombineSeparator] = useState(" ");
  
  // Conditional 설정
  const [conditionalSource, setConditionalSource] = useState("");
  const [conditionalOperator, setConditionalOperator] = useState("==");
  const [conditionalValue, setConditionalValue] = useState("");
  const [conditionalResult, setConditionalResult] = useState("");
  const [conditionalDefault, setConditionalDefault] = useState("");

  const transformTypeOptions = [
    { value: 'categorize', label: '범주화', icon: Binary, description: '숫자를 범주로 변환 (예: 나이 → 연령대)' },
    { value: 'calculate', label: '계산식', icon: Calculator, description: '수식으로 새 값 계산' },
    { value: 'extract_date', label: '날짜 추출', icon: Calendar, description: '날짜에서 연도, 월, 요일 등 추출' },
    { value: 'combine', label: '칼럼 결합', icon: GitMerge, description: '여러 칼럼을 하나로 합치기' },
    { value: 'conditional', label: '조건부 변환', icon: FileText, description: 'If-Then-Else 로직 적용' },
  ];

  const handleSubmit = async () => {
    if (!newColumnName.trim()) {
      toast({
        title: "입력 오류",
        description: "새 칼럼 이름을 입력해주세요.",
        variant: "destructive",
      });
      return;
    }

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
      // 서버에서 모든 검증을 수행하므로 sourceColumns는 전송하지 않음
      await apiRequest(`/api/datasets/${datasetId}/transform-column`, {
        method: 'POST',
        body: JSON.stringify({
          newColumnName: newColumnName.trim(),
          transformType,
          config,
        }),
      });

      toast({
        title: "성공",
        description: `'${newColumnName}' 칼럼이 추가되었습니다.`,
      });

      await queryClient.invalidateQueries({ queryKey: ['/api/analysis-datasets'] });
      await queryClient.invalidateQueries({ queryKey: [`/api/analysis-datasets/${datasetId}`] });
      
      onOpenChange(false);
      resetForm();
    } catch (error: any) {
      console.error('Add column error:', error);
      toast({
        title: "오류 발생",
        description: error.message || "칼럼 추가에 실패했습니다.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const resetForm = () => {
    setNewColumnName("");
    setTransformType('categorize');
    setCategorizeSource("");
    setCategorizeBins("0,20,40,60,80,100");
    setCategorizeLabels("낮음,보통,높음,매우높음,최고");
    setCalculateFormula("");
    setExtractDateSource("");
    setExtractDatePart("year");
    setCombineColumns([]);
    setCombineSeparator(" ");
    setConditionalSource("");
    setConditionalOperator("==");
    setConditionalValue("");
    setConditionalResult("");
    setConditionalDefault("");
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
            <Plus className="h-5 w-5" />
            새 칼럼 추가
          </DialogTitle>
          <DialogDescription>
            데이터 변환 규칙을 설정하여 새로운 칼럼을 추가합니다
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="column-name" data-testid="label-column-name">새 칼럼 이름</Label>
            <Input
              id="column-name"
              value={newColumnName}
              onChange={(e) => setNewColumnName(e.target.value)}
              placeholder="예: 연령대, 총합계, 요일 등"
              data-testid="input-column-name"
            />
          </div>

          <div className="space-y-2">
            <Label data-testid="label-transform-type">변환 타입</Label>
            <Tabs value={transformType} onValueChange={(v) => setTransformType(v as TransformType)}>
              <TabsList className="grid w-full grid-cols-5" data-testid="tabs-transform-type">
                {transformTypeOptions.map(opt => {
                  const Icon = opt.icon;
                  return (
                    <TabsTrigger 
                      key={opt.value} 
                      value={opt.value}
                      className="text-xs"
                      data-testid={`tab-${opt.value}`}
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
                      <Label htmlFor="categorize-source" data-testid="label-categorize-source">변환할 칼럼</Label>
                      <Select value={categorizeSource} onValueChange={setCategorizeSource}>
                        <SelectTrigger id="categorize-source" data-testid="select-categorize-source">
                          <SelectValue placeholder="칼럼 선택" />
                        </SelectTrigger>
                        <SelectContent>
                          {columns.map(col => (
                            <SelectItem key={col} value={col} data-testid={`option-${col}`}>{col}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="bins" data-testid="label-bins">구간 (쉼표로 구분)</Label>
                      <Input
                        id="bins"
                        value={categorizeBins}
                        onChange={(e) => setCategorizeBins(e.target.value)}
                        placeholder="0,20,40,60,80,100"
                        data-testid="input-bins"
                      />
                      <p className="text-xs text-muted-foreground">
                        예: 0~20, 20~40, 40~60, 60~80, 80~100
                      </p>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="labels" data-testid="label-labels">레이블 (쉼표로 구분)</Label>
                      <Input
                        id="labels"
                        value={categorizeLabels}
                        onChange={(e) => setCategorizeLabels(e.target.value)}
                        placeholder="낮음,보통,높음,매우높음,최고"
                        data-testid="input-labels"
                      />
                      <p className="text-xs text-muted-foreground">
                        구간 개수 - 1 만큼의 레이블 필요
                      </p>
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
                      <Label htmlFor="formula" data-testid="label-formula">계산식</Label>
                      <Input
                        id="formula"
                        value={calculateFormula}
                        onChange={(e) => setCalculateFormula(e.target.value)}
                        placeholder="예: price * quantity"
                        data-testid="input-formula"
                      />
                      <p className="text-xs text-muted-foreground">
                        사용 가능한 칼럼: {columns.join(', ')}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        예시: price * quantity, (total - discount) * 1.1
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
                      <Label htmlFor="extract-source" data-testid="label-extract-source">날짜 칼럼</Label>
                      <Select value={extractDateSource} onValueChange={setExtractDateSource}>
                        <SelectTrigger id="extract-source" data-testid="select-extract-source">
                          <SelectValue placeholder="칼럼 선택" />
                        </SelectTrigger>
                        <SelectContent>
                          {columns.map(col => (
                            <SelectItem key={col} value={col} data-testid={`option-${col}`}>{col}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="date-part" data-testid="label-date-part">추출할 부분</Label>
                      <Select value={extractDatePart} onValueChange={setExtractDatePart}>
                        <SelectTrigger id="date-part" data-testid="select-date-part">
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
                      <Label data-testid="label-combine-columns">결합할 칼럼 (2개 이상 선택)</Label>
                      <div className="flex flex-wrap gap-2">
                        {columns.map(col => (
                          <Button
                            key={col}
                            type="button"
                            variant={combineColumns.includes(col) ? "default" : "outline"}
                            size="sm"
                            onClick={() => handleToggleCombineColumn(col)}
                            data-testid={`button-combine-${col}`}
                          >
                            {col}
                          </Button>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="separator" data-testid="label-separator">구분자</Label>
                      <Input
                        id="separator"
                        value={combineSeparator}
                        onChange={(e) => setCombineSeparator(e.target.value)}
                        placeholder=" (공백)"
                        data-testid="input-separator"
                      />
                      <p className="text-xs text-muted-foreground">
                        선택된 칼럼: {combineColumns.join(', ') || '없음'}
                      </p>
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
                      <Label htmlFor="conditional-source" data-testid="label-conditional-source">조건 칼럼</Label>
                      <Select value={conditionalSource} onValueChange={setConditionalSource}>
                        <SelectTrigger id="conditional-source" data-testid="select-conditional-source">
                          <SelectValue placeholder="칼럼 선택" />
                        </SelectTrigger>
                        <SelectContent>
                          {columns.map(col => (
                            <SelectItem key={col} value={col} data-testid={`option-${col}`}>{col}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div className="space-y-2">
                        <Label htmlFor="operator" data-testid="label-operator">연산자</Label>
                        <Select value={conditionalOperator} onValueChange={setConditionalOperator}>
                          <SelectTrigger id="operator" data-testid="select-operator">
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
                        <Label htmlFor="conditional-value" data-testid="label-conditional-value">비교 값</Label>
                        <Input
                          id="conditional-value"
                          value={conditionalValue}
                          onChange={(e) => setConditionalValue(e.target.value)}
                          placeholder="예: 100"
                          data-testid="input-conditional-value"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="conditional-result" data-testid="label-conditional-result">결과 값</Label>
                        <Input
                          id="conditional-result"
                          value={conditionalResult}
                          onChange={(e) => setConditionalResult(e.target.value)}
                          placeholder="예: 합격"
                          data-testid="input-conditional-result"
                        />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="conditional-default" data-testid="label-conditional-default">기본 값 (조건 불일치 시)</Label>
                      <Input
                        id="conditional-default"
                        value={conditionalDefault}
                        onChange={(e) => setConditionalDefault(e.target.value)}
                        placeholder="예: 불합격"
                        data-testid="input-conditional-default"
                      />
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>
            </Tabs>
          </div>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={loading}
            data-testid="button-cancel"
          >
            취소
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={loading}
            data-testid="button-submit"
          >
            {loading ? "추가 중..." : "칼럼 추가"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
