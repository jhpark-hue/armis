import { useEffect, useRef, useState } from "react";
import { Download, BarChart3, LineChart, CircleDot, PieChart, X, Minimize2, Maximize2, AreaChart, BarChart2, BoxSelect, Grid3x3, TreePine, SunDim, Sparkles, Info, TrendingUp, GitCompare, Candy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useQuery } from "@tanstack/react-query";
import * as d3 from "d3";

interface DataPoint {
  label: string;
  value: number;
  values?: number[];
}

interface DataVisualizationProps {
  title: string;
  data: DataPoint[];
  type: "bar" | "line" | "scatter" | "pie" | "area" | "histogram" | "boxplot" | "heatmap" | "treemap" | "sunburst" | "waterfall" | "dumbbell" | "lollipop";
  onClose?: () => void;
  datasetId?: string;
  enableAIRecommendation?: boolean;
}

type ChartType = "bar" | "line" | "scatter" | "pie" | "area" | "histogram" | "boxplot" | "heatmap" | "treemap" | "sunburst" | "waterfall" | "dumbbell" | "lollipop";

export function DataVisualization({ 
  title, 
  data, 
  type: initialType, 
  onClose, 
  datasetId,
  enableAIRecommendation = false 
}: DataVisualizationProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [chartType, setChartType] = useState<ChartType>(initialType);
  const [isMinimized, setIsMinimized] = useState(false);

  // AI 기반 차트 추천
  const { data: recommendation, isLoading: isLoadingRecommendation, error: recommendationError } = useQuery<{
    success: boolean;
    recommendation: {
      chartType: ChartType;
      confidence: number;
      reason: string;
      suitableFor: string[];
      alternatives: Array<{ chartType: ChartType; reason: string }>;
    };
    analysis: {
      numericColumns: string[];
      categoricalColumns: string[];
      datetimeColumns: string[];
      rowCount: number;
      hasTimeSeriesPattern: boolean;
      hasHierarchicalData: boolean;
    };
  }>({
    queryKey: ["/api/recommend-chart", datasetId],
    enabled: enableAIRecommendation && !!datasetId,
    queryFn: async () => {
      const response = await fetch("/api/recommend-chart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ datasetId, useAI: false }), // 규칙 기반 추천 (AI는 선택적)
      });
      if (!response.ok) {
        throw new Error("Failed to fetch chart recommendation");
      }
      return response.json();
    },
    staleTime: 5 * 60 * 1000, // 5분 동안 캐시
  });

  const downloadChart = () => {
    if (!svgRef.current) return;

    const svgData = new XMLSerializer().serializeToString(svgRef.current);
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    const img = new Image();

    canvas.width = 700;
    canvas.height = 400;

    img.onload = () => {
      ctx?.drawImage(img, 0, 0);
      const link = document.createElement("a");
      link.download = `${title.replace(/\s+/g, '_')}.png`;
      link.href = canvas.toDataURL();
      link.click();
    };

    img.src = "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(svgData)));
  };

  useEffect(() => {
    if (!svgRef.current || !data.length) return;

    const svg = d3.select(svgRef.current);
    svg.selectAll("*").remove();

    const margin = { top: 20, right: 30, bottom: 60, left: 60 };
    const width = 700 - margin.left - margin.right;
    const height = 400 - margin.top - margin.bottom;

    const g = svg
      .append("g")
      .attr("transform", `translate(${margin.left},${margin.top})`);

    if (chartType === "bar") {
      const x = d3
        .scaleBand()
        .domain(data.map((d) => d.label))
        .range([0, width])
        .padding(0.2);

      const y = d3
        .scaleLinear()
        .domain([0, d3.max(data, (d) => d.value) || 0])
        .nice()
        .range([height, 0]);

      g.selectAll(".bar")
        .data(data)
        .enter()
        .append("rect")
        .attr("class", "bar")
        .attr("x", (d) => x(d.label) || 0)
        .attr("y", (d) => y(d.value))
        .attr("width", x.bandwidth())
        .attr("height", (d) => height - y(d.value))
        .attr("fill", "hsl(var(--primary))")
        .attr("rx", 4);

      g.append("g")
        .attr("transform", `translate(0,${height})`)
        .call(d3.axisBottom(x).tickValues(x.domain().filter((_, index) => index % Math.ceil(data.length / 12) === 0)))
        .selectAll("text")
        .attr("transform", "rotate(-45)")
        .style("text-anchor", "end")
        .attr("fill", "hsl(var(--muted-foreground))");

      g.append("g")
        .call(d3.axisLeft(y))
        .selectAll("text")
        .attr("fill", "hsl(var(--muted-foreground))");

      g.selectAll(".domain, .tick line")
        .attr("stroke", "hsl(var(--border))");

    } else if (chartType === "line") {
      const x = d3
        .scaleBand()
        .domain(data.map((d) => d.label))
        .range([0, width])
        .padding(0.1);

      const y = d3
        .scaleLinear()
        .domain([0, d3.max(data, (d) => d.value) || 0])
        .nice()
        .range([height, 0]);

      const line = d3
        .line<DataPoint>()
        .x((d) => (x(d.label) || 0) + x.bandwidth() / 2)
        .y((d) => y(d.value))
        .curve(d3.curveMonotoneX);

      g.append("path")
        .datum(data)
        .attr("fill", "none")
        .attr("stroke", "hsl(var(--primary))")
        .attr("stroke-width", 3)
        .attr("d", line);

      g.selectAll(".dot")
        .data(data)
        .enter()
        .append("circle")
        .attr("cx", (d) => (x(d.label) || 0) + x.bandwidth() / 2)
        .attr("cy", (d) => y(d.value))
        .attr("r", 5)
        .attr("fill", "hsl(var(--primary))")
        .attr("stroke", "hsl(var(--background))")
        .attr("stroke-width", 2);

      g.append("g")
        .attr("transform", `translate(0,${height})`)
        .call(d3.axisBottom(x).tickValues(x.domain().filter((_, index) => index % Math.ceil(data.length / 12) === 0)))
        .selectAll("text")
        .attr("transform", "rotate(-45)")
        .style("text-anchor", "end")
        .attr("fill", "hsl(var(--muted-foreground))");

      g.append("g")
        .call(d3.axisLeft(y))
        .selectAll("text")
        .attr("fill", "hsl(var(--muted-foreground))");

      g.selectAll(".domain, .tick line")
        .attr("stroke", "hsl(var(--border))");

    } else if (chartType === "scatter") {
      const x = d3
        .scaleLinear()
        .domain([0, data.length - 1])
        .range([0, width]);

      const y = d3
        .scaleLinear()
        .domain([0, d3.max(data, (d) => d.value) || 0])
        .nice()
        .range([height, 0]);

      g.selectAll(".dot")
        .data(data)
        .enter()
        .append("circle")
        .attr("cx", (d, i) => x(i))
        .attr("cy", (d) => y(d.value))
        .attr("r", 6)
        .attr("fill", "hsl(var(--primary))")
        .attr("fill-opacity", 0.7)
        .attr("stroke", "hsl(var(--primary))")
        .attr("stroke-width", 2);

      g.selectAll(".label")
        .data(data)
        .enter()
        .append("text")
        .attr("x", (d, i) => x(i))
        .attr("y", (d) => y(d.value) - 12)
        .attr("text-anchor", "middle")
        .attr("font-size", "10px")
        .attr("fill", "hsl(var(--muted-foreground))")
        .text((d) => d.label);

      g.append("g")
        .attr("transform", `translate(0,${height})`)
        .call(d3.axisBottom(x).ticks(data.length))
        .selectAll("text")
        .attr("fill", "hsl(var(--muted-foreground))");

      g.append("g")
        .call(d3.axisLeft(y))
        .selectAll("text")
        .attr("fill", "hsl(var(--muted-foreground))");

      g.selectAll(".domain, .tick line")
        .attr("stroke", "hsl(var(--border))");
    
    } else if (chartType === "pie") {
      const radius = Math.min(width, height) / 2;
      
      const pie = d3.pie<DataPoint>()
        .value(d => d.value)
        .sort(null);
      
      const arc = d3.arc<d3.PieArcDatum<DataPoint>>()
        .innerRadius(0)
        .outerRadius(radius);
      
      const labelArc = d3.arc<d3.PieArcDatum<DataPoint>>()
        .innerRadius(radius * 0.6)
        .outerRadius(radius * 0.6);
      
      const color = d3.scaleOrdinal<string>()
        .domain(data.map(d => d.label))
        .range(d3.schemeSet2);
      
      const pieGroup = g.append("g")
        .attr("transform", `translate(${width / 2},${height / 2})`);
      
      const arcs = pieGroup.selectAll(".arc")
        .data(pie(data))
        .enter()
        .append("g")
        .attr("class", "arc");
      
      arcs.append("path")
        .attr("d", arc)
        .attr("fill", d => color(d.data.label))
        .attr("stroke", "hsl(var(--background))")
        .attr("stroke-width", 2)
        .style("opacity", 0.8);
      
      arcs.append("text")
        .attr("transform", d => `translate(${labelArc.centroid(d)})`)
        .attr("text-anchor", "middle")
        .attr("font-size", "12px")
        .attr("fill", "hsl(var(--foreground))")
        .attr("font-weight", "500")
        .text(d => {
          const percent = ((d.endAngle - d.startAngle) / (2 * Math.PI) * 100).toFixed(1);
          return `${d.data.label}\n${percent}%`;
        })
        .each(function(d) {
          const text = d3.select(this);
          const lines = text.text().split('\n');
          text.text('');
          
          lines.forEach((line, i) => {
            text.append('tspan')
              .attr('x', 0)
              .attr('dy', i === 0 ? '-0.3em' : '1.2em')
              .text(line);
          });
        });
      
      // 범례 추가
      const legend = g.append("g")
        .attr("transform", `translate(${width - 100}, 20)`);
      
      const legendItems = legend.selectAll(".legend-item")
        .data(data)
        .enter()
        .append("g")
        .attr("class", "legend-item")
        .attr("transform", (d, i) => `translate(0, ${i * 25})`);
      
      legendItems.append("rect")
        .attr("width", 18)
        .attr("height", 18)
        .attr("rx", 3)
        .attr("fill", d => color(d.label));
      
      legendItems.append("text")
        .attr("x", 24)
        .attr("y", 9)
        .attr("dy", "0.35em")
        .attr("font-size", "12px")
        .attr("fill", "hsl(var(--foreground))")
        .text(d => d.label);
    
    } else if (chartType === "area") {
      // Area Chart (영역 차트)
      const x = d3
        .scaleBand()
        .domain(data.map((d) => d.label))
        .range([0, width])
        .padding(0.1);

      const y = d3
        .scaleLinear()
        .domain([0, d3.max(data, (d) => d.value) || 0])
        .nice()
        .range([height, 0]);

      const area = d3
        .area<DataPoint>()
        .x((d) => (x(d.label) || 0) + x.bandwidth() / 2)
        .y0(height)
        .y1((d) => y(d.value))
        .curve(d3.curveMonotoneX);

      const line = d3
        .line<DataPoint>()
        .x((d) => (x(d.label) || 0) + x.bandwidth() / 2)
        .y((d) => y(d.value))
        .curve(d3.curveMonotoneX);

      g.append("path")
        .datum(data)
        .attr("fill", "hsl(var(--primary))")
        .attr("fill-opacity", 0.3)
        .attr("d", area);

      g.append("path")
        .datum(data)
        .attr("fill", "none")
        .attr("stroke", "hsl(var(--primary))")
        .attr("stroke-width", 2)
        .attr("d", line);

      g.selectAll(".dot")
        .data(data)
        .enter()
        .append("circle")
        .attr("cx", (d) => (x(d.label) || 0) + x.bandwidth() / 2)
        .attr("cy", (d) => y(d.value))
        .attr("r", 4)
        .attr("fill", "hsl(var(--primary))")
        .attr("stroke", "hsl(var(--background))")
        .attr("stroke-width", 2);

      g.append("g")
        .attr("transform", `translate(0,${height})`)
        .call(d3.axisBottom(x))
        .selectAll("text")
        .attr("transform", "rotate(-45)")
        .style("text-anchor", "end")
        .attr("fill", "hsl(var(--muted-foreground))");

      g.append("g")
        .call(d3.axisLeft(y))
        .selectAll("text")
        .attr("fill", "hsl(var(--muted-foreground))");

      g.selectAll(".domain, .tick line")
        .attr("stroke", "hsl(var(--border))");

    } else if (chartType === "histogram") {
      // Histogram (히스토그램 - 분포)
      const values = data.map(d => d.value);
      const minVal = d3.min(values) || 0;
      const maxVal = d3.max(values) || 0;
      const range = maxVal - minVal;
      
      // 모든 값이 동일한 경우 단일 빈 사용
      const step = range === 0 ? 1 : range / 10;
      const thresholds = d3.range(minVal, maxVal + step, step);
      
      const bins = d3.bin()
        .domain([minVal, maxVal])
        .thresholds(thresholds)(values);

      const x = d3
        .scaleLinear()
        .domain([bins[0].x0 || 0, bins[bins.length - 1].x1 || 0])
        .range([0, width]);

      const y = d3
        .scaleLinear()
        .domain([0, d3.max(bins, d => d.length) || 0])
        .nice()
        .range([height, 0]);

      g.selectAll(".bar")
        .data(bins)
        .enter()
        .append("rect")
        .attr("class", "bar")
        .attr("x", d => x(d.x0 || 0))
        .attr("y", d => y(d.length))
        .attr("width", d => Math.max(0, x(d.x1 || 0) - x(d.x0 || 0) - 1))
        .attr("height", d => height - y(d.length))
        .attr("fill", "hsl(var(--primary))")
        .attr("fill-opacity", 0.7)
        .attr("rx", 2);

      g.append("g")
        .attr("transform", `translate(0,${height})`)
        .call(d3.axisBottom(x).ticks(10))
        .selectAll("text")
        .attr("fill", "hsl(var(--muted-foreground))");

      g.append("g")
        .call(d3.axisLeft(y))
        .selectAll("text")
        .attr("fill", "hsl(var(--muted-foreground))");

      g.selectAll(".domain, .tick line")
        .attr("stroke", "hsl(var(--border))");

    } else if (chartType === "boxplot") {
      // Box Plot (박스플롯 - 통계적 분포)
      const values = data.map(d => d.value).sort(d3.ascending);
      const q1 = d3.quantile(values, 0.25) || 0;
      const median = d3.quantile(values, 0.5) || 0;
      const q3 = d3.quantile(values, 0.75) || 0;
      const iqr = q3 - q1;
      const min = Math.max(d3.min(values) || 0, q1 - 1.5 * iqr);
      const max = Math.min(d3.max(values) || 0, q3 + 1.5 * iqr);

      const y = d3
        .scaleLinear()
        .domain([min - (max - min) * 0.1, max + (max - min) * 0.1])
        .range([height, 0]);

      const boxWidth = width / 3;
      const boxX = width / 2 - boxWidth / 2;

      // Whiskers
      g.append("line")
        .attr("x1", width / 2)
        .attr("x2", width / 2)
        .attr("y1", y(min))
        .attr("y2", y(q1))
        .attr("stroke", "hsl(var(--foreground))")
        .attr("stroke-width", 2);

      g.append("line")
        .attr("x1", width / 2)
        .attr("x2", width / 2)
        .attr("y1", y(max))
        .attr("y2", y(q3))
        .attr("stroke", "hsl(var(--foreground))")
        .attr("stroke-width", 2);

      // Min/Max lines
      g.append("line")
        .attr("x1", boxX)
        .attr("x2", boxX + boxWidth)
        .attr("y1", y(min))
        .attr("y2", y(min))
        .attr("stroke", "hsl(var(--foreground))")
        .attr("stroke-width", 2);

      g.append("line")
        .attr("x1", boxX)
        .attr("x2", boxX + boxWidth)
        .attr("y1", y(max))
        .attr("y2", y(max))
        .attr("stroke", "hsl(var(--foreground))")
        .attr("stroke-width", 2);

      // Box
      g.append("rect")
        .attr("x", boxX)
        .attr("y", y(q3))
        .attr("width", boxWidth)
        .attr("height", y(q1) - y(q3))
        .attr("fill", "hsl(var(--primary))")
        .attr("fill-opacity", 0.3)
        .attr("stroke", "hsl(var(--primary))")
        .attr("stroke-width", 2)
        .attr("rx", 4);

      // Median line
      g.append("line")
        .attr("x1", boxX)
        .attr("x2", boxX + boxWidth)
        .attr("y1", y(median))
        .attr("y2", y(median))
        .attr("stroke", "hsl(var(--foreground))")
        .attr("stroke-width", 3);

      // Labels
      const stats = [
        { label: "Max", value: max },
        { label: "Q3", value: q3 },
        { label: "중앙값", value: median },
        { label: "Q1", value: q1 },
        { label: "Min", value: min }
      ];

      stats.forEach(stat => {
        g.append("text")
          .attr("x", boxX + boxWidth + 10)
          .attr("y", y(stat.value))
          .attr("dy", "0.35em")
          .attr("font-size", "12px")
          .attr("fill", "hsl(var(--muted-foreground))")
          .text(`${stat.label}: ${stat.value.toFixed(2)}`);
      });

      g.append("g")
        .call(d3.axisLeft(y))
        .selectAll("text")
        .attr("fill", "hsl(var(--muted-foreground))");

      g.selectAll(".domain, .tick line")
        .attr("stroke", "hsl(var(--border))");

    } else if (chartType === "heatmap") {
      // Heatmap (히트맵 - 상관관계 매트릭스)
      const gridCols = Math.ceil(Math.sqrt(data.length));
      const gridRows = Math.ceil(data.length / gridCols);
      
      // 최소 셀 크기 80px, 레전드 공간 60px 확보
      const availableWidth = width - 60;
      const minCellSize = 80;
      const gridSize = Math.max(
        minCellSize,
        Math.min(availableWidth / gridCols, height / gridRows)
      );
      
      const colorScale = d3.scaleSequential(d3.interpolateYlOrRd)
        .domain([0, d3.max(data, d => d.value) || 1]);

      const cells = g.selectAll(".cell")
        .data(data)
        .enter()
        .append("g")
        .attr("class", "cell")
        .attr("transform", (d, i) => {
          const row = Math.floor(i / gridCols);
          const col = i % gridCols;
          return `translate(${col * gridSize},${row * gridSize})`;
        });

      cells.append("rect")
        .attr("width", gridSize - 4)
        .attr("height", gridSize - 4)
        .attr("fill", d => colorScale(d.value))
        .attr("rx", 4);

      cells.append("text")
        .attr("x", gridSize / 2)
        .attr("y", gridSize / 2)
        .attr("dy", "0.35em")
        .attr("text-anchor", "middle")
        .attr("font-size", "14px")
        .attr("font-weight", "600")
        .attr("fill", d => d.value > (d3.max(data, d => d.value) || 1) / 2 ? "#fff" : "#000")
        .text(d => d.value.toFixed(1));

      // Color legend - positioned to the right of the heatmap
      const legendWidth = 24;
      const legendHeight = gridRows * gridSize;
      const legendX = gridCols * gridSize + 20;
      
      const legendScale = d3.scaleLinear()
        .domain([0, d3.max(data, d => d.value) || 1])
        .range([legendHeight, 0]);

      const legendAxis = d3.axisRight(legendScale).ticks(5);

      const legend = g.append("g")
        .attr("transform", `translate(${legendX}, 0)`);

      const legendGradient = svg.append("defs")
        .append("linearGradient")
        .attr("id", "heatmap-gradient")
        .attr("x1", "0%")
        .attr("x2", "0%")
        .attr("y1", "100%")
        .attr("y2", "0%");

      legendGradient.selectAll("stop")
        .data(d3.range(0, 1.1, 0.1))
        .enter()
        .append("stop")
        .attr("offset", d => `${d * 100}%`)
        .attr("stop-color", d => colorScale(d * (d3.max(data, d => d.value) || 1)));

      legend.append("rect")
        .attr("width", legendWidth)
        .attr("height", legendHeight)
        .attr("rx", 4)
        .style("fill", "url(#heatmap-gradient)");

      legend.append("g")
        .attr("transform", `translate(${legendWidth}, 0)`)
        .call(legendAxis)
        .selectAll("text")
        .attr("fill", "hsl(var(--muted-foreground))")
        .attr("font-size", "12px");

    } else if (chartType === "treemap") {
      // Treemap (트리맵 - 계층적 비율)
      type TreemapNode = d3.HierarchyRectangularNode<{ name: string; value: number }>;
      
      const root = d3.hierarchy({ children: data.map(d => ({ name: d.label, value: d.value })) })
        .sum(d => (d as any).value)
        .sort((a, b) => (b.value || 0) - (a.value || 0));

      d3.treemap<any>()
        .size([width, height])
        .padding(2)
        .round(true)(root);

      const color = d3.scaleOrdinal<string>()
        .domain(data.map(d => d.label))
        .range(d3.schemeSet3);

      const cell = g.selectAll("g")
        .data(root.leaves() as unknown as TreemapNode[])
        .enter()
        .append("g")
        .attr("transform", d => `translate(${d.x0},${d.y0})`);

      cell.append("rect")
        .attr("width", d => d.x1 - d.x0)
        .attr("height", d => d.y1 - d.y0)
        .attr("fill", d => color(d.data.name))
        .attr("fill-opacity", 0.7)
        .attr("stroke", "hsl(var(--background))")
        .attr("stroke-width", 2)
        .attr("rx", 3);

      cell.append("text")
        .attr("x", d => (d.x1 - d.x0) / 2)
        .attr("y", d => (d.y1 - d.y0) / 2 - 5)
        .attr("text-anchor", "middle")
        .attr("font-size", "12px")
        .attr("font-weight", "500")
        .attr("fill", "hsl(var(--foreground))")
        .text(d => d.data.name);

      cell.append("text")
        .attr("x", d => (d.x1 - d.x0) / 2)
        .attr("y", d => (d.y1 - d.y0) / 2 + 10)
        .attr("text-anchor", "middle")
        .attr("font-size", "11px")
        .attr("fill", "hsl(var(--muted-foreground))")
        .text(d => d.data.value.toFixed(1));

    } else if (chartType === "sunburst") {
      // Sunburst (썬버스트 - 계층적 원형 차트)
      type PartitionNode = d3.HierarchyRectangularNode<{ name: string; value: number }>;
      
      const radius = Math.min(width, height) / 2;
      
      const root = d3.hierarchy({ children: data.map(d => ({ name: d.label, value: d.value })) })
        .sum(d => (d as any).value)
        .sort((a, b) => (b.value || 0) - (a.value || 0));

      d3.partition<any>()
        .size([2 * Math.PI, radius])(root);

      const arc = d3.arc<PartitionNode>()
        .startAngle(d => d.x0)
        .endAngle(d => d.x1)
        .innerRadius(d => d.y0)
        .outerRadius(d => d.y1);

      const color = d3.scaleOrdinal<string>()
        .domain(data.map(d => d.label))
        .range(d3.schemeTableau10);

      const sunburstG = g.append("g")
        .attr("transform", `translate(${width / 2},${height / 2})`);

      sunburstG.selectAll("path")
        .data(root.descendants().filter(d => d.depth > 0) as unknown as PartitionNode[])
        .enter()
        .append("path")
        .attr("d", arc)
        .attr("fill", d => color(d.data.name || ""))
        .attr("fill-opacity", 0.7)
        .attr("stroke", "hsl(var(--background))")
        .attr("stroke-width", 2);

      sunburstG.selectAll("text")
        .data(root.descendants().filter(d => d.depth > 0 && ((d as unknown as PartitionNode).x1 - (d as unknown as PartitionNode).x0) > 0.1) as unknown as PartitionNode[])
        .enter()
        .append("text")
        .attr("transform", d => {
          const angle = (d.x0 + d.x1) / 2;
          const radius = (d.y0 + d.y1) / 2;
          return `rotate(${angle * 180 / Math.PI - 90}) translate(${radius},0) rotate(${angle > Math.PI ? 180 : 0})`;
        })
        .attr("text-anchor", "middle")
        .attr("font-size", "10px")
        .attr("fill", "hsl(var(--foreground))")
        .text(d => d.data.name);

    } else if (chartType === "waterfall") {
      // Waterfall Chart (폭포 차트 - 누적 변화량)
      // 변화량을 누적하여 표시, 마지막 항목은 자동으로 합계로 처리
      let cumulative = 0;
      const lastIndex = data.length - 1;
      const waterfallData = data.map((d, i) => {
        const isLast = i === lastIndex;
        // 마지막 항목이면서 레이블에 합계/총계/total 포함 시 total bar로 처리
        const isTotal = isLast && (d.label.includes("합계") || d.label.includes("총계") || d.label.toLowerCase().includes("total"));
        const start = isTotal ? 0 : cumulative;
        const end = isTotal ? d.value : cumulative + d.value;
        if (!isTotal) cumulative += d.value;
        return {
          label: d.label,
          value: d.value,
          start,
          end,
          isPositive: d.value >= 0,
          isTotal
        };
      });

      const x = d3
        .scaleBand()
        .domain(waterfallData.map(d => d.label))
        .range([0, width])
        .padding(0.3);

      const allValues = waterfallData.flatMap(d => [d.start, d.end]);
      const yMin = Math.min(0, d3.min(allValues) || 0);
      const yMax = d3.max(allValues) || 0;

      const y = d3
        .scaleLinear()
        .domain([yMin - Math.abs(yMax - yMin) * 0.1, yMax + Math.abs(yMax - yMin) * 0.1])
        .nice()
        .range([height, 0]);

      g.selectAll(".bar")
        .data(waterfallData)
        .enter()
        .append("rect")
        .attr("class", "bar")
        .attr("x", d => x(d.label) || 0)
        .attr("y", d => y(Math.max(d.start, d.end)))
        .attr("width", x.bandwidth())
        .attr("height", d => Math.abs(y(d.start) - y(d.end)))
        .attr("fill", d => d.isTotal ? "hsl(var(--primary))" : d.isPositive ? "hsl(142 76% 36%)" : "hsl(0 84% 60%)")
        .attr("rx", 3);

      g.selectAll(".connector")
        .data(waterfallData.slice(0, -1))
        .enter()
        .append("line")
        .attr("class", "connector")
        .attr("x1", d => (x(d.label) || 0) + x.bandwidth())
        .attr("x2", (d, i) => x(waterfallData[i + 1].label) || 0)
        .attr("y1", d => y(d.end))
        .attr("y2", d => y(d.end))
        .attr("stroke", "hsl(var(--muted-foreground))")
        .attr("stroke-dasharray", "3,3")
        .attr("stroke-width", 1);

      g.selectAll(".value-label")
        .data(waterfallData)
        .enter()
        .append("text")
        .attr("class", "value-label")
        .attr("x", d => (x(d.label) || 0) + x.bandwidth() / 2)
        .attr("y", d => y(Math.max(d.start, d.end)) - 5)
        .attr("text-anchor", "middle")
        .attr("font-size", "11px")
        .attr("font-weight", "500")
        .attr("fill", "hsl(var(--foreground))")
        .text(d => (d.value >= 0 ? "+" : "") + d.value.toFixed(1));

      g.append("g")
        .attr("transform", `translate(0,${height})`)
        .call(d3.axisBottom(x))
        .selectAll("text")
        .attr("transform", "rotate(-45)")
        .style("text-anchor", "end")
        .attr("fill", "hsl(var(--muted-foreground))");

      g.append("g")
        .call(d3.axisLeft(y))
        .selectAll("text")
        .attr("fill", "hsl(var(--muted-foreground))");

      g.selectAll(".domain, .tick line")
        .attr("stroke", "hsl(var(--border))");

      g.append("line")
        .attr("x1", 0)
        .attr("x2", width)
        .attr("y1", y(0))
        .attr("y2", y(0))
        .attr("stroke", "hsl(var(--border))")
        .attr("stroke-width", 1);

    } else if (chartType === "dumbbell") {
      // Dumbbell Chart (덤벨 차트 - 두 값 비교)
      // values 배열이 있으면 [시작, 종료] 사용, 없으면 [0, value] 사용
      const dumbbellData = data.map((d) => {
        const hasValues = d.values && d.values.length >= 2;
        return {
          label: d.label,
          start: hasValues ? d.values![0] : 0,
          end: hasValues ? d.values![1] : d.value,
          hasValidRange: hasValues || d.value !== 0
        };
      }).filter(d => d.hasValidRange);

      const y = d3
        .scaleBand()
        .domain(dumbbellData.map(d => d.label))
        .range([0, height])
        .padding(0.4);

      const allValues = dumbbellData.flatMap(d => [d.start, d.end]);
      const xMin = d3.min(allValues) || 0;
      const xMax = d3.max(allValues) || 0;
      const range = xMax - xMin;

      const x = d3
        .scaleLinear()
        .domain([xMin - range * 0.1, xMax + range * 0.1])
        .nice()
        .range([0, width]);

      g.selectAll(".dumbbell-line")
        .data(dumbbellData)
        .enter()
        .append("line")
        .attr("class", "dumbbell-line")
        .attr("x1", d => x(d.start))
        .attr("x2", d => x(d.end))
        .attr("y1", d => (y(d.label) || 0) + y.bandwidth() / 2)
        .attr("y2", d => (y(d.label) || 0) + y.bandwidth() / 2)
        .attr("stroke", "hsl(var(--muted-foreground))")
        .attr("stroke-width", 3)
        .attr("stroke-linecap", "round");

      g.selectAll(".dumbbell-start")
        .data(dumbbellData)
        .enter()
        .append("circle")
        .attr("class", "dumbbell-start")
        .attr("cx", d => x(d.start))
        .attr("cy", d => (y(d.label) || 0) + y.bandwidth() / 2)
        .attr("r", 8)
        .attr("fill", "hsl(var(--muted-foreground))")
        .attr("stroke", "hsl(var(--background))")
        .attr("stroke-width", 2);

      g.selectAll(".dumbbell-end")
        .data(dumbbellData)
        .enter()
        .append("circle")
        .attr("class", "dumbbell-end")
        .attr("cx", d => x(d.end))
        .attr("cy", d => (y(d.label) || 0) + y.bandwidth() / 2)
        .attr("r", 8)
        .attr("fill", "hsl(var(--primary))")
        .attr("stroke", "hsl(var(--background))")
        .attr("stroke-width", 2);

      g.selectAll(".start-label")
        .data(dumbbellData)
        .enter()
        .append("text")
        .attr("class", "start-label")
        .attr("x", d => x(d.start))
        .attr("y", d => (y(d.label) || 0) + y.bandwidth() / 2 - 14)
        .attr("text-anchor", "middle")
        .attr("font-size", "10px")
        .attr("fill", "hsl(var(--muted-foreground))")
        .text(d => d.start.toFixed(1));

      g.selectAll(".end-label")
        .data(dumbbellData)
        .enter()
        .append("text")
        .attr("class", "end-label")
        .attr("x", d => x(d.end))
        .attr("y", d => (y(d.label) || 0) + y.bandwidth() / 2 - 14)
        .attr("text-anchor", "middle")
        .attr("font-size", "10px")
        .attr("font-weight", "600")
        .attr("fill", "hsl(var(--primary))")
        .text(d => d.end.toFixed(1));

      g.append("g")
        .attr("transform", `translate(0,${height})`)
        .call(d3.axisBottom(x))
        .selectAll("text")
        .attr("fill", "hsl(var(--muted-foreground))");

      g.append("g")
        .call(d3.axisLeft(y))
        .selectAll("text")
        .attr("fill", "hsl(var(--muted-foreground))");

      g.selectAll(".domain, .tick line")
        .attr("stroke", "hsl(var(--border))");

      const legend = g.append("g")
        .attr("transform", `translate(${width - 120}, -10)`);
      
      legend.append("circle").attr("cx", 0).attr("cy", 0).attr("r", 5).attr("fill", "hsl(var(--muted-foreground))");
      legend.append("text").attr("x", 10).attr("y", 4).attr("font-size", "10px").attr("fill", "hsl(var(--muted-foreground))").text("시작");
      legend.append("circle").attr("cx", 50).attr("cy", 0).attr("r", 5).attr("fill", "hsl(var(--primary))");
      legend.append("text").attr("x", 60).attr("y", 4).attr("font-size", "10px").attr("fill", "hsl(var(--foreground))").text("종료");

    } else if (chartType === "lollipop") {
      // Lollipop Chart (롤리팝 차트 - 막대 대신 원형)
      const y = d3
        .scaleBand()
        .domain(data.map(d => d.label))
        .range([0, height])
        .padding(0.4);

      const x = d3
        .scaleLinear()
        .domain([0, d3.max(data, d => d.value) || 0])
        .nice()
        .range([0, width]);

      g.selectAll(".lollipop-line")
        .data(data)
        .enter()
        .append("line")
        .attr("class", "lollipop-line")
        .attr("x1", 0)
        .attr("x2", d => x(d.value))
        .attr("y1", d => (y(d.label) || 0) + y.bandwidth() / 2)
        .attr("y2", d => (y(d.label) || 0) + y.bandwidth() / 2)
        .attr("stroke", "hsl(var(--primary))")
        .attr("stroke-width", 2);

      g.selectAll(".lollipop-circle")
        .data(data)
        .enter()
        .append("circle")
        .attr("class", "lollipop-circle")
        .attr("cx", d => x(d.value))
        .attr("cy", d => (y(d.label) || 0) + y.bandwidth() / 2)
        .attr("r", 10)
        .attr("fill", "hsl(var(--primary))")
        .attr("stroke", "hsl(var(--background))")
        .attr("stroke-width", 2);

      g.selectAll(".value-label")
        .data(data)
        .enter()
        .append("text")
        .attr("class", "value-label")
        .attr("x", d => x(d.value))
        .attr("y", d => (y(d.label) || 0) + y.bandwidth() / 2)
        .attr("dy", "0.35em")
        .attr("text-anchor", "middle")
        .attr("font-size", "9px")
        .attr("font-weight", "600")
        .attr("fill", "hsl(var(--primary-foreground))")
        .text(d => d.value.toFixed(0));

      g.append("g")
        .attr("transform", `translate(0,${height})`)
        .call(d3.axisBottom(x))
        .selectAll("text")
        .attr("fill", "hsl(var(--muted-foreground))");

      g.append("g")
        .call(d3.axisLeft(y))
        .selectAll("text")
        .attr("fill", "hsl(var(--muted-foreground))");

      g.selectAll(".domain, .tick line")
        .attr("stroke", "hsl(var(--border))");
    }
  }, [data, chartType]);

  // 데이터 구조에 따라 사용 가능한 차트 유형 결정
  const getAvailableChartTypes = (): ChartType[] => {
    const types: ChartType[] = ["bar"];
    
    // 데이터 포인트가 2개 이상일 때 선 그래프, 영역 차트, 롤리팝 가능
    if (data.length >= 2) {
      types.push("line", "area", "lollipop");
    }
    
    // 데이터 포인트가 3개 이상일 때 산점도, 히스토그램, 박스플롯, 폭포 차트 가능
    if (data.length >= 3) {
      types.push("scatter", "histogram", "boxplot", "waterfall");
    }
    
    // 데이터가 있고 모든 값이 양수일 때 파이, 트리맵, 썬버스트 가능
    if (data.length > 0 && data.every(d => d.value > 0)) {
      types.push("pie", "treemap", "sunburst");
    }
    
    // 데이터가 4개 이상일 때 히트맵 가능
    if (data.length >= 4) {
      types.push("heatmap");
    }
    
    // 모든 데이터에 values 배열(2개 이상)이 있을 때만 덤벨 차트 가능
    // 덤벨 차트는 시작-종료 값 비교에 적합
    const hasValidDumbbellData = data.length >= 2 && data.every(d => d.values && d.values.length >= 2);
    if (hasValidDumbbellData) {
      types.push("dumbbell");
    }
    
    return types;
  };

  const availableTypes = getAvailableChartTypes();
  
  // 현재 선택된 차트 유형이 사용 불가능하면 첫 번째 가능한 유형으로 변경
  useEffect(() => {
    if (!availableTypes.includes(chartType)) {
      setChartType(availableTypes[0]);
    }
  }, [data]);

  const chartTypeConfig = {
    bar: { icon: BarChart3, label: "막대" },
    line: { icon: LineChart, label: "선" },
    scatter: { icon: CircleDot, label: "산점도" },
    pie: { icon: PieChart, label: "파이" },
    area: { icon: AreaChart, label: "영역" },
    histogram: { icon: BarChart2, label: "히스토그램" },
    boxplot: { icon: BoxSelect, label: "박스플롯" },
    heatmap: { icon: Grid3x3, label: "히트맵" },
    treemap: { icon: TreePine, label: "트리맵" },
    sunburst: { icon: SunDim, label: "썬버스트" },
    waterfall: { icon: TrendingUp, label: "폭포" },
    dumbbell: { icon: GitCompare, label: "덤벨" },
    lollipop: { icon: Candy, label: "롤리팝" },
  };

  return (
    <Card className="my-4" data-testid="visualization-chart">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-4">
        <CardTitle className="text-lg">{title}</CardTitle>
        <div className="flex items-center gap-1">
          {!isMinimized && (
            <>
              <ToggleGroup 
                type="single" 
                value={chartType} 
                onValueChange={(value) => value && setChartType(value as ChartType)}
                data-testid="chart-type-selector"
              >
                {availableTypes.map((type) => {
                  const config = chartTypeConfig[type];
                  const Icon = config.icon;
                  return (
                    <ToggleGroupItem 
                      key={type} 
                      value={type} 
                      aria-label={config.label}
                      data-testid={`chart-type-${type}`}
                      size="sm"
                    >
                      <Icon className="h-4 w-4" />
                    </ToggleGroupItem>
                  );
                })}
              </ToggleGroup>
              <Button 
                variant="ghost" 
                size="icon" 
                onClick={downloadChart}
                data-testid="button-download-chart"
                aria-label="차트 다운로드"
                className="h-9 w-9"
              >
                <Download className="h-4 w-4" />
              </Button>
            </>
          )}
          <Button 
            variant="ghost" 
            size="icon" 
            onClick={() => setIsMinimized(!isMinimized)}
            data-testid="button-minimize-chart"
            aria-label={isMinimized ? "차트 확대" : "차트 최소화"}
            className="h-9 w-9"
          >
            {isMinimized ? <Maximize2 className="h-4 w-4" /> : <Minimize2 className="h-4 w-4" />}
          </Button>
          {onClose && (
            <Button 
              variant="ghost" 
              size="icon" 
              onClick={onClose}
              data-testid="button-close-chart"
              aria-label="차트 닫기"
              className="h-9 w-9"
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </CardHeader>
      
      {/* AI 차트 추천 배지 */}
      {!isMinimized && enableAIRecommendation && datasetId && (
        <div className="px-6 pb-3 flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" />
            <span className="text-sm font-medium">AI 추천:</span>
          </div>
          
          {isLoadingRecommendation && (
            <Badge variant="outline" className="animate-pulse">
              분석 중...
            </Badge>
          )}
          
          {recommendationError && (
            <Badge variant="destructive" className="text-xs">
              추천 실패
            </Badge>
          )}
          
          {recommendation?.success && !isLoadingRecommendation && (
            <>
              <Badge
                variant={chartType === recommendation.recommendation.chartType ? "default" : "outline"}
                className="cursor-pointer hover-elevate active-elevate-2"
                onClick={() => setChartType(recommendation.recommendation.chartType)}
                data-testid="badge-recommended-chart"
              >
                {chartTypeConfig[recommendation.recommendation.chartType].label} 차트
                <span className="ml-1 text-xs opacity-70">
                  ({Math.round(recommendation.recommendation.confidence * 100)}%)
                </span>
              </Badge>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button 
                    variant="ghost" 
                    size="icon"
                    className="h-6 w-6"
                    data-testid="button-recommendation-info"
                  >
                    <Info className="h-3 w-3" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs">
                  <div className="space-y-2">
                    <p className="text-sm font-medium">추천 이유</p>
                    <p className="text-xs text-muted-foreground">{recommendation.recommendation.reason}</p>
                    {recommendation.recommendation.suitableFor.length > 0 && (
                      <>
                        <p className="text-sm font-medium mt-2">적합한 용도</p>
                        <ul className="text-xs text-muted-foreground list-disc list-inside">
                          {recommendation.recommendation.suitableFor.map((use, idx) => (
                            <li key={idx}>{use}</li>
                          ))}
                        </ul>
                      </>
                    )}
                  </div>
                </TooltipContent>
              </Tooltip>
              {recommendation.recommendation.alternatives.length > 0 && (
                <div className="flex items-center gap-1">
                  <span className="text-xs text-muted-foreground">대안:</span>
                  {recommendation.recommendation.alternatives.slice(0, 2).map((alt, idx) => (
                    <Badge
                      key={idx}
                      variant="secondary"
                      className="cursor-pointer text-xs hover-elevate active-elevate-2"
                      onClick={() => setChartType(alt.chartType)}
                      data-testid={`badge-alternative-chart-${idx}`}
                    >
                      {chartTypeConfig[alt.chartType].label}
                    </Badge>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
      
      {!isMinimized && (
        <CardContent className="pb-4">
          <div ref={containerRef} className="flex justify-center overflow-x-auto">
            <svg ref={svgRef} width="700" height="400" />
          </div>
        </CardContent>
      )}
    </Card>
  );
}
