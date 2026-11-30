import { createContext, useContext, useState, useCallback, type ReactNode } from "react";

export interface AnalysisTask {
  id: string;
  type: string;
  title: string;
  progress: number;
  status: "pending" | "running" | "completed" | "failed";
  startedAt: Date;
  completedAt?: Date;
  error?: string;
  result?: any;
}

interface AnalysisProgressContextType {
  tasks: AnalysisTask[];
  activeTask: AnalysisTask | null;
  addTask: (task: Omit<AnalysisTask, "id" | "startedAt" | "status" | "progress">) => string;
  updateTask: (id: string, updates: Partial<AnalysisTask>) => void;
  completeTask: (id: string, result?: any) => void;
  failTask: (id: string, error: string) => void;
  removeTask: (id: string) => void;
  clearCompletedTasks: () => void;
}

const AnalysisProgressContext = createContext<AnalysisProgressContextType | null>(null);

export function AnalysisProgressProvider({ children }: { children: ReactNode }) {
  const [tasks, setTasks] = useState<AnalysisTask[]>([]);

  const addTask = useCallback((taskData: Omit<AnalysisTask, "id" | "startedAt" | "status" | "progress">) => {
    const id = `analysis-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    const newTask: AnalysisTask = {
      ...taskData,
      id,
      status: "running",
      progress: 0,
      startedAt: new Date(),
    };
    setTasks(prev => [...prev, newTask]);
    return id;
  }, []);

  const updateTask = useCallback((id: string, updates: Partial<AnalysisTask>) => {
    setTasks(prev => prev.map(task => 
      task.id === id ? { ...task, ...updates } : task
    ));
  }, []);

  const completeTask = useCallback((id: string, result?: any) => {
    setTasks(prev => prev.map(task => 
      task.id === id ? { 
        ...task, 
        status: "completed", 
        progress: 100, 
        completedAt: new Date(),
        result 
      } : task
    ));
  }, []);

  const failTask = useCallback((id: string, error: string) => {
    setTasks(prev => prev.map(task => 
      task.id === id ? { 
        ...task, 
        status: "failed", 
        error,
        completedAt: new Date() 
      } : task
    ));
  }, []);

  const removeTask = useCallback((id: string) => {
    setTasks(prev => prev.filter(task => task.id !== id));
  }, []);

  const clearCompletedTasks = useCallback(() => {
    setTasks(prev => prev.filter(task => task.status === "running" || task.status === "pending"));
  }, []);

  const activeTask = tasks.find(t => t.status === "running") || null;

  return (
    <AnalysisProgressContext.Provider value={{
      tasks,
      activeTask,
      addTask,
      updateTask,
      completeTask,
      failTask,
      removeTask,
      clearCompletedTasks,
    }}>
      {children}
    </AnalysisProgressContext.Provider>
  );
}

export function useAnalysisProgress() {
  const context = useContext(AnalysisProgressContext);
  if (!context) {
    throw new Error("useAnalysisProgress must be used within AnalysisProgressProvider");
  }
  return context;
}
