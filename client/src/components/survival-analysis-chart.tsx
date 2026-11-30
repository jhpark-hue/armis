import { useState, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  Cell,
} from "recharts";
import { Activity, TrendingDown, AlertTriangle, Users, Clock, Target } from "lucide-react";

interface SurvivalCurveData {
  time: number;
  survival?: number;
  survival_probability?: number;
  hazard?: number;
  density?: number;
  value?: number;
}

interface RiskAssessment {
  current_state: {
    time: number;
    survival_probability: number;
    hazard_rate: number;
    risk_level: string;
  };
  forecasts: Array<{
    days_ahead: number;
    event_probability: number;
    survival_probability: number;
    risk_level: string;
  }>;
  interpretation: string;
}

interface SurvivalAnalysisResult {
  type: string;
  parameters?: {
    beta_shape: number;
    eta_scale: number;
  };
  interpretation?: {
    hazard_type: string;
    characteristic_life: number;
    median_survival?: number;
    mean_survival?: number;
  };
  curves?: {
    survival: SurvivalCurveData[];
    hazard: SurvivalCurveData[];
    pdf: SurvivalCurveData[];
  };
  groups?: Record<string, {
    survival_curve: SurvivalCurveData[];
    median_survival: number | null;
    n_observations: number;
    n_events: number;
  }>;
  coefficients?: Array<{
    covariate: string;
    coef: number;
    exp_coef: number;
    p_value: number;
    significant: boolean;
  }>;
  model_fit?: {
    concordance_index?: number;
    log_likelihood?: number;
    aic?: number;
    n_observations: number;
    n_events: number;
  };
  risk_distribution?: Record<string, number>;
  risk_assessment?: RiskAssessment;
  quantiles?: Record<string, number>;
  summary?: {
    total_observations?: number;
    total_events?: number;
    censoring_rate?: number;
  };
}

interface SurvivalAnalysisChartProps {
  data: SurvivalAnalysisResult;
  title?: string;
}

const RISK_COLORS: Record<string, string> = {
  "Very Low": "hsl(var(--chart-1))",
  "Low": "hsl(var(--chart-2))",
  "Medium": "hsl(var(--chart-3))",
  "High": "hsl(var(--chart-4))",
  "Critical": "hsl(var(--destructive))",
};

const RISK_BADGE_VARIANTS: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  "Very Low": "outline",
  "Low": "secondary",
  "Medium": "default",
  "High": "destructive",
  "Critical": "destructive",
};

export function SurvivalAnalysisChart({ data, title }: SurvivalAnalysisChartProps) {
  const [activeTab, setActiveTab] = useState("survival");

  const chartTitle = useMemo(() => {
    if (title) return title;
    switch (data.type) {
      case "kaplan_meier":
        return "Kaplan-Meier Survival Analysis";
      case "cox_proportional_hazards":
        return "Cox Proportional Hazards Model";
      case "weibull_fit":
      case "weibull_fit_scipy":
        return "Weibull Time-to-Event Analysis";
      case "weibull_aft":
        return "Weibull Accelerated Failure Time Model";
      case "churn_risk_score":
        return "Customer Churn Risk Analysis";
      case "hazard_curves":
        return "Hazard Function Analysis";
      default:
        return "Survival Analysis";
    }
  }, [data.type, title]);

  const renderSurvivalCurve = () => {
    let curves: SurvivalCurveData[] = [];
    
    if (data.curves?.survival) {
      curves = data.curves.survival.map(d => ({
        time: d.time,
        survival: d.survival ?? d.value ?? 0
      }));
    } else if (data.groups) {
      const groupKeys = Object.keys(data.groups);
      if (groupKeys.length > 0) {
        const firstGroup = data.groups[groupKeys[0]];
        curves = firstGroup.survival_curve.map(d => ({
          time: d.time,
          survival: d.survival_probability ?? d.survival ?? 0
        }));
      }
    }

    if (curves.length === 0) return null;

    return (
      <ResponsiveContainer width="100%" height={300}>
        <AreaChart data={curves} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
          <XAxis 
            dataKey="time" 
            label={{ value: "Time (days)", position: "insideBottom", offset: -5 }}
            tick={{ fontSize: 12 }}
          />
          <YAxis 
            domain={[0, 1]}
            tickFormatter={(v) => `${(v * 100).toFixed(0)}%`}
            label={{ value: "Survival Probability", angle: -90, position: "insideLeft" }}
            tick={{ fontSize: 12 }}
          />
          <Tooltip 
            formatter={(value: number) => [`${(value * 100).toFixed(1)}%`, "Survival"]}
            labelFormatter={(label) => `Day ${label}`}
          />
          <Area 
            type="monotone" 
            dataKey="survival" 
            stroke="hsl(var(--primary))" 
            fill="hsl(var(--primary) / 0.2)"
            strokeWidth={2}
          />
        </AreaChart>
      </ResponsiveContainer>
    );
  };

  const renderHazardCurve = () => {
    let curves: SurvivalCurveData[] = [];
    
    if (data.curves?.hazard) {
      curves = data.curves.hazard.map(d => ({
        time: d.time,
        hazard: d.hazard ?? d.value ?? 0
      }));
    }

    if (curves.length === 0) return null;

    return (
      <ResponsiveContainer width="100%" height={300}>
        <LineChart data={curves} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
          <XAxis 
            dataKey="time" 
            label={{ value: "Time (days)", position: "insideBottom", offset: -5 }}
            tick={{ fontSize: 12 }}
          />
          <YAxis 
            label={{ value: "Hazard Rate", angle: -90, position: "insideLeft" }}
            tick={{ fontSize: 12 }}
          />
          <Tooltip 
            formatter={(value: number) => [value.toFixed(4), "Hazard Rate"]}
            labelFormatter={(label) => `Day ${label}`}
          />
          <Line 
            type="monotone" 
            dataKey="hazard" 
            stroke="hsl(var(--destructive))" 
            strokeWidth={2}
            dot={false}
          />
        </LineChart>
      </ResponsiveContainer>
    );
  };

  const renderPDFCurve = () => {
    let curves: SurvivalCurveData[] = [];
    
    if (data.curves?.pdf) {
      curves = data.curves.pdf.map(d => ({
        time: d.time,
        density: d.density ?? d.value ?? 0
      }));
    }

    if (curves.length === 0) return null;

    return (
      <ResponsiveContainer width="100%" height={300}>
        <AreaChart data={curves} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
          <XAxis 
            dataKey="time" 
            label={{ value: "Time (days)", position: "insideBottom", offset: -5 }}
            tick={{ fontSize: 12 }}
          />
          <YAxis 
            label={{ value: "Probability Density", angle: -90, position: "insideLeft" }}
            tick={{ fontSize: 12 }}
          />
          <Tooltip 
            formatter={(value: number) => [value.toFixed(4), "Density"]}
            labelFormatter={(label) => `Day ${label}`}
          />
          <Area 
            type="monotone" 
            dataKey="density" 
            stroke="hsl(var(--chart-2))" 
            fill="hsl(var(--chart-2) / 0.3)"
            strokeWidth={2}
          />
        </AreaChart>
      </ResponsiveContainer>
    );
  };

  const renderRiskDistribution = () => {
    if (!data.risk_distribution) return null;

    const chartData = Object.entries(data.risk_distribution).map(([category, count]) => ({
      category,
      count,
      fill: RISK_COLORS[category] || "hsl(var(--muted))"
    }));

    return (
      <ResponsiveContainer width="100%" height={300}>
        <BarChart data={chartData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
          <XAxis dataKey="category" tick={{ fontSize: 12 }} />
          <YAxis label={{ value: "Customers", angle: -90, position: "insideLeft" }} tick={{ fontSize: 12 }} />
          <Tooltip />
          <Bar dataKey="count" radius={[4, 4, 0, 0]}>
            {chartData.map((entry, index) => (
              <Cell key={`cell-${index}`} fill={entry.fill} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    );
  };

  const renderCoefficients = () => {
    if (!data.coefficients) return null;

    return (
      <div className="space-y-2" data-testid="survival-coefficients">
        {data.coefficients.map((coef, idx) => (
          <div 
            key={idx} 
            className="flex items-center justify-between p-2 rounded-md bg-muted/50"
          >
            <div className="flex items-center gap-2">
              <span className="font-medium">{coef.covariate}</span>
              {coef.significant && (
                <Badge variant="default" className="text-xs">Significant</Badge>
              )}
            </div>
            <div className="flex items-center gap-4 text-sm">
              <span>HR: {coef.exp_coef.toFixed(3)}</span>
              <span className="text-muted-foreground">p: {coef.p_value.toFixed(4)}</span>
            </div>
          </div>
        ))}
      </div>
    );
  };

  const renderParameters = () => {
    if (!data.parameters) return null;

    return (
      <div className="grid grid-cols-2 gap-4" data-testid="survival-parameters">
        <Card>
          <CardContent className="pt-4">
            <div className="flex items-center gap-2 mb-2">
              <Activity className="h-4 w-4 text-primary" />
              <span className="text-sm text-muted-foreground">Shape (Beta)</span>
            </div>
            <div className="text-2xl font-bold">{data.parameters.beta_shape.toFixed(3)}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <div className="flex items-center gap-2 mb-2">
              <Clock className="h-4 w-4 text-primary" />
              <span className="text-sm text-muted-foreground">Scale (Eta)</span>
            </div>
            <div className="text-2xl font-bold">{data.parameters.eta_scale.toFixed(2)}</div>
          </CardContent>
        </Card>
      </div>
    );
  };

  const renderInterpretation = () => {
    if (!data.interpretation) return null;

    return (
      <Card data-testid="survival-interpretation">
        <CardContent className="pt-4 space-y-3">
          <div className="flex items-center gap-2">
            <TrendingDown className="h-4 w-4" />
            <span className="font-medium">Hazard Pattern:</span>
            <span className="text-muted-foreground">{data.interpretation.hazard_type}</span>
          </div>
          {data.interpretation.median_survival && (
            <div className="flex items-center gap-2">
              <Target className="h-4 w-4" />
              <span className="font-medium">Median Survival:</span>
              <span>{data.interpretation.median_survival.toFixed(1)} days</span>
            </div>
          )}
          {data.interpretation.mean_survival && (
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4" />
              <span className="font-medium">Mean Survival:</span>
              <span>{data.interpretation.mean_survival.toFixed(1)} days</span>
            </div>
          )}
        </CardContent>
      </Card>
    );
  };

  const renderRiskAssessment = () => {
    if (!data.risk_assessment) return null;

    const { current_state, forecasts, interpretation } = data.risk_assessment;

    return (
      <div className="space-y-4" data-testid="survival-risk-assessment">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <AlertTriangle className="h-4 w-4" />
              Current Risk State
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-between mb-2">
              <span>Time: {current_state.time.toFixed(0)} days</span>
              <Badge variant={RISK_BADGE_VARIANTS[current_state.risk_level] || "default"}>
                {current_state.risk_level}
              </Badge>
            </div>
            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span>Survival Probability</span>
                <span>{(current_state.survival_probability * 100).toFixed(1)}%</span>
              </div>
              <Progress value={current_state.survival_probability * 100} />
            </div>
          </CardContent>
        </Card>

        <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
          {forecasts.map((forecast, idx) => (
            <Card key={idx} className="text-center">
              <CardContent className="pt-3 pb-3">
                <div className="text-xs text-muted-foreground mb-1">
                  +{forecast.days_ahead} days
                </div>
                <div className="text-lg font-bold">
                  {(forecast.event_probability * 100).toFixed(1)}%
                </div>
                <Badge 
                  variant={RISK_BADGE_VARIANTS[forecast.risk_level] || "default"}
                  className="text-xs mt-1"
                >
                  {forecast.risk_level}
                </Badge>
              </CardContent>
            </Card>
          ))}
        </div>

        <p className="text-sm text-muted-foreground">{interpretation}</p>
      </div>
    );
  };

  const renderQuantiles = () => {
    if (!data.quantiles) return null;

    return (
      <div className="grid grid-cols-4 gap-2" data-testid="survival-quantiles">
        {Object.entries(data.quantiles).map(([percentile, value]) => (
          <Card key={percentile} className="text-center">
            <CardContent className="pt-3 pb-3">
              <div className="text-xs text-muted-foreground mb-1">
                {percentile.replace("p", "")}th Percentile
              </div>
              <div className="text-lg font-bold">{value.toFixed(1)}</div>
              <div className="text-xs text-muted-foreground">days</div>
            </CardContent>
          </Card>
        ))}
      </div>
    );
  };

  const renderSummary = () => {
    const summary = data.summary || data.model_fit;
    if (!summary) return null;

    return (
      <div className="flex flex-wrap gap-4 text-sm" data-testid="survival-summary">
        {"n_observations" in summary && summary.n_observations && (
          <div className="flex items-center gap-1">
            <Users className="h-4 w-4 text-muted-foreground" />
            <span>{summary.n_observations.toLocaleString()} observations</span>
          </div>
        )}
        {"n_events" in summary && summary.n_events && (
          <div className="flex items-center gap-1">
            <Activity className="h-4 w-4 text-muted-foreground" />
            <span>{summary.n_events.toLocaleString()} events</span>
          </div>
        )}
        {data.model_fit?.concordance_index && (
          <div className="flex items-center gap-1">
            <Target className="h-4 w-4 text-muted-foreground" />
            <span>C-index: {data.model_fit.concordance_index.toFixed(3)}</span>
          </div>
        )}
      </div>
    );
  };

  return (
    <Card className="w-full" data-testid="survival-analysis-chart">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Activity className="h-5 w-5" />
          {chartTitle}
        </CardTitle>
        {renderSummary()}
      </CardHeader>
      <CardContent className="space-y-4">
        {renderParameters()}
        {renderInterpretation()}
        
        {(data.curves || data.groups) && (
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList className="grid w-full grid-cols-3">
              <TabsTrigger value="survival" data-testid="tab-survival">Survival</TabsTrigger>
              <TabsTrigger value="hazard" data-testid="tab-hazard">Hazard</TabsTrigger>
              <TabsTrigger value="pdf" data-testid="tab-pdf">PDF</TabsTrigger>
            </TabsList>
            <TabsContent value="survival" className="mt-4">
              {renderSurvivalCurve()}
            </TabsContent>
            <TabsContent value="hazard" className="mt-4">
              {renderHazardCurve()}
            </TabsContent>
            <TabsContent value="pdf" className="mt-4">
              {renderPDFCurve()}
            </TabsContent>
          </Tabs>
        )}

        {renderQuantiles()}
        {renderRiskDistribution()}
        {renderCoefficients()}
        {renderRiskAssessment()}
      </CardContent>
    </Card>
  );
}

export default SurvivalAnalysisChart;
