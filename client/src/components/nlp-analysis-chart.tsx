import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell,
  PieChart, Pie, Legend, LineChart, Line,
} from "recharts";

// ─── 색상 팔레트 ─────────────────────────────────────────────────────────────
const CHART_COLORS = [
  "hsl(var(--chart-1))",
  "hsl(var(--chart-2))",
  "hsl(var(--chart-3))",
  "hsl(var(--chart-4))",
  "hsl(var(--chart-5))",
];
const POS_COLOR = "hsl(142 71% 45%)";
const NEG_COLOR = "hsl(0 84% 60%)";
const NEU_COLOR = "hsl(220 14% 60%)";

// ─── 타입 ──────────────────────────────────────────────────────────────────
interface NlpTextAnalysis {
  statistics?: { total_texts: number; total_words: number; unique_words: number };
  frequency?: { total_words: number; unique_words: number; top_words: { word: string; count: number; frequency: number }[] };
  keywords?: { keywords: { keyword: string; score: number }[] };
  sentiment?: {
    total_texts: number;
    sentiment_ratio: { positive: number; negative: number; neutral: number };
    positive_keywords: { keyword: string; count: number }[];
    negative_keywords: { keyword: string; count: number }[];
  };
  topic?: {
    total_texts: number;
    n_topics: number;
    topics: { topic_id: number; label: string; words: { word: string; weight: number }[]; doc_count: number; doc_ratio: number }[];
  };
  association?: {
    total_texts: number;
    window_size: number;
    associations: Record<string, { word: string; co_count: number; pmi: number }[]>;
  };
  trend?: {
    mode: "time_series" | "segment";
    period?: string;
    n_segments?: number;
    total_texts: number;
    keywords: string[];
    trend_data: Record<string, number | string>[];
  };
  entity?: {
    total_texts: number;
    keywords: { keyword: string; score: number }[];
    entities: Record<string, { label: string; items: { text: string; count: number }[] }>;
  };
  source?: string;
  column?: string;
}

interface NlpAnalysisChartProps {
  data: NlpTextAnalysis;
}

// ─── 단어 빈도 차트 ───────────────────────────────────────────────────────
function FrequencyChart({ data }: { data: NlpTextAnalysis["frequency"] }) {
  if (!data?.top_words?.length) return null;
  const chartData = data.top_words.slice(0, 15).map(w => ({ name: w.word, value: w.count }));
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={chartData} layout="vertical" margin={{ top: 4, right: 30, left: 70, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
          <XAxis type="number" tick={{ fontSize: 11 }} />
          <YAxis dataKey="name" type="category" width={65} tick={{ fontSize: 11 }} />
          <Tooltip formatter={(v: number) => [`${v}회`, "빈도"]} labelFormatter={l => `단어: ${l}`} />
          <Bar dataKey="value" radius={[0, 4, 4, 0]}>
            {chartData.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

// ─── TF-IDF 키워드 차트 ───────────────────────────────────────────────────
function TfidfChart({ data }: { data: NlpTextAnalysis["keywords"] }) {
  if (!data?.keywords?.length) return null;
  const chartData = data.keywords.slice(0, 12).map(k => ({ name: k.keyword, value: k.score }));
  return (
    <div className="h-56">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={chartData} layout="vertical" margin={{ top: 4, right: 60, left: 70, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
          <XAxis type="number" tick={{ fontSize: 11 }} tickFormatter={v => v.toFixed(3)} />
          <YAxis dataKey="name" type="category" width={65} tick={{ fontSize: 11 }} />
          <Tooltip formatter={(v: number) => [v.toFixed(4), "TF-IDF 점수"]} />
          <Bar dataKey="value" fill={CHART_COLORS[1]} radius={[0, 4, 4, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

// ─── 감성 분석 차트 ───────────────────────────────────────────────────────
function SentimentChart({ data }: { data: NlpTextAnalysis["sentiment"] }) {
  if (!data) return null;
  const ratio = data.sentiment_ratio;
  const pieData = [
    { name: "긍정", value: ratio.positive, fill: POS_COLOR },
    { name: "부정", value: ratio.negative, fill: NEG_COLOR },
    { name: "중립", value: ratio.neutral, fill: NEU_COLOR },
  ].filter(d => d.value > 0);

  const posData = data.positive_keywords.slice(0, 10).map(k => ({ name: k.keyword, value: k.count }));
  const negData = data.negative_keywords.slice(0, 10).map(k => ({ name: k.keyword, value: k.count }));

  return (
    <div className="space-y-4">
      {/* 감성 비율 파이 차트 */}
      <div className="flex flex-col sm:flex-row items-center gap-4">
        <div className="h-44 w-full sm:w-1/2">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={pieData} cx="50%" cy="50%" outerRadius={70} dataKey="value" label={({ name, value }) => `${name} ${value}%`} labelLine={false}>
                {pieData.map((entry, i) => <Cell key={i} fill={entry.fill} />)}
              </Pie>
              <Tooltip formatter={(v: number) => [`${v}%`, "비율"]} />
            </PieChart>
          </ResponsiveContainer>
        </div>
        <div className="grid grid-cols-3 gap-3 flex-1 w-full">
          {[
            { label: "긍정", value: ratio.positive, color: POS_COLOR },
            { label: "부정", value: ratio.negative, color: NEG_COLOR },
            { label: "중립", value: ratio.neutral, color: NEU_COLOR },
          ].map(item => (
            <div key={item.label} className="p-3 bg-muted/50 rounded-lg text-center">
              <div className="text-2xl font-bold" style={{ color: item.color }}>{item.value}%</div>
              <div className="text-xs text-muted-foreground mt-1">{item.label}</div>
            </div>
          ))}
        </div>
      </div>

      {/* 긍정/부정 키워드 나란히 */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {posData.length > 0 && (
          <div>
            <p className="text-xs font-medium mb-1" style={{ color: POS_COLOR }}>긍정 키워드</p>
            <div className="h-36">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={posData} layout="vertical" margin={{ top: 2, right: 20, left: 55, bottom: 2 }}>
                  <XAxis type="number" tick={{ fontSize: 10 }} />
                  <YAxis dataKey="name" type="category" width={50} tick={{ fontSize: 10 }} />
                  <Tooltip formatter={(v: number) => [`${v}회`, "빈도"]} />
                  <Bar dataKey="value" fill={POS_COLOR} radius={[0, 3, 3, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
        {negData.length > 0 && (
          <div>
            <p className="text-xs font-medium mb-1" style={{ color: NEG_COLOR }}>부정 키워드</p>
            <div className="h-36">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={negData} layout="vertical" margin={{ top: 2, right: 20, left: 55, bottom: 2 }}>
                  <XAxis type="number" tick={{ fontSize: 10 }} />
                  <YAxis dataKey="name" type="category" width={50} tick={{ fontSize: 10 }} />
                  <Tooltip formatter={(v: number) => [`${v}회`, "빈도"]} />
                  <Bar dataKey="value" fill={NEG_COLOR} radius={[0, 3, 3, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── 토픽 차트 ────────────────────────────────────────────────────────────
function TopicChart({ data }: { data: NlpTextAnalysis["topic"] }) {
  if (!data?.topics?.length) return null;
  const [activeTopic, setActiveTopic] = useState(0);

  const docRatioData = data.topics.map(t => ({
    name: t.label,
    value: t.doc_ratio,
    count: t.doc_count,
  }));

  const activeWords = (data.topics[activeTopic]?.words || [])
    .slice(0, 8)
    .map(w => ({ name: w.word, value: Math.round(w.weight * 1000) / 1000 }));

  return (
    <div className="space-y-4">
      {/* 토픽별 문서 비율 */}
      <div className="h-36">
        <p className="text-xs text-muted-foreground mb-1">토픽별 문서 점유율</p>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={docRatioData} margin={{ top: 2, right: 20, left: 0, bottom: 2 }}>
            <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
            <XAxis dataKey="name" tick={{ fontSize: 11 }} />
            <YAxis tick={{ fontSize: 11 }} unit="%" />
            <Tooltip formatter={(v: number, _: string, props: any) => [`${v}% (${props.payload.count}건)`, "점유율"]} />
            <Bar dataKey="value" radius={[4, 4, 0, 0]}>
              {docRatioData.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* 토픽 선택 + 대표 단어 */}
      <div>
        <p className="text-xs text-muted-foreground mb-2">토픽별 대표 단어 (클릭하여 선택)</p>
        <div className="flex flex-wrap gap-2 mb-3">
          {data.topics.map((t, i) => (
            <button
              key={i}
              onClick={() => setActiveTopic(i)}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                activeTopic === i
                  ? "text-primary-foreground"
                  : "bg-muted text-muted-foreground hover:bg-muted/80"
              }`}
              style={activeTopic === i ? { backgroundColor: CHART_COLORS[i % CHART_COLORS.length] } : {}}
              data-testid={`button-topic-${i}`}
            >
              {t.label} ({t.doc_ratio}%)
            </button>
          ))}
        </div>
        <div className="h-44">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={activeWords} layout="vertical" margin={{ top: 2, right: 50, left: 65, bottom: 2 }}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
              <XAxis type="number" tick={{ fontSize: 10 }} />
              <YAxis dataKey="name" type="category" width={60} tick={{ fontSize: 11 }} />
              <Tooltip formatter={(v: number) => [v.toFixed(4), "가중치"]} />
              <Bar dataKey="value" fill={CHART_COLORS[activeTopic % CHART_COLORS.length]} radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}

// ─── 연관어 차트 ──────────────────────────────────────────────────────────
function AssociationChart({ data }: { data: NlpTextAnalysis["association"] }) {
  if (!data?.associations) return null;
  const words = Object.keys(data.associations);
  if (!words.length) return null;

  const [activeWord, setActiveWord] = useState(words[0]);
  const assocData = (data.associations[activeWord] || [])
    .slice(0, 10)
    .map(a => ({ name: a.word, value: a.co_count, pmi: a.pmi }));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {words.map(word => (
          <button
            key={word}
            onClick={() => setActiveWord(word)}
            className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
              activeWord === word
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground hover:bg-muted/80"
            }`}
            data-testid={`button-assoc-${word}`}
          >
            "{word}"
          </button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">윈도우 크기: ±{data.window_size} 단어</p>
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={assocData} layout="vertical" margin={{ top: 2, right: 60, left: 70, bottom: 2 }}>
            <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
            <XAxis type="number" tick={{ fontSize: 11 }} />
            <YAxis dataKey="name" type="category" width={65} tick={{ fontSize: 11 }} />
            <Tooltip
              formatter={(v: number, name: string, props: any) =>
                name === "value"
                  ? [`${v}회 (PMI: ${props.payload.pmi})`, "공기 빈도"]
                  : [v, name]
              }
            />
            <Bar dataKey="value" fill={CHART_COLORS[2]} radius={[0, 4, 4, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

// ─── 트렌드 차트 ──────────────────────────────────────────────────────────
function TrendChart({ data }: { data: NlpTextAnalysis["trend"] }) {
  if (!data?.trend_data?.length || !data.keywords?.length) return null;
  const topKw = data.keywords.slice(0, 6);

  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        {data.mode === "time_series" ? `시계열 모드 (${data.period}별)` : `구간 분석 모드 (${data.n_segments}개 구간)`}
        &nbsp;· 총 {data.total_texts?.toLocaleString()}건
      </p>
      <div className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data.trend_data} margin={{ top: 4, right: 20, left: 0, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
            <XAxis dataKey="period" tick={{ fontSize: 10 }} />
            <YAxis tick={{ fontSize: 11 }} />
            <Tooltip />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            {topKw.map((kw, i) => (
              <Line
                key={kw}
                type="monotone"
                dataKey={kw}
                stroke={CHART_COLORS[i % CHART_COLORS.length]}
                strokeWidth={2}
                dot={{ r: 3 }}
                activeDot={{ r: 5 }}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

// ─── 엔티티 차트 ──────────────────────────────────────────────────────────
function EntityChart({ data }: { data: NlpTextAnalysis["entity"] }) {
  if (!data?.entities) return null;
  const entries = Object.entries(data.entities).filter(([, v]) => v.items?.length);
  if (!entries.length) return null;

  const ENTITY_COLORS: Record<string, string> = {
    DATE: CHART_COLORS[0],
    ORGANIZATION: CHART_COLORS[1],
    LOCATION: CHART_COLORS[2],
    NUMBER: CHART_COLORS[3],
    PERSON: CHART_COLORS[4],
  };

  return (
    <div className="space-y-4">
      {/* TF-IDF 키워드 */}
      {data.keywords?.length > 0 && (
        <div>
          <p className="text-xs font-medium text-muted-foreground mb-2">TF-IDF 핵심 키워드</p>
          <div className="flex flex-wrap gap-2">
            {data.keywords.slice(0, 15).map((kw, i) => (
              <Badge
                key={i}
                variant="secondary"
                className="text-xs gap-1"
                data-testid={`badge-tfidf-${i}`}
              >
                {kw.keyword}
                <span className="opacity-60 font-normal">{kw.score.toFixed(3)}</span>
              </Badge>
            ))}
          </div>
        </div>
      )}

      {/* 엔티티 타입별 */}
      {entries.map(([etype, edata]) => {
        const barData = edata.items.slice(0, 8).map(i => ({ name: i.text, value: i.count }));
        return (
          <div key={etype}>
            <p className="text-xs font-medium mb-2">
              <span
                className="inline-block w-2 h-2 rounded-full mr-1"
                style={{ backgroundColor: ENTITY_COLORS[etype] || CHART_COLORS[0] }}
              />
              {edata.label}
            </p>
            <div className="h-28">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={barData} layout="vertical" margin={{ top: 2, right: 30, left: 80, bottom: 2 }}>
                  <XAxis type="number" tick={{ fontSize: 10 }} />
                  <YAxis dataKey="name" type="category" width={75} tick={{ fontSize: 10 }} />
                  <Tooltip formatter={(v: number) => [`${v}회`, "언급"]} />
                  <Bar dataKey="value" fill={ENTITY_COLORS[etype] || CHART_COLORS[0]} radius={[0, 3, 3, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ─── 메인 컴포넌트 ────────────────────────────────────────────────────────
export function NlpAnalysisChart({ data }: NlpAnalysisChartProps) {
  if (!data) return null;

  const { statistics, frequency, keywords, sentiment, topic, association, trend, entity, column, source } = data;

  // 어떤 탭을 보여줄지 결정
  const hasSentiment = !!sentiment;
  const hasTopic = !!topic?.topics?.length;
  const hasAssoc = !!(association?.associations && Object.keys(association.associations).length);
  const hasTrend = !!(trend?.trend_data?.length);
  const hasEntity = !!(entity?.entities && Object.entries(entity.entities).some(([, v]) => v.items?.length));
  const hasFrequency = !!(frequency?.top_words?.length);
  const hasKeywords = !!(keywords?.keywords?.length);

  // 첫 번째 유효 탭
  const firstTab = hasSentiment ? "sentiment"
    : hasTopic ? "topic"
    : hasAssoc ? "association"
    : hasTrend ? "trend"
    : hasEntity ? "entity"
    : "frequency";

  const statsInfo = statistics || frequency;
  const colLabel = column ? ` · ${column} 컬럼` : "";
  const srcLabel = source?.startsWith("dataset:")
    ? source.split(":")[1]
    : source === "rag" ? "지식문서" : "";

  return (
    <Card className="mt-4" data-testid="card-nlp-analysis">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            자연어 NLP 분석 결과
            {srcLabel && <Badge variant="secondary" className="text-xs">{srcLabel}</Badge>}
          </CardTitle>
          {colLabel && <Badge variant="outline" className="text-xs">{column} 컬럼</Badge>}
        </div>
        {/* 요약 통계 */}
        {statsInfo && (
          <div className="flex flex-wrap gap-3 mt-2">
            {[
              { label: "분석 텍스트", value: statistics?.total_texts ?? frequency?.total_words },
              { label: "총 단어", value: statistics?.total_words ?? frequency?.total_words },
              { label: "고유 단어", value: statistics?.unique_words ?? frequency?.unique_words },
            ].map(({ label, value }) =>
              value !== undefined ? (
                <div key={label} className="text-center px-3 py-1 bg-muted/40 rounded-md">
                  <div className="text-sm font-semibold">{value.toLocaleString()}</div>
                  <div className="text-xs text-muted-foreground">{label}</div>
                </div>
              ) : null
            )}
          </div>
        )}
      </CardHeader>

      <CardContent>
        <Tabs defaultValue={firstTab}>
          <TabsList className="flex-wrap h-auto gap-1 mb-3">
            {hasFrequency && (
              <TabsTrigger value="frequency" className="text-xs" data-testid="tab-frequency">빈도 분석</TabsTrigger>
            )}
            {hasKeywords && (
              <TabsTrigger value="tfidf" className="text-xs" data-testid="tab-tfidf">TF-IDF</TabsTrigger>
            )}
            {hasSentiment && (
              <TabsTrigger value="sentiment" className="text-xs" data-testid="tab-sentiment">감성 분석</TabsTrigger>
            )}
            {hasTopic && (
              <TabsTrigger value="topic" className="text-xs" data-testid="tab-topic">토픽 모델링</TabsTrigger>
            )}
            {hasAssoc && (
              <TabsTrigger value="association" className="text-xs" data-testid="tab-association">연관어</TabsTrigger>
            )}
            {hasTrend && (
              <TabsTrigger value="trend" className="text-xs" data-testid="tab-trend">트렌드</TabsTrigger>
            )}
            {hasEntity && (
              <TabsTrigger value="entity" className="text-xs" data-testid="tab-entity">엔티티(NER)</TabsTrigger>
            )}
          </TabsList>

          {hasFrequency && (
            <TabsContent value="frequency">
              <FrequencyChart data={frequency} />
            </TabsContent>
          )}
          {hasKeywords && (
            <TabsContent value="tfidf">
              <TfidfChart data={keywords} />
            </TabsContent>
          )}
          {hasSentiment && (
            <TabsContent value="sentiment">
              <SentimentChart data={sentiment} />
            </TabsContent>
          )}
          {hasTopic && (
            <TabsContent value="topic">
              <TopicChart data={topic} />
            </TabsContent>
          )}
          {hasAssoc && (
            <TabsContent value="association">
              <AssociationChart data={association} />
            </TabsContent>
          )}
          {hasTrend && (
            <TabsContent value="trend">
              <TrendChart data={trend} />
            </TabsContent>
          )}
          {hasEntity && (
            <TabsContent value="entity">
              <EntityChart data={entity} />
            </TabsContent>
          )}
        </Tabs>
      </CardContent>
    </Card>
  );
}
