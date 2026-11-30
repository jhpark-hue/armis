import { useRef, useEffect, useState, useCallback } from "react";
import cytoscape, { Core, LayoutOptions } from "cytoscape";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Download, ZoomIn, ZoomOut, Maximize2, RotateCcw, FileText, Copy, Check } from "lucide-react";

export interface CytoscapeNode {
  id: string;
  name: string;
  nodeType: string;
  properties?: Record<string, any>;
  weekNumber?: number | null;
}

export interface CytoscapeEdge {
  source: string;
  target: string;
  label?: string;
  type?: string;
}

export interface CytoscapeGraphProps {
  nodes: CytoscapeNode[];
  edges: CytoscapeEdge[];
  title?: string;
  height?: number;
  onNodeClick?: (node: CytoscapeNode) => void;
}

type LayoutName = "cose" | "circle" | "breadthfirst" | "grid" | "concentric" | "dagre";

const layoutConfigs: Record<LayoutName, LayoutOptions> = {
  cose: {
    name: "cose",
    animate: false,
    nodeRepulsion: () => 8000,
    idealEdgeLength: () => 100,
    edgeElasticity: () => 100,
    gravity: 0.25,
    numIter: 500,
    padding: 50,
  } as LayoutOptions,
  circle: {
    name: "circle",
    animate: false,
    padding: 50,
    avoidOverlap: true,
    spacingFactor: 1.5,
  } as LayoutOptions,
  breadthfirst: {
    name: "breadthfirst",
    animate: false,
    directed: true,
    padding: 50,
    spacingFactor: 1.25,
  } as LayoutOptions,
  grid: {
    name: "grid",
    animate: false,
    padding: 50,
    avoidOverlap: true,
    condense: true,
  } as LayoutOptions,
  concentric: {
    name: "concentric",
    animate: false,
    padding: 50,
    minNodeSpacing: 50,
    concentric: (node: any) => {
      const type = node.data("nodeType");
      const priority: Record<string, number> = {
        project: 3,
        system: 2,
        team: 1,
        task: 0,
        issue: 0,
        metric: 0,
        milestone: 0,
      };
      return priority[type] ?? 0;
    },
    levelWidth: () => 1,
  } as LayoutOptions,
  dagre: {
    name: "dagre",
    animate: false,
    padding: 50,
    rankDir: "LR",
    nodeSep: 50,
    rankSep: 100,
  } as LayoutOptions,
};

const nodeColors: Record<string, string> = {
  project: "#3b82f6",
  system: "#8b5cf6",
  team: "#10b981",
  task: "#f59e0b",
  issue: "#ef4444",
  metric: "#06b6d4",
  milestone: "#ec4899",
  default: "#6b7280",
};

export function CytoscapeGraph({
  nodes,
  edges,
  title = "Knowledge Graph",
  height = 600,
  onNodeClick,
}: CytoscapeGraphProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const cyRef = useRef<Core | null>(null);
  const [layout, setLayout] = useState<LayoutName>("cose");
  const [selectedNode, setSelectedNode] = useState<CytoscapeNode | null>(null);
  const [mermaidCopied, setMermaidCopied] = useState(false);

  useEffect(() => {
    if (!containerRef.current || nodes.length === 0) return;

    const cyNodes = nodes.map((node) => ({
      data: {
        id: node.id,
        label: node.name.length > 20 ? node.name.substring(0, 20) + "..." : node.name,
        fullLabel: node.name,
        nodeType: node.nodeType,
        properties: node.properties,
        weekNumber: node.weekNumber,
      },
    }));

    const cyEdges = edges.map((edge, idx) => ({
      data: {
        id: `edge-${idx}`,
        source: edge.source,
        target: edge.target,
        label: edge.label || "",
        type: edge.type || "relates_to",
      },
    }));

    if (cyRef.current) {
      cyRef.current.destroy();
    }

    cyRef.current = cytoscape({
      container: containerRef.current,
      elements: [...cyNodes, ...cyEdges],
      style: [
        {
          selector: "node",
          style: {
            "background-color": (ele: any) => nodeColors[ele.data("nodeType")] || nodeColors.default,
            label: "data(label)",
            "text-valign": "bottom",
            "text-halign": "center",
            "font-size": "11px",
            "text-margin-y": 5,
            color: "#374151",
            width: 40,
            height: 40,
            "border-width": 2,
            "border-color": "#ffffff",
            "text-wrap": "wrap",
            "text-max-width": "80px",
          },
        },
        {
          selector: "node:selected",
          style: {
            "border-width": 4,
            "border-color": "#1d4ed8",
            "background-color": "#60a5fa",
          },
        },
        {
          selector: "node.highlighted",
          style: {
            "border-width": 3,
            "border-color": "#3b82f6",
          },
        },
        {
          selector: "edge",
          style: {
            width: 2,
            "line-color": "#d1d5db",
            "target-arrow-color": "#9ca3af",
            "target-arrow-shape": "triangle",
            "curve-style": "bezier",
            label: "data(label)",
            "font-size": "9px",
            "text-rotation": "autorotate",
            color: "#6b7280",
          },
        },
        {
          selector: "edge:selected",
          style: {
            "line-color": "#3b82f6",
            "target-arrow-color": "#3b82f6",
            width: 3,
          },
        },
      ],
      layout: layoutConfigs[layout],
      minZoom: 0.2,
      maxZoom: 3,
      wheelSensitivity: 0.3,
    });

    cyRef.current.on("tap", "node", (evt) => {
      const nodeData = evt.target.data();
      const originalNode = nodes.find((n) => n.id === nodeData.id);
      if (originalNode) {
        setSelectedNode(originalNode);
        onNodeClick?.(originalNode);
      }
    });

    cyRef.current.on("tap", (evt) => {
      if (evt.target === cyRef.current) {
        setSelectedNode(null);
      }
    });

    cyRef.current.on("mouseover", "node", (evt) => {
      evt.target.addClass("highlighted");
    });

    cyRef.current.on("mouseout", "node", (evt) => {
      evt.target.removeClass("highlighted");
    });

    return () => {
      if (cyRef.current) {
        cyRef.current.destroy();
        cyRef.current = null;
      }
    };
  }, [nodes, edges, onNodeClick]);

  useEffect(() => {
    if (!cyRef.current || nodes.length === 0) return;
    
    const cy = cyRef.current;
    if (!cy.container()) return;
    
    try {
      cy.layout(layoutConfigs[layout]).run();
    } catch (e) {
      console.warn("Layout error:", e);
    }
  }, [layout, nodes.length]);

  const handleZoomIn = useCallback(() => {
    cyRef.current?.zoom(cyRef.current.zoom() * 1.2);
  }, []);

  const handleZoomOut = useCallback(() => {
    cyRef.current?.zoom(cyRef.current.zoom() / 1.2);
  }, []);

  const handleFit = useCallback(() => {
    cyRef.current?.fit(undefined, 50);
  }, []);

  const handleReset = useCallback(() => {
    cyRef.current?.reset();
    cyRef.current?.fit(undefined, 50);
  }, []);

  const exportMermaid = useCallback(() => {
    const lines: string[] = ["graph LR"];
    const idMap = new Map<string, string>();
    let idCounter = 0;
    
    const getSafeId = (id: string): string => {
      if (idMap.has(id)) return idMap.get(id)!;
      const base = id.replace(/[^a-zA-Z0-9]/g, "_");
      const safeId = `n${idCounter++}_${base}`.substring(0, 30);
      idMap.set(id, safeId);
      return safeId;
    };
    
    nodes.forEach((node) => {
      const safeId = getSafeId(node.id);
      const safeName = node.name.replace(/"/g, "'").replace(/\[/g, "(").replace(/\]/g, ")");
      
      switch (node.nodeType) {
        case "project":
          lines.push(`    ${safeId}[["${safeName}"]]`);
          break;
        case "system":
          lines.push(`    ${safeId}[("${safeName}")]`);
          break;
        case "team":
          lines.push(`    ${safeId}["${safeName}"]`);
          break;
        case "issue":
          lines.push(`    ${safeId}{{"${safeName}"}}`);
          break;
        default:
          lines.push(`    ${safeId}("${safeName}")`);
      }
    });

    edges.forEach((edge) => {
      const sourceId = getSafeId(edge.source);
      const targetId = getSafeId(edge.target);
      const label = edge.label ? `|${edge.label}|` : "";
      lines.push(`    ${sourceId} -->${label} ${targetId}`);
    });

    return lines.join("\n");
  }, [nodes, edges]);

  const handleCopyMermaid = useCallback(() => {
    const mermaidCode = exportMermaid();
    navigator.clipboard.writeText(mermaidCode).then(() => {
      setMermaidCopied(true);
      setTimeout(() => setMermaidCopied(false), 2000);
    });
  }, [exportMermaid]);

  const handleDownloadMermaid = useCallback(() => {
    const mermaidCode = exportMermaid();
    const blob = new Blob([mermaidCode], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "knowledge-graph.mmd";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, [exportMermaid]);

  const handleDownloadPNG = useCallback(() => {
    if (!cyRef.current) return;
    const png = cyRef.current.png({ scale: 2, bg: "#ffffff" });
    const a = document.createElement("a");
    a.href = png;
    a.download = "knowledge-graph.png";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }, []);

  if (nodes.length === 0) {
    return (
      <Card data-testid="card-cytoscape-empty">
        <CardContent className="flex items-center justify-center py-12">
          <p className="text-muted-foreground">그래프 데이터가 없습니다.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card data-testid="card-cytoscape-graph">
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <CardTitle className="text-lg">{title}</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={layout} onValueChange={(v) => setLayout(v as LayoutName)}>
              <SelectTrigger className="w-[140px]" data-testid="select-layout">
                <SelectValue placeholder="레이아웃" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="cose">Force-Directed</SelectItem>
                <SelectItem value="circle">Circle</SelectItem>
                <SelectItem value="breadthfirst">Hierarchy</SelectItem>
                <SelectItem value="grid">Grid</SelectItem>
                <SelectItem value="concentric">Concentric</SelectItem>
              </SelectContent>
            </Select>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="icon" onClick={handleZoomIn} data-testid="button-zoom-in">
                <ZoomIn className="h-4 w-4" />
              </Button>
              <Button variant="outline" size="icon" onClick={handleZoomOut} data-testid="button-zoom-out">
                <ZoomOut className="h-4 w-4" />
              </Button>
              <Button variant="outline" size="icon" onClick={handleFit} data-testid="button-fit">
                <Maximize2 className="h-4 w-4" />
              </Button>
              <Button variant="outline" size="icon" onClick={handleReset} data-testid="button-reset">
                <RotateCcw className="h-4 w-4" />
              </Button>
            </div>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="sm" onClick={handleCopyMermaid} data-testid="button-copy-mermaid">
                {mermaidCopied ? <Check className="h-4 w-4 mr-1" /> : <Copy className="h-4 w-4 mr-1" />}
                Mermaid
              </Button>
              <Button variant="outline" size="sm" onClick={handleDownloadMermaid} data-testid="button-download-mermaid">
                <FileText className="h-4 w-4 mr-1" />
                .mmd
              </Button>
              <Button variant="outline" size="sm" onClick={handleDownloadPNG} data-testid="button-download-png">
                <Download className="h-4 w-4 mr-1" />
                PNG
              </Button>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 mt-2">
          {Object.entries(nodeColors).filter(([k]) => k !== "default").map(([type, color]) => (
            <Badge key={type} style={{ backgroundColor: color }} className="text-white text-xs">
              {type}
            </Badge>
          ))}
        </div>
      </CardHeader>
      <CardContent className="p-0">
        <div
          ref={containerRef}
          style={{ height: `${height}px`, width: "100%" }}
          className="border-t"
          data-testid="cytoscape-container"
        />
        {selectedNode && (
          <div className="p-4 border-t bg-muted/50" data-testid="selected-node-panel">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h4 className="font-semibold">{selectedNode.name}</h4>
                <Badge className="mt-1" style={{ backgroundColor: nodeColors[selectedNode.nodeType] || nodeColors.default }}>
                  {selectedNode.nodeType}
                </Badge>
                {selectedNode.weekNumber && (
                  <span className="ml-2 text-sm text-muted-foreground">{selectedNode.weekNumber}주차</span>
                )}
              </div>
              <Button variant="ghost" size="sm" onClick={() => setSelectedNode(null)} data-testid="button-close-node-panel">
                닫기
              </Button>
            </div>
            {selectedNode.properties && Object.keys(selectedNode.properties).length > 0 && (
              <div className="mt-3 text-sm">
                <h5 className="font-medium mb-1">속성</h5>
                <div className="grid grid-cols-2 gap-2">
                  {Object.entries(selectedNode.properties).slice(0, 6).map(([key, value]) => (
                    <div key={key} className="flex justify-between">
                      <span className="text-muted-foreground">{key}:</span>
                      <span className="font-medium">{String(value).substring(0, 30)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function generateMermaidFromGraph(nodes: CytoscapeNode[], edges: CytoscapeEdge[]): string {
  const lines: string[] = ["graph LR"];
  const idMap = new Map<string, string>();
  let idCounter = 0;
  
  const getSafeId = (id: string): string => {
    if (idMap.has(id)) return idMap.get(id)!;
    const base = id.replace(/[^a-zA-Z0-9]/g, "_");
    const safeId = `n${idCounter++}_${base}`.substring(0, 30);
    idMap.set(id, safeId);
    return safeId;
  };
  
  nodes.forEach((node) => {
    const safeId = getSafeId(node.id);
    const safeName = node.name.replace(/"/g, "'").replace(/\[/g, "(").replace(/\]/g, ")");
    
    switch (node.nodeType) {
      case "project":
        lines.push(`    ${safeId}[["${safeName}"]]`);
        break;
      case "system":
        lines.push(`    ${safeId}[("${safeName}")]`);
        break;
      case "team":
        lines.push(`    ${safeId}["${safeName}"]`);
        break;
      case "issue":
        lines.push(`    ${safeId}{{"${safeName}"}}`);
        break;
      default:
        lines.push(`    ${safeId}("${safeName}")`);
    }
  });

  edges.forEach((edge) => {
    const sourceId = getSafeId(edge.source);
    const targetId = getSafeId(edge.target);
    const label = edge.label ? `|${edge.label}|` : "";
    lines.push(`    ${sourceId} -->${label} ${targetId}`);
  });

  return lines.join("\n");
}
