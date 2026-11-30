import { useState } from "react";
import {
  LineChart,
  Line,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  ReferenceLine,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TrendingUp, Activity, BarChart2 } from "lucide-react";

interface TimeseriesDecomposeProps {
  dates: string[];
  original: number[];
  trend: number[];
  seasonal: number[];
  residual: number[];
  period?: number;
  title: string;
}

interface TimeseriesForecastProps {
  historical: Array<{ date: string; value: number }>;
  forecast: Array<{ date: string; value: number }>;
  confidence: Array<{ date: string; lower: number; upper: number }> | null;
  model: string;
  title: string;
}

function formatDate(d: string): string {
  if (!d) return "";
  const s = String(d);
  if (s.length === 10) return s.slice(0, 7);
  return s.slice(0, 10);
}

function subsampleData<T>(arr: T[], maxPoints = 120): T[] {
  if (arr.length <= maxPoints) return arr;
  const step = Math.ceil(arr.length / maxPoints);
  return arr.filter((_, i) => i % step === 0);
}

export function TimeseriesDecomposeChart({
  dates, original, trend, seasonal, residual, period, title,
}: TimeseriesDecomposeProps) {
  const tabs = ["원본+추세", "계절성", "잔차"] as const;
  const [activeTab, setActiveTab] = useState<typeof tabs[number]>("원본+추세");

  const rawData = dates.map((d, i) => ({
    date: formatDate(d),
    original: original[i] ?? null,
    trend: trend[i] ?? null,
    seasonal: seasonal[i] ?? null,
    residual: residual[i] ?? null,
  }));
  const chartData = subsampleData(rawData);

  const formatValue = (v: number | null) =>
    v == null ? "N/A" : v.toLocaleString("ko-KR", { maximumFractionDigits: 2 });

  return (
    <Card className="mt-2">
      <CardHeader className="pb-2 flex flex-row items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-muted-foreground" />
          <CardTitle className="text-sm font-medium">{title}</CardTitle>
        </div>
        {period && (
          <Badge variant="secondary" data-testid="badge-stl-period">
            주기: {period}
          </Badge>
        )}
      </CardHeader>
      <CardContent className="pb-3">
        <div className="flex gap-1 mb-3 flex-wrap">
          {tabs.map((tab) => (
            <Button
              key={tab}
              size="sm"
              variant={activeTab === tab ? "default" : "ghost"}
              onClick={() => setActiveTab(tab)}
              data-testid={`button-stl-tab-${tab}`}
            >
              {tab}
            </Button>
          ))}
        </div>

        {activeTab === "원본+추세" && (
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={chartData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
              <XAxis dataKey="date" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
              <YAxis tick={{ fontSize: 10 }} width={50} tickFormatter={formatValue} />
              <Tooltip formatter={(v: any) => formatValue(v)} labelFormatter={(l) => `날짜: ${l}`} />
              <Legend iconSize={10} wrapperStyle={{ fontSize: 11 }} />
              <Line type="monotone" dataKey="original" name="원본" stroke="#94a3b8" dot={false} strokeWidth={1} />
              <Line type="monotone" dataKey="trend" name="추세" stroke="#6366f1" dot={false} strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>
        )}

        {activeTab === "계절성" && (
          <ResponsiveContainer width="100%" height={220}>
            <AreaChart data={chartData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
              <XAxis dataKey="date" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
              <YAxis tick={{ fontSize: 10 }} width={50} tickFormatter={formatValue} />
              <Tooltip formatter={(v: any) => formatValue(v)} labelFormatter={(l) => `날짜: ${l}`} />
              <Legend iconSize={10} wrapperStyle={{ fontSize: 11 }} />
              <ReferenceLine y={0} stroke="#e2e8f0" />
              <Area
                type="monotone"
                dataKey="seasonal"
                name="계절성"
                stroke="#10b981"
                fill="#10b98120"
                dot={false}
                strokeWidth={1.5}
              />
            </AreaChart>
          </ResponsiveContainer>
        )}

        {activeTab === "잔차" && (
          <ResponsiveContainer width="100%" height={220}>
            <AreaChart data={chartData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
              <XAxis dataKey="date" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
              <YAxis tick={{ fontSize: 10 }} width={50} tickFormatter={formatValue} />
              <Tooltip formatter={(v: any) => formatValue(v)} labelFormatter={(l) => `날짜: ${l}`} />
              <Legend iconSize={10} wrapperStyle={{ fontSize: 11 }} />
              <ReferenceLine y={0} stroke="#e2e8f0" />
              <Area
                type="monotone"
                dataKey="residual"
                name="잔차"
                stroke="#f59e0b"
                fill="#f59e0b20"
                dot={false}
                strokeWidth={1.5}
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </CardContent>
    </Card>
  );
}

export function TimeseriesForecastChart({
  historical, forecast, confidence, model, title,
}: TimeseriesForecastProps) {
  const histData = subsampleData(
    historical.map((h) => ({ date: formatDate(h.date), historical: h.value, forecast: null as number | null, lower: null as number | null, upper: null as number | null })),
    200
  );

  const fcData = forecast.map((f, i) => ({
    date: formatDate(f.date),
    historical: null as number | null,
    forecast: f.value,
    lower: confidence?.[i]?.lower ?? null,
    upper: confidence?.[i]?.upper ?? null,
  }));

  const chartData = [...histData, ...fcData];
  const splitIndex = histData.length;

  const formatValue = (v: number | null) =>
    v == null ? "N/A" : v.toLocaleString("ko-KR", { maximumFractionDigits: 2 });

  return (
    <Card className="mt-2">
      <CardHeader className="pb-2 flex flex-row items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <TrendingUp className="h-4 w-4 text-muted-foreground" />
          <CardTitle className="text-sm font-medium">{title}</CardTitle>
        </div>
        <Badge variant="secondary" data-testid="badge-forecast-model">{model}</Badge>
      </CardHeader>
      <CardContent className="pb-3">
        <div className="flex items-center gap-3 mb-2 text-xs text-muted-foreground">
          <span className="flex items-center gap-1">
            <span className="inline-block w-4 h-0.5 bg-slate-400"></span> 실제값
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block w-4 h-0.5 bg-violet-500"></span> 예측값
          </span>
          {confidence && (
            <span className="flex items-center gap-1">
              <span className="inline-block w-4 h-2 bg-violet-200 rounded-sm opacity-60"></span> 95% 신뢰구간
            </span>
          )}
        </div>
        <ResponsiveContainer width="100%" height={240}>
          <AreaChart data={chartData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
            <XAxis dataKey="date" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
            <YAxis tick={{ fontSize: 10 }} width={55} tickFormatter={formatValue} />
            <Tooltip
              formatter={(v: any, name: string) => [formatValue(v), name]}
              labelFormatter={(l) => `날짜: ${l}`}
            />
            {confidence && (
              <>
                <Area
                  type="monotone"
                  dataKey="upper"
                  name="신뢰구간 상한"
                  stroke="none"
                  fill="#8b5cf620"
                  dot={false}
                  activeDot={false}
                  legendType="none"
                />
                <Area
                  type="monotone"
                  dataKey="lower"
                  name="신뢰구간 하한"
                  stroke="none"
                  fill="#ffffff"
                  dot={false}
                  activeDot={false}
                  legendType="none"
                />
              </>
            )}
            <ReferenceLine x={chartData[splitIndex]?.date} stroke="#e2e8f0" strokeDasharray="4 4" label={{ value: "예측 시작", position: "top", fontSize: 10 }} />
            <Line type="monotone" dataKey="historical" name="실제값" stroke="#94a3b8" dot={false} strokeWidth={1.5} connectNulls={false} />
            <Line type="monotone" dataKey="forecast" name="예측값" stroke="#8b5cf6" dot={false} strokeWidth={2} strokeDasharray="5 3" connectNulls={false} />
          </AreaChart>
        </ResponsiveContainer>
        <p className="text-xs text-muted-foreground mt-1">
          예측값 {forecast.length}개 포인트 · 모델: {model}
        </p>
      </CardContent>
    </Card>
  );
}

export function TimeseriesBasicChart({
  data,
  title,
  dateKey,
  valueKey,
}: {
  data: Record<string, any>[];
  title: string;
  dateKey?: string;
  valueKey?: string;
}) {
  if (!data || data.length === 0) return null;
  const keys = Object.keys(data[0] || {});
  const dk = dateKey || keys.find((k) => /date|time|일자|날짜/i.test(k)) || keys[0];
  const vk = valueKey || keys.find((k) => k !== dk && typeof data[0]?.[k] === "number") || keys[1];

  const chartData = subsampleData(
    data.map((row) => ({ date: formatDate(String(row[dk] ?? "")), value: Number(row[vk]) || 0 })),
    200
  );

  return (
    <Card className="mt-2">
      <CardHeader className="pb-2 flex flex-row items-center gap-2">
        <BarChart2 className="h-4 w-4 text-muted-foreground" />
        <CardTitle className="text-sm font-medium">{title}</CardTitle>
      </CardHeader>
      <CardContent className="pb-3">
        <ResponsiveContainer width="100%" height={200}>
          <LineChart data={chartData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
            <XAxis dataKey="date" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
            <YAxis tick={{ fontSize: 10 }} width={55} />
            <Tooltip labelFormatter={(l) => `날짜: ${l}`} />
            <Line type="monotone" dataKey="value" name={vk} stroke="#6366f1" dot={false} strokeWidth={2} />
          </LineChart>
        </ResponsiveContainer>
      </CardContent>
    </Card>
  );
}
