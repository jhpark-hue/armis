import { useState, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";
import { 
  GitBranch, 
  GitCommit, 
  GitMerge, 
  ArrowRight, 
  Plus, 
  Minus, 
  Edit3, 
  FileText,
  Calendar,
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Layers,
  Network
} from "lucide-react";

interface ChangeNode {
  id: string;
  name: string;
  nodeType: string;
  weekNumber: number;
  changeType: "added" | "modified" | "deleted" | "unchanged";
  properties?: Record<string, any>;
}

interface ChangeEdge {
  source: string;
  target: string;
  label?: string;
  type?: string;
}

interface DocumentChange {
  weekNumber: number;
  documentId: string;
  documentName: string;
  changes: {
    added: ChangeNode[];
    modified: ChangeNode[];
    deleted: ChangeNode[];
  };
  summary?: string;
}

export interface DocumentChangeTimelineProps {
  nodes: ChangeNode[];
  edges: ChangeEdge[];
  fromWeek: number;
  toWeek: number;
  onNodeClick?: (node: ChangeNode) => void;
}

const changeTypeColors = {
  added: { bg: "bg-green-100 dark:bg-green-900/30", text: "text-green-700 dark:text-green-400", border: "border-green-500" },
  modified: { bg: "bg-amber-100 dark:bg-amber-900/30", text: "text-amber-700 dark:text-amber-400", border: "border-amber-500" },
  deleted: { bg: "bg-red-100 dark:bg-red-900/30", text: "text-red-700 dark:text-red-400", border: "border-red-500" },
  unchanged: { bg: "bg-gray-100 dark:bg-gray-800", text: "text-gray-600 dark:text-gray-400", border: "border-gray-400" },
};

const nodeTypeIcons: Record<string, typeof FileText> = {
  project: Layers,
  system: Network,
  team: GitBranch,
  task: FileText,
  issue: AlertTriangle,
  metric: TrendingUp,
  milestone: CheckCircle2,
};

export function DocumentChangeTimeline({
  nodes,
  edges,
  fromWeek,
  toWeek,
  onNodeClick,
}: DocumentChangeTimelineProps) {
  const [viewMode, setViewMode] = useState<"timeline" | "diff" | "graph">("timeline");
  const [selectedWeek, setSelectedWeek] = useState<number | null>(null);
  const [compareWeeks, setCompareWeeks] = useState<{ from: number; to: number } | null>(null);

  const weekRange = useMemo(() => {
    const weeks: number[] = [];
    for (let w = fromWeek; w <= toWeek; w++) {
      weeks.push(w);
    }
    return weeks;
  }, [fromWeek, toWeek]);

  const nodesByWeek = useMemo(() => {
    const grouped: Record<number, ChangeNode[]> = {};
    nodes.forEach(node => {
      const week = node.weekNumber || fromWeek;
      if (!grouped[week]) grouped[week] = [];
      grouped[week].push(node);
    });
    return grouped;
  }, [nodes, fromWeek]);

  const changesByWeek = useMemo(() => {
    const changes: Record<number, { added: ChangeNode[]; modified: ChangeNode[]; deleted: ChangeNode[] }> = {};
    weekRange.forEach(week => {
      const weekNodes = nodesByWeek[week] || [];
      changes[week] = {
        added: weekNodes.filter(n => n.changeType === "added"),
        modified: weekNodes.filter(n => n.changeType === "modified"),
        deleted: weekNodes.filter(n => n.changeType === "deleted"),
      };
    });
    return changes;
  }, [nodesByWeek, weekRange]);

  const totalChanges = useMemo(() => {
    return {
      added: nodes.filter(n => n.changeType === "added").length,
      modified: nodes.filter(n => n.changeType === "modified").length,
      deleted: nodes.filter(n => n.changeType === "deleted").length,
    };
  }, [nodes]);

  const getNodeIcon = (nodeType: string) => {
    const IconComponent = nodeTypeIcons[nodeType] || FileText;
    return IconComponent;
  };

  const renderTimelineView = () => (
    <div className="relative">
      <div className="absolute left-8 top-0 bottom-0 w-0.5 bg-border" />
      
      <div className="space-y-6">
        {weekRange.map((week, index) => {
          const weekChanges = changesByWeek[week];
          const hasChanges = weekChanges.added.length > 0 || weekChanges.modified.length > 0 || weekChanges.deleted.length > 0;
          const isSelected = selectedWeek === week;

          return (
            <div 
              key={week} 
              className={`relative pl-16 ${isSelected ? 'ring-2 ring-primary rounded-lg' : ''}`}
              data-testid={`timeline-week-${week}`}
            >
              <div 
                className={`absolute left-6 w-5 h-5 rounded-full border-2 ${
                  hasChanges ? 'bg-primary border-primary' : 'bg-background border-muted-foreground'
                } flex items-center justify-center cursor-pointer transition-transform`}
                onClick={() => setSelectedWeek(isSelected ? null : week)}
                data-testid={`timeline-dot-week-${week}`}
              >
                {hasChanges && <GitCommit className="w-3 h-3 text-primary-foreground" />}
              </div>

              <Card className={`${hasChanges ? 'border-primary/30' : ''} transition-all`}>
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-base flex items-center gap-2">
                      <Calendar className="w-4 h-4" />
                      {week}주차
                    </CardTitle>
                    <div className="flex items-center gap-2">
                      {weekChanges.added.length > 0 && (
                        <Badge variant="outline" className="bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400 border-green-300" data-testid={`badge-week-${week}-added`}>
                          <Plus className="w-3 h-3 mr-1" />
                          {weekChanges.added.length}
                        </Badge>
                      )}
                      {weekChanges.modified.length > 0 && (
                        <Badge variant="outline" className="bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400 border-amber-300" data-testid={`badge-week-${week}-modified`}>
                          <Edit3 className="w-3 h-3 mr-1" />
                          {weekChanges.modified.length}
                        </Badge>
                      )}
                      {weekChanges.deleted.length > 0 && (
                        <Badge variant="outline" className="bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400 border-red-300" data-testid={`badge-week-${week}-deleted`}>
                          <Minus className="w-3 h-3 mr-1" />
                          {weekChanges.deleted.length}
                        </Badge>
                      )}
                      {!hasChanges && (
                        <Badge variant="secondary" data-testid={`badge-week-${week}-nochange`}>변경 없음</Badge>
                      )}
                    </div>
                  </div>
                </CardHeader>
                
                {hasChanges && (
                  <CardContent className="pt-0">
                    <div className="space-y-3">
                      {weekChanges.added.length > 0 && (
                        <div className="space-y-1">
                          <div className="text-xs font-medium text-green-600 dark:text-green-400 flex items-center gap-1">
                            <Plus className="w-3 h-3" /> 추가된 항목
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {weekChanges.added.slice(0, 5).map(node => {
                              const IconComp = getNodeIcon(node.nodeType);
                              return (
                                <Badge 
                                  key={node.id} 
                                  variant="outline"
                                  className="bg-green-50 dark:bg-green-900/20 cursor-pointer"
                                  onClick={() => onNodeClick?.(node)}
                                  data-testid={`node-added-${node.id}`}
                                >
                                  <IconComp className="w-3 h-3 mr-1" />
                                  {node.name.length > 15 ? node.name.substring(0, 15) + '...' : node.name}
                                </Badge>
                              );
                            })}
                            {weekChanges.added.length > 5 && (
                              <Badge variant="secondary" data-testid={`badge-week-${week}-added-more`}>+{weekChanges.added.length - 5} 더보기</Badge>
                            )}
                          </div>
                        </div>
                      )}
                      
                      {weekChanges.modified.length > 0 && (
                        <div className="space-y-1">
                          <div className="text-xs font-medium text-amber-600 dark:text-amber-400 flex items-center gap-1">
                            <Edit3 className="w-3 h-3" /> 수정된 항목
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {weekChanges.modified.slice(0, 5).map(node => {
                              const IconComp = getNodeIcon(node.nodeType);
                              return (
                                <Badge 
                                  key={node.id} 
                                  variant="outline"
                                  className="bg-amber-50 dark:bg-amber-900/20 cursor-pointer"
                                  onClick={() => onNodeClick?.(node)}
                                  data-testid={`node-modified-${node.id}`}
                                >
                                  <IconComp className="w-3 h-3 mr-1" />
                                  {node.name.length > 15 ? node.name.substring(0, 15) + '...' : node.name}
                                </Badge>
                              );
                            })}
                            {weekChanges.modified.length > 5 && (
                              <Badge variant="secondary" data-testid={`badge-week-${week}-modified-more`}>+{weekChanges.modified.length - 5} 더보기</Badge>
                            )}
                          </div>
                        </div>
                      )}
                      
                      {weekChanges.deleted.length > 0 && (
                        <div className="space-y-1">
                          <div className="text-xs font-medium text-red-600 dark:text-red-400 flex items-center gap-1">
                            <Minus className="w-3 h-3" /> 삭제된 항목
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {weekChanges.deleted.slice(0, 5).map(node => {
                              const IconComp = getNodeIcon(node.nodeType);
                              return (
                                <Badge 
                                  key={node.id} 
                                  variant="outline"
                                  className="bg-red-50 dark:bg-red-900/20 cursor-pointer line-through"
                                  onClick={() => onNodeClick?.(node)}
                                  data-testid={`node-deleted-${node.id}`}
                                >
                                  <IconComp className="w-3 h-3 mr-1" />
                                  {node.name.length > 15 ? node.name.substring(0, 15) + '...' : node.name}
                                </Badge>
                              );
                            })}
                            {weekChanges.deleted.length > 5 && (
                              <Badge variant="secondary" data-testid={`badge-week-${week}-deleted-more`}>+{weekChanges.deleted.length - 5} 더보기</Badge>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </CardContent>
                )}
              </Card>
            </div>
          );
        })}
      </div>
    </div>
  );

  const renderDiffView = () => {
    const fromWeekData = compareWeeks ? nodesByWeek[compareWeeks.from] || [] : [];
    const toWeekData = compareWeeks ? nodesByWeek[compareWeeks.to] || [] : [];
    
    const fromIds = new Set(fromWeekData.map(n => n.id));
    const toIds = new Set(toWeekData.map(n => n.id));
    
    const added = toWeekData.filter(n => !fromIds.has(n.id));
    const removed = fromWeekData.filter(n => !toIds.has(n.id));
    const common = toWeekData.filter(n => fromIds.has(n.id));

    return (
      <div className="space-y-4">
        <div className="flex items-center gap-4 flex-wrap">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium">비교 대상:</span>
            <Select 
              value={compareWeeks?.from?.toString() || ""} 
              onValueChange={(v) => setCompareWeeks(prev => ({ from: parseInt(v), to: prev?.to || toWeek }))}
            >
              <SelectTrigger className="w-24" data-testid="select-diff-from">
                <SelectValue placeholder="시작" />
              </SelectTrigger>
              <SelectContent>
                {weekRange.map(w => (
                  <SelectItem key={w} value={w.toString()}>{w}주차</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <ArrowRight className="w-4 h-4" />
            <Select 
              value={compareWeeks?.to?.toString() || ""} 
              onValueChange={(v) => setCompareWeeks(prev => ({ from: prev?.from || fromWeek, to: parseInt(v) }))}
            >
              <SelectTrigger className="w-24" data-testid="select-diff-to">
                <SelectValue placeholder="종료" />
              </SelectTrigger>
              <SelectContent>
                {weekRange.map(w => (
                  <SelectItem key={w} value={w.toString()}>{w}주차</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {compareWeeks && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base flex items-center gap-2">
                  <Clock className="w-4 h-4" />
                  {compareWeeks.from}주차 상태
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  {fromWeekData.length === 0 ? (
                    <p className="text-sm text-muted-foreground">데이터 없음</p>
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {fromWeekData.map(node => {
                        const isRemoved = !toIds.has(node.id);
                        const IconComp = getNodeIcon(node.nodeType);
                        return (
                          <Badge 
                            key={node.id}
                            variant="outline"
                            className={isRemoved ? 'bg-red-50 dark:bg-red-900/20 line-through' : ''}
                          >
                            <IconComp className="w-3 h-3 mr-1" />
                            {node.name.length > 12 ? node.name.substring(0, 12) + '...' : node.name}
                            {isRemoved && <Minus className="w-3 h-3 ml-1 text-red-500" />}
                          </Badge>
                        );
                      })}
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base flex items-center gap-2">
                  <Clock className="w-4 h-4" />
                  {compareWeeks.to}주차 상태
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  {toWeekData.length === 0 ? (
                    <p className="text-sm text-muted-foreground">데이터 없음</p>
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {toWeekData.map(node => {
                        const isAdded = !fromIds.has(node.id);
                        const IconComp = getNodeIcon(node.nodeType);
                        return (
                          <Badge 
                            key={node.id}
                            variant="outline"
                            className={isAdded ? 'bg-green-50 dark:bg-green-900/20' : ''}
                          >
                            <IconComp className="w-3 h-3 mr-1" />
                            {node.name.length > 12 ? node.name.substring(0, 12) + '...' : node.name}
                            {isAdded && <Plus className="w-3 h-3 ml-1 text-green-500" />}
                          </Badge>
                        );
                      })}
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {compareWeeks && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">변경 요약</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-3 gap-4 text-center">
                <div className="p-3 rounded-lg bg-green-50 dark:bg-green-900/20" data-testid="diff-summary-added">
                  <div className="text-2xl font-bold text-green-600">{added.length}</div>
                  <div className="text-xs text-green-600">추가</div>
                </div>
                <div className="p-3 rounded-lg bg-gray-50 dark:bg-gray-800" data-testid="diff-summary-common">
                  <div className="text-2xl font-bold text-gray-600">{common.length}</div>
                  <div className="text-xs text-gray-600">유지</div>
                </div>
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-900/20" data-testid="diff-summary-removed">
                  <div className="text-2xl font-bold text-red-600">{removed.length}</div>
                  <div className="text-xs text-red-600">삭제</div>
                </div>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    );
  };

  const renderFlowView = () => {
    const nodesByType = nodes.reduce((acc, node) => {
      if (!acc[node.nodeType]) acc[node.nodeType] = [];
      acc[node.nodeType].push(node);
      return acc;
    }, {} as Record<string, ChangeNode[]>);

    return (
      <div className="space-y-4">
        <ScrollArea className="w-full">
          <div className="flex gap-4 pb-4 min-w-max">
            {weekRange.map((week, idx) => (
              <div key={week} className="flex flex-col items-center">
                <div className="flex items-center gap-2 mb-4">
                  <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold ${
                    (changesByWeek[week]?.added.length || 0) + (changesByWeek[week]?.modified.length || 0) > 0
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground'
                  }`}>
                    {week}
                  </div>
                  {idx < weekRange.length - 1 && (
                    <div className="w-16 h-0.5 bg-border" />
                  )}
                </div>
                <Card className="w-48 min-h-32">
                  <CardContent className="p-3">
                    <div className="text-xs font-medium mb-2">{week}주차</div>
                    <div className="space-y-1 text-xs">
                      {changesByWeek[week]?.added.length > 0 && (
                        <div className="flex items-center gap-1 text-green-600">
                          <Plus className="w-3 h-3" />
                          <span>{changesByWeek[week].added.length} 추가</span>
                        </div>
                      )}
                      {changesByWeek[week]?.modified.length > 0 && (
                        <div className="flex items-center gap-1 text-amber-600">
                          <Edit3 className="w-3 h-3" />
                          <span>{changesByWeek[week].modified.length} 수정</span>
                        </div>
                      )}
                      {changesByWeek[week]?.deleted.length > 0 && (
                        <div className="flex items-center gap-1 text-red-600">
                          <Minus className="w-3 h-3" />
                          <span>{changesByWeek[week].deleted.length} 삭제</span>
                        </div>
                      )}
                      {!changesByWeek[week]?.added.length && 
                       !changesByWeek[week]?.modified.length && 
                       !changesByWeek[week]?.deleted.length && (
                        <span className="text-muted-foreground">변경 없음</span>
                      )}
                    </div>
                  </CardContent>
                </Card>
              </div>
            ))}
          </div>
          <ScrollBar orientation="horizontal" />
        </ScrollArea>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {Object.entries(nodesByType).map(([type, typeNodes]) => {
            const IconComp = getNodeIcon(type);
            const addedCount = typeNodes.filter(n => n.changeType === 'added').length;
            const modifiedCount = typeNodes.filter(n => n.changeType === 'modified').length;
            
            return (
              <Card key={type}>
                <CardContent className="p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <IconComp className="w-5 h-5 text-primary" />
                    <span className="font-medium capitalize">{type}</span>
                  </div>
                  <div className="text-2xl font-bold">{typeNodes.length}</div>
                  <div className="text-xs text-muted-foreground mt-1">
                    {addedCount > 0 && <span className="text-green-600">+{addedCount} </span>}
                    {modifiedCount > 0 && <span className="text-amber-600">~{modifiedCount}</span>}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>
    );
  };

  if (nodes.length === 0) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-muted-foreground">
          선택한 기간에 변경된 문서가 없습니다.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <CardTitle className="text-lg flex items-center gap-2">
              <GitBranch className="w-5 h-5" />
              문서 변경 추적 ({fromWeek}~{toWeek}주차)
            </CardTitle>
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-2 text-sm">
                <Badge variant="outline" className="bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400" data-testid="badge-total-added">
                  <Plus className="w-3 h-3 mr-1" />
                  {totalChanges.added}
                </Badge>
                <Badge variant="outline" className="bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400" data-testid="badge-total-modified">
                  <Edit3 className="w-3 h-3 mr-1" />
                  {totalChanges.modified}
                </Badge>
                <Badge variant="outline" className="bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400" data-testid="badge-total-deleted">
                  <Minus className="w-3 h-3 mr-1" />
                  {totalChanges.deleted}
                </Badge>
              </div>
            </div>
          </div>
        </CardHeader>
        <CardContent className="pt-0">
          <Tabs value={viewMode} onValueChange={(v) => setViewMode(v as typeof viewMode)}>
            <TabsList className="mb-4">
              <TabsTrigger value="timeline" data-testid="tab-timeline">
                <Calendar className="w-4 h-4 mr-1" />
                타임라인
              </TabsTrigger>
              <TabsTrigger value="diff" data-testid="tab-diff">
                <GitMerge className="w-4 h-4 mr-1" />
                비교 분석
              </TabsTrigger>
              <TabsTrigger value="graph" data-testid="tab-flow">
                <Network className="w-4 h-4 mr-1" />
                흐름도
              </TabsTrigger>
            </TabsList>
            
            <TabsContent value="timeline" className="mt-0">
              {renderTimelineView()}
            </TabsContent>
            
            <TabsContent value="diff" className="mt-0">
              {renderDiffView()}
            </TabsContent>
            
            <TabsContent value="graph" className="mt-0">
              {renderFlowView()}
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </div>
  );
}
