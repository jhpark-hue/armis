import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';

interface KeywordResult {
  keyword: string;
  count: number;
  frequency: number;
  rank: number;
}

interface NgramResult {
  ngram: string;
  count: number;
}

interface EntityResult {
  text: string;
  label: string;
  start?: number;
  end?: number;
}

interface NounVerbResult {
  noun?: string;
  verb?: string;
  count: number;
}

interface PosDistributionItem {
  pos: string;
  count: number;
  percentage: number;
  description?: string;
}

interface NLPAnalysis {
  entities?: EntityResult[];
  topNouns?: NounVerbResult[];
  topVerbs?: NounVerbResult[];
  posDistribution?: PosDistributionItem[];
  nounRatio?: number;
  verbRatio?: number;
}

interface KeywordAnalysisResult {
  type: string;
  datasetName: string;
  columnName: string;
  result: {
    totalTokens: number;
    uniqueTokens: number;
    keywords: KeywordResult[];
    topNgrams?: NgramResult[];
    charCount: number;
    sentenceCount: number;
    rowCount: number;
    entities?: EntityResult[];
    topNouns?: NounVerbResult[];
    topVerbs?: NounVerbResult[];
    posDistribution?: PosDistributionItem[];
  };
  chartData: Array<{ name: string; value: number }>;
  summary: string | { totalWords?: number; uniqueWords?: number; analysisMethod?: string };
  nlpAnalysis?: NLPAnalysis;
}

interface KeywordAnalysisChartProps {
  data: KeywordAnalysisResult;
}

const COLORS = [
  'hsl(var(--chart-1))',
  'hsl(var(--chart-2))',
  'hsl(var(--chart-3))',
  'hsl(var(--chart-4))',
  'hsl(var(--chart-5))',
];

export function KeywordAnalysisChart({ data }: KeywordAnalysisChartProps) {
  if (!data || !data.result) return null;

  const { result, chartData, datasetName, columnName, summary, nlpAnalysis } = data;

  return (
    <Card className="mt-4" data-testid="card-keyword-analysis">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <CardTitle className="text-base flex items-center gap-2">
            <span>키워드 빈도 분석</span>
            <Badge variant="secondary" className="text-xs">
              {datasetName}
            </Badge>
          </CardTitle>
          <Badge variant="outline" className="text-xs">
            {columnName} 컬럼
          </Badge>
        </div>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
          <div className="p-2 bg-muted/50 rounded-lg text-center">
            <div className="text-lg font-semibold">{result.totalTokens.toLocaleString()}</div>
            <div className="text-xs text-muted-foreground">총 단어 수</div>
          </div>
          <div className="p-2 bg-muted/50 rounded-lg text-center">
            <div className="text-lg font-semibold">{result.uniqueTokens.toLocaleString()}</div>
            <div className="text-xs text-muted-foreground">고유 단어 수</div>
          </div>
          <div className="p-2 bg-muted/50 rounded-lg text-center">
            <div className="text-lg font-semibold">{result.rowCount?.toLocaleString() || '-'}</div>
            <div className="text-xs text-muted-foreground">분석 행 수</div>
          </div>
          <div className="p-2 bg-muted/50 rounded-lg text-center">
            <div className="text-lg font-semibold">{result.keywords.length}</div>
            <div className="text-xs text-muted-foreground">추출 키워드</div>
          </div>
        </div>

        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={chartData.slice(0, 15)}
              layout="vertical"
              margin={{ top: 5, right: 30, left: 80, bottom: 5 }}
            >
              <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
              <XAxis type="number" />
              <YAxis 
                dataKey="name" 
                type="category" 
                width={70}
                tick={{ fontSize: 12 }}
              />
              <Tooltip 
                formatter={(value: number) => [`${value}회`, '빈도']}
                labelFormatter={(label) => `키워드: ${label}`}
              />
              <Bar dataKey="value" radius={[0, 4, 4, 0]}>
                {chartData.slice(0, 15).map((_, index) => (
                  <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        {result.topNgrams && result.topNgrams.length > 0 && (
          <div className="mt-4">
            <h4 className="text-sm font-medium mb-2">주요 연어 (2-gram)</h4>
            <div className="flex flex-wrap gap-2">
              {result.topNgrams.slice(0, 8).map((ng, idx) => (
                <Badge 
                  key={idx} 
                  variant="outline" 
                  className="text-xs"
                  data-testid={`badge-ngram-${idx}`}
                >
                  {ng.ngram} ({ng.count})
                </Badge>
              ))}
            </div>
          </div>
        )}

        {/* NLP 분석 결과: 주요 명사 */}
        {(() => {
          const nouns = (result.topNouns || nlpAnalysis?.topNouns || []).filter((n: NounVerbResult) => n.noun);
          return nouns.length > 0 && (
            <div className="mt-4">
              <h4 className="text-sm font-medium mb-2">주요 명사</h4>
              <div className="flex flex-wrap gap-2">
                {nouns.slice(0, 10).map((n: NounVerbResult, idx: number) => (
                  <Badge 
                    key={idx} 
                    variant="secondary" 
                    className="text-xs"
                    data-testid={`badge-noun-${idx}`}
                  >
                    {n.noun} ({n.count})
                  </Badge>
                ))}
              </div>
            </div>
          );
        })()}

        {/* NLP 분석 결과: 주요 동사 */}
        {(() => {
          const verbs = (result.topVerbs || nlpAnalysis?.topVerbs || []).filter((v: NounVerbResult) => v.verb);
          return verbs.length > 0 && (
            <div className="mt-4">
              <h4 className="text-sm font-medium mb-2">주요 동사</h4>
              <div className="flex flex-wrap gap-2">
                {verbs.slice(0, 10).map((v: NounVerbResult, idx: number) => (
                  <Badge 
                    key={idx} 
                    variant="outline" 
                    className="text-xs"
                    data-testid={`badge-verb-${idx}`}
                  >
                    {v.verb} ({v.count})
                  </Badge>
                ))}
              </div>
            </div>
          );
        })()}

        {/* NLP 분석 결과: 개체명 인식 (NER) */}
        {(() => {
          const entities = (result.entities || nlpAnalysis?.entities || []).filter((e: EntityResult) => e.text && e.label);
          const labelMap: Record<string, string> = {
            PERSON: '인물', ORG: '조직', GPE: '지명', LOC: '장소',
            DATE: '날짜', TIME: '시간', MONEY: '금액', PRODUCT: '제품',
            PERCENT: '비율', QUANTITY: '수량', EVENT: '이벤트'
          };
          return entities.length > 0 && (
            <div className="mt-4">
              <h4 className="text-sm font-medium mb-2">인식된 개체명 (NER)</h4>
              <div className="flex flex-wrap gap-2">
                {entities.slice(0, 12).map((e: EntityResult, idx: number) => (
                  <Badge 
                    key={idx} 
                    variant="default" 
                    className="text-xs gap-1"
                    data-testid={`badge-entity-${idx}`}
                  >
                    {e.text}
                    <span className="opacity-70">({labelMap[e.label] || e.label})</span>
                  </Badge>
                ))}
              </div>
            </div>
          );
        })()}

        {/* NLP 분석 방법 표시 */}
        {typeof summary === 'object' && summary.analysisMethod && (
          <div className="mt-4 text-xs text-muted-foreground text-right">
            분석 엔진: {summary.analysisMethod === 'spaCy' ? 'Python spaCy NLP' : 'JavaScript'}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
