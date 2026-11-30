import { useRef, useEffect, useState, useCallback, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import cytoscape, { Core, LayoutOptions } from "cytoscape";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ZoomIn,
  ZoomOut,
  Maximize2,
  RotateCcw,
  Search,
  Filter,
  Loader2,
  Network,
  X,
  Info,
} from "lucide-react";

interface GraphNodeData {
  id: string;
  type: 'entity' | 'concept' | 'document';
  category: string;
  label: string;
  content: string;
  color: string;
  metadata?: Record<string, any>;
}

interface GraphEdgeData {
  source: string;
  target: string;
  type: string;
  label: string;
  weight: number;
  confidence: number;
  color: string;
  directed: boolean;
  extractionMethod: string;
  metadata?: Record<string, any>;
}

interface EdgeSchemaInfo {
  type: string;
  label: string;
  description: string;
  color: string;
  directed: boolean;
}

interface GraphData {
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
  communities: Array<{ id: string; nodeIds: string[]; size: number }>;
  edgeSchemas: EdgeSchemaInfo[];
  categoryColors: Record<string, string>;
  nodeTypeColors: Record<string, string>;
}

type LayoutName = "cose" | "circle" | "breadthfirst" | "concentric" | "grid";

const layoutConfigs: Record<LayoutName, LayoutOptions> = {
  cose: {
    name: "cose",
    animate: false,
    nodeRepulsion: () => 10000,
    idealEdgeLength: () => 120,
    edgeElasticity: () => 100,
    gravity: 0.2,
    numIter: 500,
    padding: 60,
  } as LayoutOptions,
  circle: {
    name: "circle",
    animate: false,
    padding: 50,
    avoidOverlap: true,
    spacingFactor: 1.5,
  },
  breadthfirst: {
    name: "breadthfirst",
    animate: false,
    directed: true,
    padding: 50,
    spacingFactor: 1.2,
  },
  concentric: {
    name: "concentric",
    animate: false,
    padding: 50,
    minNodeSpacing: 60,
    concentric: (node: any) => node.degree(),
    levelWidth: () => 2,
  },
  grid: {
    name: "grid",
    animate: false,
    padding: 50,
    avoidOverlap: true,
    condense: true,
  },
};

const LAYOUT_LABELS: Record<LayoutName, string> = {
  cose: "Force-Directed",
  circle: "Circle",
  breadthfirst: "Hierarchy",
  concentric: "Concentric",
  grid: "Grid",
};

const NODE_TYPE_LABELS: Record<string, string> = {
  document: "Document",
  entity: "Entity",
  concept: "Concept",
};

const CATEGORY_LABELS: Record<string, string> = {
  person: "Person",
  organization: "Organization",
  date: "Date",
  topic: "Topic",
  location: "Location",
  metric: "Metric",
  product: "Product",
  event: "Event",
  technology: "Technology",
  unknown: "Other",
};

export default function KnowledgeGraphViewer() {
  const containerRef = useRef<HTMLDivElement>(null);
  const cyRef = useRef<Core | null>(null);
  const [layout, setLayout] = useState<LayoutName>("cose");
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedNode, setSelectedNode] = useState<GraphNodeData | null>(null);
  const [filterNodeType, setFilterNodeType] = useState<string>("all");
  const [filterEdgeType, setFilterEdgeType] = useState<string>("all");
  const [showLegend, setShowLegend] = useState(true);

  const { data: graphData, isLoading, error } = useQuery<GraphData>({
    queryKey: ["/api/graph-rag/data"],
    refetchInterval: 30000,
  });

  const filteredData = useMemo(() => {
    if (!graphData) return { nodes: [], edges: [] };

    let nodes = graphData.nodes;
    let edges = graphData.edges;

    if (filterNodeType !== "all") {
      if (['document', 'entity', 'concept'].includes(filterNodeType)) {
        nodes = nodes.filter(n => n.type === filterNodeType);
      } else {
        nodes = nodes.filter(n => n.category === filterNodeType);
      }
      const nodeIds = new Set(nodes.map(n => n.id));
      edges = edges.filter(e => nodeIds.has(e.source) && nodeIds.has(e.target));
    }

    if (filterEdgeType !== "all") {
      edges = edges.filter(e => e.type === filterEdgeType);
      const connectedIds = new Set<string>();
      edges.forEach(e => { connectedIds.add(e.source); connectedIds.add(e.target); });
      nodes = nodes.filter(n => connectedIds.has(n.id));
    }

    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase();
      const matchedIds = new Set<string>();
      nodes.forEach(n => {
        if (n.label.toLowerCase().includes(term) || n.content.toLowerCase().includes(term)) {
          matchedIds.add(n.id);
        }
      });
      edges.forEach(e => {
        if (matchedIds.has(e.source)) matchedIds.add(e.target);
        if (matchedIds.has(e.target)) matchedIds.add(e.source);
      });
      nodes = nodes.filter(n => matchedIds.has(n.id));
      edges = edges.filter(e => matchedIds.has(e.source) && matchedIds.has(e.target));
    }

    return { nodes, edges };
  }, [graphData, filterNodeType, filterEdgeType, searchTerm]);

  const nodeNeighborInfo = useMemo(() => {
    if (!selectedNode || !graphData) return null;
    const connectedEdges = graphData.edges.filter(
      e => e.source === selectedNode.id || e.target === selectedNode.id
    );
    const neighborIds = new Set<string>();
    connectedEdges.forEach(e => {
      if (e.source !== selectedNode.id) neighborIds.add(e.source);
      if (e.target !== selectedNode.id) neighborIds.add(e.target);
    });
    const neighbors = graphData.nodes.filter(n => neighborIds.has(n.id));
    return { edges: connectedEdges, neighbors };
  }, [selectedNode, graphData]);

  const initCytoscape = useCallback(() => {
    if (!containerRef.current || filteredData.nodes.length === 0) return;

    if (cyRef.current) {
      cyRef.current.destroy();
    }

    const elements: any[] = [];

    filteredData.nodes.forEach(node => {
      const isDocument = node.type === 'document';
      elements.push({
        data: {
          id: node.id,
          label: node.label.length > 25 ? node.label.substring(0, 22) + '...' : node.label,
          fullLabel: node.label,
          type: node.type,
          category: node.category,
          content: node.content,
          color: node.color,
          nodeShape: isDocument ? 'round-rectangle' : node.type === 'concept' ? 'diamond' : 'ellipse',
          nodeSize: isDocument ? 50 : 35,
          fontSize: isDocument ? 11 : 10,
        },
      });
    });

    filteredData.edges.forEach((edge, i) => {
      elements.push({
        data: {
          id: `e_${i}`,
          source: edge.source,
          target: edge.target,
          label: edge.label,
          type: edge.type,
          weight: edge.weight,
          confidence: edge.confidence,
          color: edge.color,
          lineStyle: edge.extractionMethod === 'llm' ? 'solid' : edge.extractionMethod === 'similarity' ? 'dashed' : 'solid',
        },
      });
    });

    const cy = cytoscape({
      container: containerRef.current,
      elements,
      style: [
        {
          selector: 'node',
          style: {
            'background-color': 'data(color)',
            'label': 'data(label)',
            'text-valign': 'bottom',
            'text-halign': 'center',
            'font-size': 'data(fontSize)',
            'color': '#d1d5db',
            'text-margin-y': 6,
            'width': 'data(nodeSize)',
            'height': 'data(nodeSize)',
            'shape': 'data(nodeShape)' as any,
            'border-width': 2,
            'border-color': 'data(color)',
            'border-opacity': 0.5,
            'text-wrap': 'ellipsis',
            'text-max-width': '100px',
            'overlay-padding': 4,
          },
        },
        {
          selector: 'node:selected',
          style: {
            'border-width': 4,
            'border-color': '#f59e0b',
            'border-opacity': 1,
          },
        },
        {
          selector: 'node.highlighted',
          style: {
            'border-width': 3,
            'border-color': '#22c55e',
            'border-opacity': 1,
          },
        },
        {
          selector: 'node.dimmed',
          style: {
            'opacity': 0.25,
          },
        },
        {
          selector: 'edge',
          style: {
            'width': (ele: any) => Math.max(1, ele.data('weight') * 3),
            'line-color': 'data(color)',
            'target-arrow-color': 'data(color)',
            'target-arrow-shape': 'triangle',
            'curve-style': 'bezier',
            'opacity': (ele: any) => Math.max(0.3, ele.data('confidence') || 0.5),
            'label': 'data(label)',
            'font-size': 8,
            'color': '#9ca3af',
            'text-rotation': 'autorotate',
            'text-margin-y': -8,
            'line-style': 'data(lineStyle)' as "solid" | "dotted" | "dashed" | "double",
          },
        },
        {
          selector: 'edge.dimmed',
          style: {
            'opacity': 0.1,
          },
        },
      ],
      layout: layoutConfigs[layout],
      minZoom: 0.1,
      maxZoom: 5,
      wheelSensitivity: 0.3,
    });

    cy.on('tap', 'node', (evt) => {
      const nodeData = evt.target.data();
      const original = filteredData.nodes.find(n => n.id === nodeData.id);
      if (original) {
        setSelectedNode(original);
        cy.elements().removeClass('dimmed highlighted');
        const neighborhood = evt.target.neighborhood().add(evt.target);
        cy.elements().not(neighborhood).addClass('dimmed');
        neighborhood.addClass('highlighted');
      }
    });

    cy.on('tap', (evt) => {
      if (evt.target === cy) {
        setSelectedNode(null);
        cy.elements().removeClass('dimmed highlighted');
      }
    });

    cyRef.current = cy;
  }, [filteredData, layout]);

  useEffect(() => {
    initCytoscape();
    return () => {
      if (cyRef.current) {
        cyRef.current.destroy();
        cyRef.current = null;
      }
    };
  }, [initCytoscape]);

  const handleZoomIn = () => cyRef.current?.zoom(cyRef.current.zoom() * 1.3);
  const handleZoomOut = () => cyRef.current?.zoom(cyRef.current.zoom() / 1.3);
  const handleFit = () => cyRef.current?.fit(undefined, 50);
  const handleReset = () => {
    setSelectedNode(null);
    setSearchTerm("");
    setFilterNodeType("all");
    setFilterEdgeType("all");
    cyRef.current?.elements().removeClass('dimmed highlighted');
    cyRef.current?.fit(undefined, 50);
  };

  const handleLayoutChange = (newLayout: string) => {
    setLayout(newLayout as LayoutName);
    if (cyRef.current) {
      const config = layoutConfigs[newLayout as LayoutName];
      cyRef.current.layout(config).run();
    }
  };

  const uniqueEdgeTypes = useMemo(() => {
    if (!graphData) return [];
    const types = new Set(graphData.edges.map(e => e.type));
    return Array.from(types);
  }, [graphData]);

  const uniqueCategories = useMemo(() => {
    if (!graphData) return [];
    const cats = new Set(graphData.nodes.filter(n => n.type === 'entity').map(n => n.category));
    return Array.from(cats);
  }, [graphData]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-96 gap-2" data-testid="graph-loading">
        <Loader2 className="h-6 w-6 animate-spin" />
        <span>Loading knowledge graph...</span>
      </div>
    );
  }

  if (error || !graphData) {
    return (
      <div className="flex items-center justify-center h-96 text-muted-foreground" data-testid="graph-error">
        <Network className="h-8 w-8 mr-2 opacity-50" />
        <span>Knowledge graph data unavailable</span>
      </div>
    );
  }

  if (graphData.nodes.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-96 gap-3 text-muted-foreground" data-testid="graph-empty">
        <Network className="h-12 w-12 opacity-30" />
        <p className="text-sm">Knowledge graph is empty</p>
        <p className="text-xs opacity-70">Upload documents to the knowledge base to build the graph</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 h-full" data-testid="knowledge-graph-viewer">
      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search nodes..."
            className="pl-8"
            data-testid="input-graph-search"
          />
          {searchTerm && (
            <Button
              size="icon"
              variant="ghost"
              className="absolute right-1 top-1/2 -translate-y-1/2"
              onClick={() => setSearchTerm("")}
              data-testid="button-clear-search"
            >
              <X className="h-3 w-3" />
            </Button>
          )}
        </div>

        <Select value={filterNodeType} onValueChange={setFilterNodeType}>
          <SelectTrigger className="w-[140px]" data-testid="select-node-filter">
            <Filter className="h-3.5 w-3.5 mr-1" />
            <SelectValue placeholder="Node Type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all" data-testid="select-node-all">All Nodes</SelectItem>
            <SelectItem value="document" data-testid="select-node-document">Documents</SelectItem>
            <SelectItem value="entity" data-testid="select-node-entity">Entities</SelectItem>
            <SelectItem value="concept" data-testid="select-node-concept">Concepts</SelectItem>
            {uniqueCategories.map(cat => (
              <SelectItem key={cat} value={cat} data-testid={`select-node-${cat}`}>{CATEGORY_LABELS[cat] || cat}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={filterEdgeType} onValueChange={setFilterEdgeType}>
          <SelectTrigger className="w-[140px]" data-testid="select-edge-filter">
            <SelectValue placeholder="Edge Type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all" data-testid="select-edge-all">All Edges</SelectItem>
            {uniqueEdgeTypes.map(type => {
              const schema = graphData.edgeSchemas.find(s => s.type === type);
              return (
                <SelectItem key={type} value={type} data-testid={`select-edge-${type}`}>
                  {schema?.label || type}
                </SelectItem>
              );
            })}
          </SelectContent>
        </Select>

        <Select value={layout} onValueChange={handleLayoutChange}>
          <SelectTrigger className="w-[140px]" data-testid="select-layout">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(LAYOUT_LABELS).map(([key, label]) => (
              <SelectItem key={key} value={key} data-testid={`select-layout-${key}`}>{label}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        <div className="flex items-center gap-1">
          <Button size="icon" variant="ghost" onClick={handleZoomIn} data-testid="button-zoom-in">
            <ZoomIn className="h-4 w-4" />
          </Button>
          <Button size="icon" variant="ghost" onClick={handleZoomOut} data-testid="button-zoom-out">
            <ZoomOut className="h-4 w-4" />
          </Button>
          <Button size="icon" variant="ghost" onClick={handleFit} data-testid="button-fit">
            <Maximize2 className="h-4 w-4" />
          </Button>
          <Button size="icon" variant="ghost" onClick={handleReset} data-testid="button-reset">
            <RotateCcw className="h-4 w-4" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            onClick={() => setShowLegend(!showLegend)}
            className={`toggle-elevate ${showLegend ? 'toggle-elevated' : ''}`}
            data-testid="button-toggle-legend"
          >
            <Info className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex items-center gap-1.5 ml-auto text-xs text-muted-foreground">
          <Badge variant="secondary" className="text-xs">
            {filteredData.nodes.length} nodes
          </Badge>
          <Badge variant="secondary" className="text-xs">
            {filteredData.edges.length} edges
          </Badge>
        </div>
      </div>

      <div className="flex gap-3 flex-1 min-h-0">
        <div className="relative flex-1 rounded-md border bg-card overflow-hidden">
          <div
            ref={containerRef}
            className="w-full h-full min-h-[500px]"
            data-testid="graph-canvas"
          />

          {showLegend && (
            <div className="absolute bottom-3 left-3 bg-card/90 backdrop-blur-sm rounded-md border p-3 max-w-[220px]">
              <p className="text-xs font-medium mb-2">Node Types</p>
              <div className="flex flex-col gap-1.5 mb-3">
                {Object.entries(graphData.nodeTypeColors).map(([type, color]) => (
                  <div key={type} className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: color }} />
                    <span className="text-xs">{NODE_TYPE_LABELS[type] || type}</span>
                  </div>
                ))}
              </div>
              {uniqueCategories.length > 0 && (
                <>
                  <p className="text-xs font-medium mb-2">Entity Categories</p>
                  <div className="flex flex-col gap-1.5 mb-3">
                    {uniqueCategories.map(cat => (
                      <div key={cat} className="flex items-center gap-2">
                        <div
                          className="w-3 h-3 rounded-full"
                          style={{ backgroundColor: graphData.categoryColors[cat] || '#6b7280' }}
                        />
                        <span className="text-xs">{CATEGORY_LABELS[cat] || cat}</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
              <p className="text-xs font-medium mb-2">Edge Styles</p>
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2">
                  <div className="w-6 h-0 border-t-2 border-solid border-muted-foreground" />
                  <span className="text-xs">LLM / Pattern</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-6 h-0 border-t-2 border-dashed border-muted-foreground" />
                  <span className="text-xs">Similarity</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {selectedNode && nodeNeighborInfo && (
          <Card className="w-[280px] shrink-0">
            <CardHeader className="p-3 pb-2">
              <div className="flex items-center justify-between gap-1">
                <CardTitle className="text-sm truncate">{selectedNode.label}</CardTitle>
                <Button
                  size="icon"
                  variant="ghost"
                  className="shrink-0"
                  onClick={() => {
                    setSelectedNode(null);
                    cyRef.current?.elements().removeClass('dimmed highlighted');
                  }}
                  data-testid="button-close-detail"
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-3 pt-0">
              <div className="flex items-center gap-1.5 mb-3">
                <Badge variant="secondary" className="text-xs">
                  {NODE_TYPE_LABELS[selectedNode.type] || selectedNode.type}
                </Badge>
                {selectedNode.category && selectedNode.category !== 'unknown' && (
                  <Badge
                    variant="outline"
                    className="text-xs"
                    style={{
                      borderColor: graphData.categoryColors[selectedNode.category],
                      color: graphData.categoryColors[selectedNode.category],
                    }}
                  >
                    {CATEGORY_LABELS[selectedNode.category] || selectedNode.category}
                  </Badge>
                )}
              </div>

              {selectedNode.content && (
                <p className="text-xs text-muted-foreground mb-3 line-clamp-4">
                  {selectedNode.content}
                </p>
              )}

              <p className="text-xs font-medium mb-2">
                Connections ({nodeNeighborInfo.edges.length})
              </p>
              <ScrollArea className="max-h-[200px]">
                <div className="flex flex-col gap-1.5">
                  {nodeNeighborInfo.edges.slice(0, 20).map((edge, i) => {
                    const isOutgoing = edge.source === selectedNode.id;
                    const otherId = isOutgoing ? edge.target : edge.source;
                    const otherNode = graphData.nodes.find(n => n.id === otherId);
                    return (
                      <div key={i} className="flex items-center gap-1.5 text-xs">
                        <span className="text-muted-foreground">
                          {isOutgoing ? '\u2192' : '\u2190'}
                        </span>
                        <Badge
                          variant="outline"
                          className="text-[10px] px-1 py-0 shrink-0"
                          style={{ borderColor: edge.color, color: edge.color }}
                        >
                          {edge.label}
                        </Badge>
                        <span className="truncate">
                          {otherNode?.label || otherId}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </ScrollArea>

              {nodeNeighborInfo.neighbors.length > 0 && (
                <>
                  <p className="text-xs font-medium mt-3 mb-2">
                    Neighbors ({nodeNeighborInfo.neighbors.length})
                  </p>
                  <ScrollArea className="max-h-[150px]">
                    <div className="flex flex-wrap gap-1">
                      {nodeNeighborInfo.neighbors.slice(0, 15).map(n => (
                        <Badge
                          key={n.id}
                          variant="secondary"
                          className="text-[10px] cursor-pointer"
                          onClick={() => {
                            setSelectedNode(n);
                            const cyNode = cyRef.current?.getElementById(n.id);
                            if (cyNode) {
                              cyRef.current?.elements().removeClass('dimmed highlighted');
                              const neighborhood = cyNode.neighborhood().add(cyNode);
                              cyRef.current?.elements().not(neighborhood).addClass('dimmed');
                              neighborhood.addClass('highlighted');
                            }
                          }}
                          data-testid={`badge-neighbor-${n.id}`}
                        >
                          {n.label.length > 15 ? n.label.substring(0, 12) + '...' : n.label}
                        </Badge>
                      ))}
                    </div>
                  </ScrollArea>
                </>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
