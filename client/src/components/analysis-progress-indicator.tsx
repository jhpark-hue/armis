import { useState, useEffect } from "react";
import { useAnalysisProgress, type AnalysisTask } from "@/contexts/analysis-progress-context";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { 
  Activity, 
  CheckCircle2, 
  XCircle, 
  Loader2,
  ChevronDown,
  X
} from "lucide-react";
import { cn } from "@/lib/utils";

function formatElapsedTime(startedAt: Date): string {
  const elapsed = Math.floor((Date.now() - startedAt.getTime()) / 1000);
  if (elapsed < 60) return `${elapsed}초`;
  const mins = Math.floor(elapsed / 60);
  const secs = elapsed % 60;
  return `${mins}분 ${secs}초`;
}

function TaskItem({ task, onRemove }: { task: AnalysisTask; onRemove: () => void }) {
  const [elapsed, setElapsed] = useState("");

  useEffect(() => {
    if (task.status === "running") {
      const interval = setInterval(() => {
        setElapsed(formatElapsedTime(task.startedAt));
      }, 1000);
      return () => clearInterval(interval);
    }
  }, [task.status, task.startedAt]);

  return (
    <div className="p-3 border-b last:border-b-0" data-testid={`task-item-${task.id}`}>
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2 flex-1 min-w-0">
          {task.status === "running" && (
            <Loader2 className="w-4 h-4 animate-spin text-primary flex-shrink-0" />
          )}
          {task.status === "completed" && (
            <CheckCircle2 className="w-4 h-4 text-green-500 flex-shrink-0" />
          )}
          {task.status === "failed" && (
            <XCircle className="w-4 h-4 text-destructive flex-shrink-0" />
          )}
          <span className="text-sm font-medium truncate">{task.title}</span>
        </div>
        {task.status !== "running" && (
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 flex-shrink-0"
            onClick={onRemove}
            data-testid="button-remove-task"
          >
            <X className="w-3 h-3" />
          </Button>
        )}
      </div>
      
      {task.status === "running" && (
        <>
          <div className="flex items-center justify-between text-xs text-muted-foreground mb-1">
            <span>{task.type} 분석 진행 중</span>
            <span>{task.progress}%</span>
          </div>
          <Progress value={task.progress} className="h-1.5" />
          <div className="text-xs text-muted-foreground mt-1">
            경과 시간: {elapsed}
          </div>
        </>
      )}
      
      {task.status === "completed" && (
        <div className="text-xs text-green-600 dark:text-green-400">
          분석 완료 - LLM 결과 생성됨
        </div>
      )}
      
      {task.status === "failed" && (
        <div className="text-xs text-destructive">
          오류: {task.error}
        </div>
      )}
    </div>
  );
}

export function AnalysisProgressIndicator() {
  const { tasks, activeTask, removeTask, clearCompletedTasks } = useAnalysisProgress();
  const [isOpen, setIsOpen] = useState(false);

  const runningCount = tasks.filter(t => t.status === "running").length;
  const completedCount = tasks.filter(t => t.status === "completed").length;
  const failedCount = tasks.filter(t => t.status === "failed").length;

  if (tasks.length === 0) {
    return null;
  }

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={cn(
            "gap-2 relative",
            activeTask && "border-primary animate-pulse"
          )}
          data-testid="button-analysis-progress"
        >
          {activeTask ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span className="hidden sm:inline max-w-[150px] truncate">
                {activeTask.title}
              </span>
              <Badge variant="secondary" className="text-xs">
                {activeTask.progress}%
              </Badge>
            </>
          ) : (
            <>
              <Activity className="w-4 h-4" />
              <span className="hidden sm:inline">분석 작업</span>
              {completedCount > 0 && (
                <Badge variant="default" className="bg-green-500 text-xs">
                  {completedCount}
                </Badge>
              )}
              {failedCount > 0 && (
                <Badge variant="destructive" className="text-xs">
                  {failedCount}
                </Badge>
              )}
            </>
          )}
          <ChevronDown className="w-3 h-3" />
        </Button>
      </PopoverTrigger>
      
      <PopoverContent 
        className="w-80 p-0" 
        align="end"
        data-testid="popover-analysis-tasks"
      >
        <div className="p-3 border-b flex items-center justify-between">
          <h4 className="font-semibold text-sm">통계 분석 작업</h4>
          {completedCount + failedCount > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="text-xs h-7"
              onClick={clearCompletedTasks}
              data-testid="button-clear-completed"
            >
              완료 항목 지우기
            </Button>
          )}
        </div>
        
        <div className="max-h-[300px] overflow-y-auto">
          {tasks.length === 0 ? (
            <div className="p-4 text-center text-muted-foreground text-sm">
              진행 중인 분석 작업이 없습니다.
            </div>
          ) : (
            tasks.map(task => (
              <TaskItem
                key={task.id}
                task={task}
                onRemove={() => removeTask(task.id)}
              />
            ))
          )}
        </div>
        
        {runningCount > 0 && (
          <div className="p-3 border-t bg-muted/50 text-xs text-muted-foreground">
            분석 중에도 다른 질문을 할 수 있습니다.
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
