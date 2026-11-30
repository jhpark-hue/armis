import { createContext, useContext, useState, useCallback, useRef, type ReactNode } from 'react';
import { type AssistantMode, type AssistantModeConfig, ASSISTANT_MODES, detectAssistantMode } from '@shared/assistant-modes';

type ModeChangeCallback = (newMode: AssistantMode, oldMode: AssistantMode) => void;

interface AssistantModeContextType {
  currentMode: AssistantMode;
  modeConfig: AssistantModeConfig;
  setMode: (mode: AssistantMode) => void;
  checkAndSwitchMode: (input: string) => { switched: boolean; newMode: AssistantMode | null };
  resetToDefault: () => void;
  setOnModeChangeCallback: (callback: ModeChangeCallback | null) => void;
}

const AssistantModeContext = createContext<AssistantModeContextType | null>(null);

interface AssistantModeProviderProps {
  children: ReactNode;
}

export function AssistantModeProvider({ children }: AssistantModeProviderProps) {
  const [currentMode, setCurrentMode] = useState<AssistantMode>('sr_assistant');
  const modeChangeCallbackRef = useRef<ModeChangeCallback | null>(null);
  const currentModeRef = useRef<AssistantMode>('sr_assistant');

  // currentMode 변경 시 ref도 동기화
  currentModeRef.current = currentMode;

  const setOnModeChangeCallback = useCallback((callback: ModeChangeCallback | null) => {
    modeChangeCallbackRef.current = callback;
  }, []);

  const setMode = useCallback((mode: AssistantMode) => {
    const oldMode = currentModeRef.current;
    if (mode !== oldMode) {
      currentModeRef.current = mode;
      setCurrentMode(mode);
      // 모드 변경 시 콜백 호출 (대화 초기화 등)
      if (modeChangeCallbackRef.current) {
        modeChangeCallbackRef.current(mode, oldMode);
      }
    }
  }, []);

  const checkAndSwitchMode = useCallback((input: string): { switched: boolean; newMode: AssistantMode | null } => {
    const detectedMode = detectAssistantMode(input);
    if (detectedMode && detectedMode !== currentModeRef.current) {
      const oldMode = currentModeRef.current;
      currentModeRef.current = detectedMode;
      setCurrentMode(detectedMode);
      if (modeChangeCallbackRef.current) {
        modeChangeCallbackRef.current(detectedMode, oldMode);
      }
      return { switched: true, newMode: detectedMode };
    }
    return { switched: false, newMode: null };
  }, []);

  const resetToDefault = useCallback(() => {
    currentModeRef.current = 'sr_assistant';
    setCurrentMode('sr_assistant');
  }, []);

  const modeConfig = ASSISTANT_MODES[currentMode];

  return (
    <AssistantModeContext.Provider
      value={{
        currentMode,
        modeConfig,
        setMode,
        checkAndSwitchMode,
        resetToDefault,
        setOnModeChangeCallback
      }}
    >
      {children}
    </AssistantModeContext.Provider>
  );
}

export function useAssistantMode() {
  const context = useContext(AssistantModeContext);
  if (!context) {
    throw new Error('useAssistantMode must be used within an AssistantModeProvider');
  }
  return context;
}
