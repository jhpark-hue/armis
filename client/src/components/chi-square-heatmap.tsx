import { useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

interface HeatmapCell {
  row: string;
  col: string;
  value: number;
  residual: number;
  colorIntensity: number;
  interpretation: string;
  highlight: "high" | "low" | "normal";
}

interface HeatmapLegend {
  title: string;
  description: string;
  scale: number[];
  colors: string[];
}

interface ChiSquareHeatmapData {
  type: "chi_square_heatmap";
  title: string;
  xAxisLabel: string;
  yAxisLabel: string;
  xCategories: string[];
  yCategories: string[];
  cells: HeatmapCell[];
  legend: HeatmapLegend;
}

interface ChiSquareHeatmapProps {
  data: ChiSquareHeatmapData;
  compact?: boolean;
}

export function ChiSquareHeatmap({ data, compact = false }: ChiSquareHeatmapProps) {
  const { xCategories, yCategories, cells, legend, title, xAxisLabel, yAxisLabel } = data;

  const cellMap = useMemo(() => {
    const map: Record<string, HeatmapCell> = {};
    cells.forEach(cell => {
      map[`${cell.row}-${cell.col}`] = cell;
    });
    return map;
  }, [cells]);

  const getColor = (residual: number): string => {
    const clampedResidual = Math.max(-4, Math.min(4, residual));
    
    if (clampedResidual <= -2) {
      const t = (clampedResidual + 4) / 2;
      return interpolateColor("#2563eb", "#93c5fd", t);
    } else if (clampedResidual < 0) {
      const t = (clampedResidual + 2) / 2;
      return interpolateColor("#93c5fd", "#f3f4f6", t);
    } else if (clampedResidual === 0) {
      return "#f3f4f6";
    } else if (clampedResidual <= 2) {
      const t = clampedResidual / 2;
      return interpolateColor("#f3f4f6", "#fca5a5", t);
    } else {
      const t = (clampedResidual - 2) / 2;
      return interpolateColor("#fca5a5", "#dc2626", t);
    }
  };

  const interpolateColor = (color1: string, color2: string, t: number): string => {
    const hex2rgb = (hex: string) => {
      const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
      return result ? {
        r: parseInt(result[1], 16),
        g: parseInt(result[2], 16),
        b: parseInt(result[3], 16)
      } : { r: 0, g: 0, b: 0 };
    };

    const rgb2hex = (r: number, g: number, b: number): string => {
      return "#" + [r, g, b].map(x => {
        const hex = Math.round(x).toString(16);
        return hex.length === 1 ? "0" + hex : hex;
      }).join("");
    };

    const c1 = hex2rgb(color1);
    const c2 = hex2rgb(color2);

    return rgb2hex(
      c1.r + (c2.r - c1.r) * t,
      c1.g + (c2.g - c1.g) * t,
      c1.b + (c2.b - c1.b) * t
    );
  };

  const getTextColor = (residual: number): string => {
    return Math.abs(residual) > 2 ? "#ffffff" : "#374151";
  };

  const highlightCells = cells.filter(c => c.highlight !== "normal");

  const cellSize = compact ? "min-w-[70px] h-14" : "min-w-[90px] h-16";
  const labelWidth = compact ? "w-24" : "w-32";
  const fontSize = compact ? "text-sm" : "text-base";
  const subFontSize = compact ? "text-xs" : "text-sm";

  return (
    <Card className="w-full" data-testid="chi-square-heatmap">
      <CardHeader className="pb-3">
        <CardTitle className={`${fontSize} flex items-center gap-2`}>
          <span className="text-xl">📊</span>
          {title}
        </CardTitle>
        <p className="text-sm text-muted-foreground">{legend.description}</p>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <div className="min-w-fit p-2">
            <div className="flex items-end mb-3">
              <div className={`${labelWidth} shrink-0`} />
              <div className={`flex-1 text-center ${subFontSize} font-medium text-muted-foreground`}>
                {xAxisLabel}
              </div>
            </div>
            
            <div className="flex">
              <div className={`${labelWidth} shrink-0 flex items-center justify-center`}>
                <span 
                  className={`${subFontSize} font-medium text-muted-foreground whitespace-nowrap`}
                  style={{ writingMode: "vertical-rl", transform: "rotate(180deg)" }}
                >
                  {yAxisLabel}
                </span>
              </div>
              
              <div className="flex-1">
                <div className="flex mb-2">
                  <div className={`${labelWidth} shrink-0`} />
                  {xCategories.map((cat) => (
                    <div 
                      key={cat} 
                      className={`flex-1 ${cellSize.split(' ')[0]} text-center ${subFontSize} font-medium text-muted-foreground px-1`}
                      title={cat}
                    >
                      <span className="block truncate">{cat}</span>
                    </div>
                  ))}
                </div>
                
                {yCategories.map((rowCat) => (
                  <div key={rowCat} className="flex items-center mb-1.5">
                    <div 
                      className={`${labelWidth} shrink-0 text-right pr-3 ${subFontSize} font-medium text-muted-foreground`}
                      title={rowCat}
                    >
                      <span className="block truncate">{rowCat}</span>
                    </div>
                    {xCategories.map((colCat) => {
                      const cell = cellMap[`${rowCat}-${colCat}`];
                      if (!cell) return <div key={colCat} className={`flex-1 ${cellSize}`} />;
                      
                      const bgColor = getColor(cell.residual);
                      const textColor = getTextColor(cell.residual);
                      const isHighlight = cell.highlight !== "normal";
                      
                      return (
                        <Tooltip key={colCat}>
                          <TooltipTrigger asChild>
                            <div
                              className={`flex-1 ${cellSize} flex flex-col items-center justify-center cursor-pointer transition-all rounded mx-0.5 ${
                                isHighlight ? "ring-2 ring-red-500 ring-offset-2" : ""
                              }`}
                              style={{ backgroundColor: bgColor }}
                              data-testid={`heatmap-cell-${rowCat}-${colCat}`}
                            >
                              <span 
                                className={`${subFontSize} font-bold`}
                                style={{ color: textColor }}
                              >
                                {cell.value}
                              </span>
                              <span 
                                className="text-xs"
                                style={{ color: textColor, opacity: 0.85 }}
                              >
                                ({cell.residual > 0 ? "+" : ""}{cell.residual})
                              </span>
                            </div>
                          </TooltipTrigger>
                          <TooltipContent side="top" className="max-w-xs">
                            <div className="space-y-1">
                              <p className="font-medium">{rowCat} × {colCat}</p>
                              <p className="text-sm">관측빈도: <strong>{cell.value}</strong></p>
                              <p className="text-sm">표준화 잔차: <strong>{cell.residual}</strong></p>
                              <p className="text-sm text-muted-foreground">{cell.interpretation}</p>
                            </div>
                          </TooltipContent>
                        </Tooltip>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
            
            <div className="mt-4 flex items-center gap-2 flex-wrap">
              <span className="text-xs text-muted-foreground">{legend.title}:</span>
              <div className="flex items-center gap-1">
                {legend.colors.map((color, i) => (
                  <div key={i} className="flex items-center gap-1">
                    <div 
                      className="w-6 h-4 rounded-sm"
                      style={{ backgroundColor: color }}
                    />
                    {i < legend.scale.length && (
                      <span className="text-[10px] text-muted-foreground">
                        {legend.scale[i]}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
            
            {highlightCells.length > 0 && (
              <div className="mt-3 p-3 bg-muted/50 rounded-lg">
                <p className="text-sm font-medium mb-2">주목할 패턴</p>
                <div className="flex flex-wrap gap-2">
                  {highlightCells.slice(0, 6).map((cell, i) => (
                    <Badge 
                      key={i} 
                      variant={cell.highlight === "high" ? "destructive" : "default"}
                      className="text-xs"
                    >
                      {cell.row} × {cell.col}: {cell.residual > 0 ? "↑" : "↓"} {Math.abs(cell.residual).toFixed(1)}
                    </Badge>
                  ))}
                  {highlightCells.length > 6 && (
                    <Badge variant="outline" className="text-xs">
                      +{highlightCells.length - 6}개 더
                    </Badge>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export function isChiSquareHeatmapData(data: any): data is ChiSquareHeatmapData {
  return data && data.type === "chi_square_heatmap" && Array.isArray(data.cells);
}
