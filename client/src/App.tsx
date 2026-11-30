import { useState, useCallback, useEffect, useRef } from "react";
import { Switch, Route } from "wouter";
import { queryClient, apiRequest, safeJsonParse } from "./lib/queryClient";
import { QueryClientProvider, useQuery, useMutation } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/components/theme-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { ResizableAppSidebar } from "@/components/resizable-app-sidebar";
import { UploadedFileInfo, FileUploadOptions } from "@/components/file-upload-section";
import { AnalysisProgressProvider } from "@/contexts/analysis-progress-context";
import { ChatInputProvider } from "@/contexts/chat-input-context";
import { AssistantModeProvider, useAssistantMode } from "@/contexts/assistant-mode-context";
import { AnalysisProgressIndicator } from "@/components/analysis-progress-indicator";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelLeftClose, PanelLeft, MessageSquare, LayoutDashboard, GitBranch, TrendingUp, Settings, BookOpen, LogOut, FileText, Network } from "lucide-react";
import { Link, useLocation } from "wouter";
import type { ImperativePanelHandle } from "react-resizable-panels";
import { useToast } from "@/hooks/use-toast";
import ChatPage from "@/pages/chat";
import AdminPage from "@/pages/admin";
import DashboardPage from "@/pages/dashboard";
import WorkflowPage from "@/pages/workflow";
import PredictionPage from "@/pages/prediction";
import KnowledgeBasePage from "@/pages/knowledge-base";
import DocumentWriterPage from "@/pages/document-writer";
import LanguagePipelinePage from "@/pages/language-pipeline";
import NotFound from "@/pages/not-found";
import { OnboardingOverlay } from "@/components/onboarding-overlay";
import { ErrorBoundary } from "@/components/error-boundary";
import { browserChatHistoryKey, readBrowserChatHistory, saveBrowserChatHistory, type BrowserChatHistory, type BrowserChatMessage } from "@/lib/browser-chat-history";
import { openAccountChatHistory, type AccountChatHistory } from "@/lib/account-chat-history";

interface Visitor {
  id: string;
  name: string;
  ipAddress: string;
  lastVisit: string;
  visitCount: number;
}

type Message = BrowserChatMessage & { visualization?: any };

interface Conversation {
  id: string;
  title: string;
  timestamp: string;
  analysisType?: string;
  messages: Message[];
}

const LOGIN_PROMPT_MESSAGE: Message = {
  id: "1",
  role: "assistant",
  content: "로그인을 하시겠습니까? 로그인을 하실 경우 '로그인' 이라고 채팅창에 입력해 주세요. 로그인 없이 이용하실 경우 바로 질문해 주시면 됩니다.",
};

const NAME_INPUT_MESSAGE: Message = {
  id: "2",
  role: "assistant",
  content: "성명을 입력해 주세요.",
};

const getWelcomeMessage = (name: string, isReturning: boolean): Message => ({
  id: `welcome-${Date.now()}`,
  role: "assistant",
  content: isReturning 
    ? `안녕하세요, ${name}님! 통계 비서입니다. 무엇을 도와드릴까요?`
    : `안녕하세요, ${name}님! 통계 비서입니다. 성공적으로 로그인되었습니다. 무엇을 도와드릴까요?`,
});

const INITIAL_MESSAGE: Message = {
  id: "1",
  role: "assistant",
  content: "안녕하세요. SR 통계 비서입니다. 무엇을 도와드릴까요?",
};

// 브라우저별 고유 방문자 토큰 (localStorage에 저장, IP 대신 사용)
const VISITOR_TOKEN_KEY = 'visitor_token';
const ADMIN_CHAT_TOKEN_KEY = "admin_chat_token";
const getOrCreateBrowserToken = (key: string): string => {
  try {
    let token = localStorage.getItem(key);
    if (!token) {
      token = crypto.randomUUID();
      localStorage.setItem(key, token);
    }
    return token;
  } catch {
    return crypto.randomUUID();
  }
};
const getOrCreateVisitorToken = () => getOrCreateBrowserToken(VISITOR_TOKEN_KEY);

const getStorageKey = (conversationId: string) => `conversation-${conversationId}-files`;
const newConversationId = () => `conv-${crypto.randomUUID?.() ?? Date.now()}`;

function conversationsForHistory({ conversations, activeConversationId, currentMessages }: BrowserChatHistory) {
  if (!currentMessages.some(message => message.role === "user")) return conversations;
  const current = conversations.find(conversation => conversation.id === activeConversationId);
  const active = {
    id: activeConversationId,
    title: currentMessages.find(message => message.role === "user")?.content.slice(0, 30) || "새 대화",
    timestamp: "방금 전",
    ...current,
    messages: currentMessages,
  };
  return current
    ? conversations.map(conversation => conversation.id === active.id ? active : conversation)
    : [active, ...conversations];
}

const saveFilesToStorage = (conversationId: string, files: UploadedFileInfo[]) => {
  try {
    sessionStorage.setItem(getStorageKey(conversationId), JSON.stringify(files));
  } catch (error) {
    console.error('Failed to save files to storage:', error);
  }
};

const loadFilesFromStorage = (conversationId: string): UploadedFileInfo[] => {
  try {
    const stored = sessionStorage.getItem(getStorageKey(conversationId));
    return stored ? JSON.parse(stored) : [];
  } catch (error) {
    console.error('Failed to load files from storage:', error);
    return [];
  }
};

// Embed 모드 감지 (URL에 ?embed=true가 있으면 헤더/네비게이션 없이 콘텐츠만 표시)
function getIsEmbedMode(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('embed') === 'true';
}

// 모듈별 메타데이터 (파비콘, 제목)
const moduleMetadata: Record<string, { favicon: string; title: string }> = {
  '/dashboard': { favicon: '/favicon-dashboard.svg', title: '대시보드 | AI 빅데이터 분석' },
  '/workflow': { favicon: '/favicon-workflow.svg', title: '워크플로우 | AI 빅데이터 분석' },
  '/prediction': { favicon: '/favicon-prediction.svg', title: '예측 분석 | AI 빅데이터 분석' },
  '/knowledge-base': { favicon: '/favicon-knowledge.svg', title: '지식베이스 | AI 빅데이터 분석' },
};

// Embed 모드용 간소화된 레이아웃 (별도 컴포넌트)
function EmbedApp() {
  const [location] = useLocation();
  
  // 모듈별 파비콘 및 제목 동적 변경
  useEffect(() => {
    const meta = moduleMetadata[location];
    if (meta) {
      // 파비콘 변경
      const link = document.querySelector("link[rel='icon']") as HTMLLinkElement;
      if (link) {
        link.href = meta.favicon;
      }
      // 제목 변경
      document.title = meta.title;
    }
  }, [location]);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <ThemeProvider>
          <div className="h-screen w-full overflow-auto" data-testid="embed-layout">
            <Switch>
              <Route path="/dashboard">
                <ErrorBoundary fallbackLabel="대시보드를 불러올 수 없습니다.">
                  <DashboardPage />
                </ErrorBoundary>
              </Route>
              <Route path="/workflow">
                <ErrorBoundary fallbackLabel="워크플로우를 불러올 수 없습니다.">
                  <WorkflowPage />
                </ErrorBoundary>
              </Route>
              <Route path="/prediction">
                <ErrorBoundary fallbackLabel="예측 분석을 불러올 수 없습니다.">
                  <PredictionPage />
                </ErrorBoundary>
              </Route>
              <Route path="/knowledge-base">
                <ErrorBoundary fallbackLabel="지식베이스를 불러올 수 없습니다.">
                  <KnowledgeBasePage />
                </ErrorBoundary>
              </Route>
              <Route path="/document-writer">
                <ErrorBoundary fallbackLabel="문서 작성을 불러올 수 없습니다.">
                  <DocumentWriterPage />
                </ErrorBoundary>
              </Route>
              <Route>
                <div className="flex items-center justify-center h-full">
                  <p className="text-muted-foreground">모듈을 찾을 수 없습니다.</p>
                </div>
              </Route>
            </Switch>
          </div>
          <Toaster />
        </ThemeProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

// 메인 App (전체 레이아웃)
function MainApp() {
  const [modelStatus, setModelStatus] = useState<"online" | "offline">("online");
  const [savedHistory] = useState(() => {
    try {
      return readBrowserChatHistory(window.sessionStorage);
    } catch {
      return undefined;
    }
  });
  const legacyHistory = savedHistory?.owner ? undefined : savedHistory;
  const [conversations, setConversations] = useState<Conversation[]>(legacyHistory?.conversations ?? []);
  const deletedConversationIds = useRef(new Set<string>());
  const [activeConversationId, setActiveConversationId] = useState(() => legacyHistory?.activeConversationId ?? newConversationId());
  const [currentMessages, setCurrentMessages] = useState<Message[]>(legacyHistory?.currentMessages.length ? legacyHistory.currentMessages : [LOGIN_PROMPT_MESSAGE]);
  const [uploadedFiles, setUploadedFiles] = useState<UploadedFileInfo[]>([]);
  const persistChatHistory = useRef(true);
  const historySaveFailed = useRef(false);
  
  // 방문자 로그인 상태 관리
  const [visitor, setVisitor] = useState<Visitor | null>(null);
  const [loginState, setLoginState] = useState<'initial' | 'awaiting_name' | 'logged_in' | 'guest'>('initial');
  const [isVisitorLoading, setIsVisitorLoading] = useState(true);
  
  // 관리자 로그인 상태 관리
  const [isAdmin, setIsAdmin] = useState(false);
  const [isAdminLoading, setIsAdminLoading] = useState(true);
  const [historyOwner, setHistoryOwner] = useState<string>();
  const accountHistory = useRef<AccountChatHistory | undefined>(undefined);
  const accountPreviouslyOpened = useRef(false);
  const activeChatId = useRef(activeConversationId);
  activeChatId.current = activeConversationId;
  const latestBrowserHistory = useRef<BrowserChatHistory>({ version: 1, conversations, activeConversationId, currentMessages });
  latestBrowserHistory.current = { version: 1, owner: historyOwner, conversations, activeConversationId, currentMessages };
  const access = visitor ? "visitor" : isAdmin ? "admin" : undefined;
  const [showAdminLoginDialog, setShowAdminLoginDialog] = useState(false);
  const [adminPassword, setAdminPassword] = useState("");
  const [adminLoginError, setAdminLoginError] = useState("");
  const { toast } = useToast();

  useEffect(() => {
    if (isVisitorLoading || isAdminLoading || (access && !historyOwner)) return;
    const snapshot: BrowserChatHistory = { version: 1, owner: historyOwner, conversations, activeConversationId, currentMessages };
    const persist = () => {
      if (!persistChatHistory.current) return;
      if (historyOwner && accountHistory.current?.owner === historyOwner) {
        accountHistory.current.save(conversationsForHistory(snapshot));
      }
      try {
        saveBrowserChatHistory(window.sessionStorage, snapshot);
        historySaveFailed.current = false;
      } catch {
        if (historySaveFailed.current) return;
        historySaveFailed.current = true;
        toast({ title: "대화 기록을 저장하지 못했습니다.", description: "이 탭을 새로고침하면 최근 변경이 사라질 수 있습니다.", variant: "destructive" });
      }
    };
    const timer = window.setTimeout(persist, 200);
    window.addEventListener("pagehide", persist);
    window.addEventListener("online", persist);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", persist);
      window.removeEventListener("online", persist);
    };
  }, [conversations, activeConversationId, currentMessages, historyOwner, isVisitorLoading, isAdminLoading, access, toast]);

  const formatTimestamp = (date: Date) => {
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return "방금 전";
    if (diffMins < 60) return `${diffMins}분 전`;
    if (diffHours < 24) return `${diffHours}시간 전`;
    if (diffDays === 1) return "어제";
    if (diffDays < 7) return `${diffDays}일 전`;
    return date.toLocaleDateString('ko-KR');
  };

  // 방문자 및 관리자 상태 확인
  useEffect(() => {
    const checkVisitor = async () => {
      try {
        const visitorToken = getOrCreateVisitorToken();
        const response = await fetch('/api/visitor', {
          headers: { 'X-Visitor-Token': visitorToken },
        });
        const data = await safeJsonParse(response);
        
        if (data.visitor) {
          // 기존 방문자 - 환영 메시지 표시
          setVisitor(data.visitor);
          setLoginState('logged_in');
          setCurrentMessages(previous => previous.length > 1 ? previous : [getWelcomeMessage(data.visitor.name, true)]);
        } else {
          // 새 방문자 - 로그인 안내 메시지
          setCurrentMessages(previous => previous.length > 1 ? previous : [LOGIN_PROMPT_MESSAGE]);
        }
      } catch (error) {
        console.error('Visitor check failed:', error);
        setCurrentMessages(previous => previous.length > 1 ? previous : [LOGIN_PROMPT_MESSAGE]);
      } finally {
        setIsVisitorLoading(false);
      }
    };
    
    // 서버 세션에서 관리자 상태 확인
    const checkAdminSession = async () => {
      try {
        const response = await fetch('/api/admin/me');
        const data = await safeJsonParse(response);
        if (data.isAdmin) {
          setIsAdmin(true);
        }
      } catch (error) {
        console.error('Admin session check failed:', error);
      } finally {
        setIsAdminLoading(false);
      }
    };
    
    checkVisitor();
    checkAdminSession();
  }, []);

  useEffect(() => {
    if (isVisitorLoading || isAdminLoading) return;
    if (!access) {
      if (accountPreviouslyOpened.current) {
        setHistoryOwner(undefined);
        setConversations([]);
        setActiveConversationId(newConversationId());
        setCurrentMessages([LOGIN_PROMPT_MESSAGE]);
      }
      return;
    }

    let cancelled = false;
    let timer: number | undefined;
    let session: AccountChatHistory | undefined;
    let failed = false;
    const reportError = () => {
      if (failed || cancelled) return;
      failed = true;
      toast({ title: "서버에 대화 기록을 저장하지 못했습니다.", description: "연결이 복구되면 다시 저장합니다.", variant: "destructive" });
    };
    const sync = async () => {
      try {
        const token = access === "visitor" ? getOrCreateVisitorToken() : getOrCreateBrowserToken(ADMIN_CHAT_TOKEN_KEY);
        session = await openAccountChatHistory(access, token, (id, preferredConversation) => {
          if (cancelled || accountHistory.current !== session) return;
          if (preferredConversation) {
            setConversations(previous => previous.map(conversation => conversation.id === id ? preferredConversation : conversation));
            if (id === activeChatId.current) setCurrentMessages(preferredConversation.messages);
            toast({ title: "다른 탭에서 저장한 대화를 불러왔습니다." });
          } else {
            deletedConversationIds.current.add(id);
            setConversations(previous => previous.filter(conversation => conversation.id !== id));
            if (id === activeChatId.current) {
              setActiveConversationId(newConversationId());
              setCurrentMessages([LOGIN_PROMPT_MESSAGE]);
            }
          }
        }, reportError);
        if (cancelled) { session.close(); return; }
        const browser = latestBrowserHistory.current;
        await session.restore(!accountPreviouslyOpened.current && !browser.owner ? conversationsForHistory(browser) : []);
        if (cancelled) { session.close(); return; }
        accountPreviouslyOpened.current = true;
        accountHistory.current = session;
        deletedConversationIds.current.clear();
        const restored = session.conversations;
        const preferredId = savedHistory?.owner === session.owner ? savedHistory.activeConversationId : browser.activeConversationId;
        const selected = restored.find(conversation => conversation.id === preferredId);
        setConversations(restored);
        setHistoryOwner(session.owner);
        if (selected) {
          setActiveConversationId(selected.id);
          setCurrentMessages(selected.messages);
        } else if (browser.currentMessages.some(message => message.role === "user")) {
          setActiveConversationId(newConversationId());
          setCurrentMessages([LOGIN_PROMPT_MESSAGE]);
        }
      } catch {
        session?.close();
        reportError();
        if (!cancelled) timer = window.setTimeout(sync, 5000);
      }
    };
    void sync();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      session?.close();
      if (accountHistory.current === session) accountHistory.current = undefined;
    };
  }, [access, isVisitorLoading, isAdminLoading, savedHistory, toast]);

  // 비밀번호 변경 다이얼로그 상태
  const [showPasswordChangeDialog, setShowPasswordChangeDialog] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [newPasswordConfirm, setNewPasswordConfirm] = useState("");
  const [passwordChangeError, setPasswordChangeError] = useState("");
  const [isPasswordChanging, setIsPasswordChanging] = useState(false);

  // 관리자 로그인 처리 (다이얼로그에서 호출)
  const handleAdminLogin = useCallback(async () => {
    try {
      const response = await apiRequest('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({ password: adminPassword })
      });
      const data = await safeJsonParse(response);
      
      if (data.success) {
        setIsAdmin(true);
        void queryClient.invalidateQueries({ queryKey: ["/api/language-pipeline/chat-graphs"] });
        setShowAdminLoginDialog(false);
        setAdminPassword("");
        setAdminLoginError("");
        // 설치 환경에서 초기 비밀번호 사용 중일 때 변경 안내
        if (data.requiresPasswordChange) {
          setShowPasswordChangeDialog(true);
        } else {
          toast({
            title: "로그인 성공",
            description: "관리자로 로그인되었습니다.",
          });
        }
      } else {
        setAdminLoginError("비밀번호가 올바르지 않습니다.");
      }
    } catch (error) {
      setAdminLoginError("비밀번호가 올바르지 않습니다.");
    }
  }, [adminPassword, toast]);

  // 비밀번호 변경 처리
  const handlePasswordChange = useCallback(async () => {
    setPasswordChangeError("");
    if (!newPassword) {
      setPasswordChangeError("새 비밀번호를 입력해 주세요.");
      return;
    }
    if (newPassword.length < 8) {
      setPasswordChangeError("비밀번호는 8자 이상이어야 합니다.");
      return;
    }
    if (newPassword !== newPasswordConfirm) {
      setPasswordChangeError("비밀번호가 일치하지 않습니다.");
      return;
    }
    setIsPasswordChanging(true);
    try {
      const response = await apiRequest('/api/admin/change-password', {
        method: 'POST',
        body: JSON.stringify({ newPassword })
      });
      const data = await safeJsonParse(response);
      if (data.success) {
        setShowPasswordChangeDialog(false);
        setNewPassword("");
        setNewPasswordConfirm("");
        toast({ title: "비밀번호 변경 완료", description: "새 비밀번호가 저장되었습니다." });
      } else {
        setPasswordChangeError(data.error || "변경에 실패했습니다.");
      }
    } catch {
      setPasswordChangeError("비밀번호 변경 중 오류가 발생했습니다.");
    } finally {
      setIsPasswordChanging(false);
    }
  }, [newPassword, newPasswordConfirm, toast]);

  // 비밀번호 변경 건너뛰기 (현재 비밀번호 유지)
  const handleSkipPasswordChange = useCallback(async () => {
    try {
      await apiRequest('/api/admin/skip-password-change', { method: 'POST' });
    } catch {
      // ignore
    }
    setShowPasswordChangeDialog(false);
    toast({ title: "로그인 성공", description: "관리자로 로그인되었습니다." });
  }, [toast]);

  // 관리자 로그아웃 처리
  const handleAdminLogout = useCallback(async () => {
    try {
      await apiRequest('/api/admin/logout', { method: 'POST' });
      const documentQueries = { predicate: ({ queryKey }: { queryKey: readonly unknown[] }) =>
        typeof queryKey[0] === "string" && (queryKey[0].startsWith("/api/knowledge/") || queryKey[0] === "/api/sas/documents") };
      await queryClient.cancelQueries(documentQueries);
      queryClient.removeQueries(documentQueries);
      void queryClient.invalidateQueries(documentQueries);
      setIsAdmin(false);
      toast({
        title: "로그아웃 완료",
        description: "관리자에서 로그아웃되었습니다.",
      });
    } catch (error) {
      console.error('Admin logout failed:', error);
    }
  }, [toast]);

  // 방문자 로그아웃 처리
  const handleVisitorLogout = useCallback(async () => {
    try {
      await apiRequest('/api/visitor/logout', { method: 'POST' });
    } catch (error) {
      console.error('Visitor logout failed:', error);
    }
    // localStorage 토큰 삭제 → 다음 방문 시 새 토큰 생성 (다른 사용자로 로그인 가능)
    try { localStorage.removeItem(VISITOR_TOKEN_KEY); } catch {}
    persistChatHistory.current = false;
    try { sessionStorage.removeItem(browserChatHistoryKey); } catch {}
    // 상태 초기화 후 새로고침하여 로그인 안내 화면으로 이동
    setVisitor(null);
    setLoginState('initial');
    window.location.reload();
  }, []);

  // 로그인 흐름 처리 (메시지 가로채기)
  const handleLoginFlow = useCallback(async (message: string): Promise<boolean> => {
    const trimmedMessage = message.trim();
    
    // 로그아웃 명령 처리
    if (trimmedMessage === '로그아웃') {
      setCurrentMessages(prev => [
        ...prev,
        { id: `user-${Date.now()}`, role: 'user', content: trimmedMessage },
        { id: `logout-${Date.now()}`, role: 'assistant', content: '로그아웃되었습니다. 잠시 후 초기 화면으로 이동합니다.' }
      ]);
      // 잠시 후 로그아웃 처리
      setTimeout(() => {
        handleVisitorLogout();
      }, 1000);
      return true; // 메시지 처리됨
    }
    
    // 로그인 대기 상태에서 "로그인" 입력
    if (loginState === 'initial' && trimmedMessage === '로그인') {
      setCurrentMessages(prev => [
        ...prev,
        { id: `user-${Date.now()}`, role: 'user', content: trimmedMessage },
        NAME_INPUT_MESSAGE
      ]);
      setLoginState('awaiting_name');
      return true; // 메시지 처리됨
    }
    
    // 이름 입력 대기 상태
    if (loginState === 'awaiting_name' && trimmedMessage.length > 0) {
      try {
        const visitorToken = getOrCreateVisitorToken();
        const response = await apiRequest('/api/visitor/login', {
          method: 'POST',
          body: JSON.stringify({ name: trimmedMessage }),
          headers: { 'X-Visitor-Token': visitorToken },
        });
        const data = await safeJsonParse(response);
        
        if (data.visitor) {
          const previous = latestBrowserHistory.current;
          persistChatHistory.current = false;
          try {
            saveBrowserChatHistory(sessionStorage, {
              ...previous,
              activeConversationId: newConversationId(),
              currentMessages: [LOGIN_PROMPT_MESSAGE],
            });
          } catch { /* The sign-in is already complete. */ }
          window.location.reload();
        }
      } catch (error) {
        console.error('Login failed:', error);
        // 로그인 실패해도 새로고침하여 다시 시도 가능하게
        setCurrentMessages(prev => [
          ...prev,
          { id: `user-${Date.now()}`, role: 'user', content: trimmedMessage },
          { id: `error-${Date.now()}`, role: 'assistant', content: '로그인 중 오류가 발생했습니다. 다시 시도해 주세요.' }
        ]);
        setLoginState('initial');
      }
      return true; // 메시지 처리됨
    }
    
    // 로그인 없이 바로 질문하는 경우
    if (loginState === 'initial') {
      setLoginState('guest');
    }
    
    return false; // 일반 채팅으로 전달
  }, [loginState, handleVisitorLogout]);

  useEffect(() => {
    const storedFiles = loadFilesFromStorage(activeConversationId);
    setUploadedFiles(storedFiles);
  }, [activeConversationId]);

  useEffect(() => {
    if (activeConversationId) {
      saveFilesToStorage(activeConversationId, uploadedFiles);
    }
  }, [uploadedFiles, activeConversationId]);

  useEffect(() => {
    const handlePageHide = (event: PageTransitionEvent) => {
      if (!event.persisted && document.visibilityState === 'hidden') {
        for (let i = 0; i < sessionStorage.length; i++) {
          const key = sessionStorage.key(i);
          if (key && key.startsWith('conversation-') && key.endsWith('-files')) {
            const conversationId = key.replace('conversation-', '').replace('-files', '');
            fetch(`/api/conversations/${conversationId}/documents`, {
              method: 'DELETE',
              keepalive: true,
            }).catch(() => {});
          }
        }
      }
    };

    window.addEventListener('pagehide', handlePageHide);
    return () => window.removeEventListener('pagehide', handlePageHide);
  }, []);

  const startNewConversation = useCallback(() => {
    setActiveConversationId(newConversationId());
    if (visitor && loginState === "logged_in") {
      setCurrentMessages([getWelcomeMessage(visitor.name, true)]);
    } else {
      setCurrentMessages([LOGIN_PROMPT_MESSAGE]);
      setLoginState("initial");
    }
    setUploadedFiles([]);
  }, [visitor, loginState]);

  const handleNewConversation = useCallback(() => {
    if (currentMessages.length > 1 && !conversations.find(c => c.id === activeConversationId)) {
      const firstUserMessage = currentMessages.find(m => m.role === "user");
      const title = firstUserMessage?.content.slice(0, 30) || "새 대화";
      const newConversation: Conversation = {
        id: activeConversationId,
        title,
        timestamp: formatTimestamp(new Date()),
        messages: currentMessages,
      };
      setConversations(prev => [newConversation, ...prev]);
    }

    startNewConversation();
  }, [currentMessages, conversations, activeConversationId, startNewConversation]);

  const handleDeleteConversation = useCallback(async (id: string) => {
    const session = accountHistory.current;
    if (access && !session) {
      toast({ title: "대화 기록 연결 후 다시 삭제해 주세요.", variant: "destructive" });
      return;
    }
    deletedConversationIds.current.add(id);
    try {
      await session?.remove(id);
    } catch {
      deletedConversationIds.current.delete(id);
      toast({ title: "대화를 삭제하지 못했습니다.", variant: "destructive" });
      return;
    }
    if (session && accountHistory.current !== session) return;
    setConversations(previous => previous.filter(conversation => conversation.id !== id));
    if (id === activeChatId.current) startNewConversation();
  }, [access, startNewConversation, toast]);

  const handleSelectConversation = useCallback(async (id: string) => {
    if (currentMessages.length > 1 && !conversations.find(c => c.id === activeConversationId)) {
      const firstUserMessage = currentMessages.find(m => m.role === "user");
      const title = firstUserMessage?.content.slice(0, 30) || "새 대화";
      const newConversation: Conversation = {
        id: activeConversationId,
        title,
        timestamp: formatTimestamp(new Date()),
        messages: currentMessages,
      };
      setConversations(prev => [newConversation, ...prev]);
    }

    const selected = conversations.find(c => c.id === id);
    if (selected) {
      setActiveConversationId(id);
      setCurrentMessages(selected.messages);
    }
  }, [conversations, currentMessages, activeConversationId]);

  const handleUpdateMessages = useCallback((messagesOrUpdater: Message[] | ((prev: Message[]) => Message[])) => {
    if (deletedConversationIds.current.has(activeConversationId)) return;
    if (typeof messagesOrUpdater === 'function') {
      setCurrentMessages(prev => {
        const updated = messagesOrUpdater(prev);
        if (activeConversationId && updated.length > 1) {
          setConversations(convs => convs.map(conv => 
            conv.id === activeConversationId 
              ? { ...conv, messages: updated, timestamp: formatTimestamp(new Date()) }
              : conv
          ));
        }
        return updated;
      });
    } else {
      setCurrentMessages(messagesOrUpdater);
      if (activeConversationId && messagesOrUpdater.length > 1) {
        setConversations(prev => prev.map(conv => 
          conv.id === activeConversationId 
            ? { ...conv, messages: messagesOrUpdater, timestamp: formatTimestamp(new Date()) }
            : conv
        ));
      }
    }
  }, [activeConversationId]);

  const handleFileUpload = useCallback(async (file: File, options?: FileUploadOptions) => {
    const fileId = `file-${Date.now()}`;
    
    // 파일 추가 (업로드 중 상태)
    setUploadedFiles(prev => [...prev, {
      id: fileId,
      name: file.name,
      status: "uploading",
      progress: 0,
    }]);

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('conversationId', activeConversationId);
      
      // 지식베이스 등록 옵션 추가
      if (options?.registerToKnowledgeBase) {
        formData.append('registerToKnowledgeBase', 'true');
        formData.append('knowledgeBaseCategory', options.category || 'manual');
        formData.append('knowledgeBaseTitle', options.title || file.name);
      }

      // 프로그레스 시뮬레이션
      setUploadedFiles(prev => prev.map(f => 
        f.id === fileId ? { ...f, progress: 30 } : f
      ));

      const response = await fetch('/api/upload-file', {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        const errorData = await safeJsonParse(response).catch(() => ({}));
        throw new Error(errorData.error || '파일 업로드 실패');
      }

      const result = await safeJsonParse(response);
      
      // 처리 중 상태
      setUploadedFiles(prev => prev.map(f => 
        f.id === fileId ? { ...f, status: "processing", progress: 70 } : f
      ));

      // 완료 상태
      setTimeout(() => {
        setUploadedFiles(prev => prev.map(f => 
          f.id === fileId ? { 
            ...f, 
            status: "completed", 
            progress: 100,
            chunks: result.chunks 
          } : f
        ));
      }, 500);
      
      // 지식베이스 등록 시 캐시 무효화
      if (options?.registerToKnowledgeBase && result.knowledgeBaseDocId) {
        queryClient.invalidateQueries({ queryKey: ["/api/sas/documents"] });
        queryClient.invalidateQueries({ queryKey: ["/api/knowledge/documents"] });
      }
    } catch (error: any) {
      setUploadedFiles(prev => prev.map(f => 
        f.id === fileId ? { 
          ...f, 
          status: "error", 
          progress: 0,
          error: error.message 
        } : f
      ));
    }
  }, [activeConversationId]);

  const handleFileRemove = useCallback((fileId: string) => {
    setUploadedFiles(prev => prev.filter(f => f.id !== fileId));
  }, []);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const sidebarPanelRef = useRef<ImperativePanelHandle>(null);

  const handleToggleSidebar = useCallback(() => {
    const panel = sidebarPanelRef.current;
    if (panel) {
      if (sidebarCollapsed) {
        panel.expand();
      } else {
        panel.collapse();
      }
    }
  }, [sidebarCollapsed]);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <ThemeProvider defaultTheme="dark">
          <AnalysisProgressProvider>
            <ChatInputProvider>
              <AssistantModeProvider>
              <Switch>
                <Route path="/admin">
                  {isAdmin ? (
                    <div className="flex h-screen w-full">
                      <div className="flex flex-1 flex-col">
                        <header className="flex h-14 items-center justify-between gap-4 border-b px-4">
                          <div className="w-10" />
                          <nav className="flex items-center gap-1" role="navigation" aria-label="주요 메뉴">
                            <Link href="/">
                              <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-chat">
                                <MessageSquare className="h-4 w-4" />
                                <span className="hidden sm:inline">채팅</span>
                              </Button>
                            </Link>
                            <Link href="/dashboard">
                              <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-dashboard">
                                <LayoutDashboard className="h-4 w-4" />
                                <span className="hidden sm:inline">대시보드</span>
                              </Button>
                            </Link>
                            <Link href="/workflow">
                              <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-workflow">
                                <GitBranch className="h-4 w-4" />
                                <span className="hidden sm:inline">워크플로우</span>
                              </Button>
                            </Link>
                            <Link href="/prediction">
                              <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-prediction">
                                <TrendingUp className="h-4 w-4" />
                                <span className="hidden sm:inline">예측 분석</span>
                              </Button>
                            </Link>
                            <Link href="/document-writer">
                              <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-document-writer">
                                <FileText className="h-4 w-4" />
                                <span className="hidden sm:inline">문서 작성</span>
                              </Button>
                            </Link>
                            <Link href="/knowledge-base">
                              <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-knowledge-base">
                                <BookOpen className="h-4 w-4" />
                                <span className="hidden sm:inline">지식베이스</span>
                              </Button>
                            </Link>
                            <Link href="/language-pipeline">
                              <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-language-pipeline">
                                <Network className="h-4 w-4" />
                                <span className="hidden sm:inline">언어 파이프라인</span>
                              </Button>
                            </Link>
                            <Link href="/admin">
                              <Button variant="secondary" size="sm" className="gap-2" data-testid="nav-admin">
                                <Settings className="h-4 w-4" />
                                <span className="hidden sm:inline">관리자</span>
                              </Button>
                            </Link>
                            <Button variant="ghost" size="sm" className="gap-2" onClick={handleAdminLogout} data-testid="button-admin-logout">
                              <LogOut className="h-4 w-4" />
                              <span className="hidden sm:inline">로그아웃</span>
                            </Button>
                          </nav>
                          <div className="flex items-center gap-2">
                            <AnalysisProgressIndicator />
                            <ThemeToggle />
                          </div>
                        </header>
                        <main className="flex-1 overflow-hidden">
                          <ErrorBoundary fallbackLabel="관리자 화면을 불러올 수 없습니다.">
                            <AdminPage />
                          </ErrorBoundary>
                        </main>
                      </div>
                    </div>
                  ) : (
                    <div className="flex h-screen w-full items-center justify-center">
                      <div className="text-center space-y-4">
                        <Settings className="h-16 w-16 mx-auto text-muted-foreground" />
                        <h1 className="text-2xl font-bold">관리자 권한이 필요합니다</h1>
                        <p className="text-muted-foreground">관리자 비밀번호를 입력하여 로그인해 주세요.</p>
                        <Button onClick={() => setShowAdminLoginDialog(true)} data-testid="button-admin-login-page">
                          관리자 로그인
                        </Button>
                        <div className="pt-2">
                          <Link href="/">
                            <Button variant="outline" data-testid="button-go-to-chat">채팅으로 이동</Button>
                          </Link>
                        </div>
                      </div>
                    </div>
                  )}
                </Route>
                <Route path="/dashboard">
                  <div className="flex h-screen w-full">
                    <div className="flex flex-1 flex-col">
                      <header className="flex h-14 items-center justify-between gap-4 border-b px-4">
                        <div className="w-10" />
                        <nav className="flex items-center gap-1" role="navigation" aria-label="주요 메뉴">
                          <Link href="/">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-chat">
                              <MessageSquare className="h-4 w-4" />
                              <span className="hidden sm:inline">채팅</span>
                            </Button>
                          </Link>
                          <Link href="/dashboard">
                            <Button variant="secondary" size="sm" className="gap-2" data-testid="nav-dashboard">
                              <LayoutDashboard className="h-4 w-4" />
                              <span className="hidden sm:inline">대시보드</span>
                            </Button>
                          </Link>
                          <Link href="/workflow">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-workflow">
                              <GitBranch className="h-4 w-4" />
                              <span className="hidden sm:inline">워크플로우</span>
                            </Button>
                          </Link>
                          <Link href="/prediction">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-prediction">
                              <TrendingUp className="h-4 w-4" />
                              <span className="hidden sm:inline">예측 분석</span>
                            </Button>
                          </Link>
                          <Link href="/document-writer">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-document-writer">
                              <FileText className="h-4 w-4" />
                              <span className="hidden sm:inline">문서 작성</span>
                            </Button>
                          </Link>
                          <Link href="/knowledge-base">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-knowledge-base">
                              <BookOpen className="h-4 w-4" />
                              <span className="hidden sm:inline">지식베이스</span>
                            </Button>
                          </Link>
                          <Link href="/language-pipeline">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-language-pipeline">
                              <Network className="h-4 w-4" />
                              <span className="hidden sm:inline">언어 파이프라인</span>
                            </Button>
                          </Link>
                          {isAdmin ? (
                            <>
                              <Link href="/admin">
                                <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-admin">
                                  <Settings className="h-4 w-4" />
                                  <span className="hidden sm:inline">관리자</span>
                                </Button>
                              </Link>
                              <Button variant="ghost" size="sm" className="gap-2" onClick={handleAdminLogout} data-testid="button-admin-logout">
                                <LogOut className="h-4 w-4" />
                                <span className="hidden sm:inline">로그아웃</span>
                              </Button>
                            </>
                          ) : (
                            <Button variant="ghost" size="sm" className="gap-2" onClick={() => setShowAdminLoginDialog(true)} data-testid="button-admin-login">
                              <Settings className="h-4 w-4" />
                              <span className="hidden sm:inline">관리자</span>
                            </Button>
                          )}
                        </nav>
                        <div className="flex items-center gap-2">
                          <AnalysisProgressIndicator />
                          <ThemeToggle />
                        </div>
                      </header>
                      <main className="flex-1 overflow-hidden">
                        <ErrorBoundary fallbackLabel="대시보드를 불러올 수 없습니다.">
                          <DashboardPage />
                        </ErrorBoundary>
                      </main>
                    </div>
                  </div>
                </Route>
                <Route path="/workflow">
                  <div className="flex h-screen w-full">
                    <div className="flex flex-1 flex-col">
                      <header className="flex h-14 items-center justify-between gap-4 border-b px-4">
                        <div className="w-10" />
                        <nav className="flex items-center gap-1" role="navigation" aria-label="주요 메뉴">
                          <Link href="/">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-chat">
                              <MessageSquare className="h-4 w-4" />
                              <span className="hidden sm:inline">채팅</span>
                            </Button>
                          </Link>
                          <Link href="/dashboard">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-dashboard">
                              <LayoutDashboard className="h-4 w-4" />
                              <span className="hidden sm:inline">대시보드</span>
                            </Button>
                          </Link>
                          <Link href="/workflow">
                            <Button variant="secondary" size="sm" className="gap-2" data-testid="nav-workflow">
                              <GitBranch className="h-4 w-4" />
                              <span className="hidden sm:inline">워크플로우</span>
                            </Button>
                          </Link>
                          <Link href="/prediction">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-prediction">
                              <TrendingUp className="h-4 w-4" />
                              <span className="hidden sm:inline">예측 분석</span>
                            </Button>
                          </Link>
                          <Link href="/document-writer">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-document-writer">
                              <FileText className="h-4 w-4" />
                              <span className="hidden sm:inline">문서 작성</span>
                            </Button>
                          </Link>
                          <Link href="/knowledge-base">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-knowledge-base">
                              <BookOpen className="h-4 w-4" />
                              <span className="hidden sm:inline">지식베이스</span>
                            </Button>
                          </Link>
                          <Link href="/language-pipeline">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-language-pipeline">
                              <Network className="h-4 w-4" />
                              <span className="hidden sm:inline">언어 파이프라인</span>
                            </Button>
                          </Link>
                          {isAdmin ? (
                            <>
                              <Link href="/admin">
                                <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-admin">
                                  <Settings className="h-4 w-4" />
                                  <span className="hidden sm:inline">관리자</span>
                                </Button>
                              </Link>
                              <Button variant="ghost" size="sm" className="gap-2" onClick={handleAdminLogout} data-testid="button-admin-logout">
                                <LogOut className="h-4 w-4" />
                                <span className="hidden sm:inline">로그아웃</span>
                              </Button>
                            </>
                          ) : (
                            <Button variant="ghost" size="sm" className="gap-2" onClick={() => setShowAdminLoginDialog(true)} data-testid="button-admin-login">
                              <Settings className="h-4 w-4" />
                              <span className="hidden sm:inline">관리자</span>
                            </Button>
                          )}
                        </nav>
                        <div className="flex items-center gap-2">
                          <AnalysisProgressIndicator />
                          <ThemeToggle />
                        </div>
                      </header>
                      <main className="flex-1 overflow-hidden">
                        <ErrorBoundary fallbackLabel="워크플로우를 불러올 수 없습니다.">
                          <WorkflowPage />
                        </ErrorBoundary>
                      </main>
                    </div>
                  </div>
                </Route>
                <Route path="/prediction">
                  <div className="flex h-screen w-full">
                    <div className="flex flex-1 flex-col">
                      <header className="flex h-14 items-center justify-between gap-4 border-b px-4">
                        <div className="w-10" />
                        <nav className="flex items-center gap-1" role="navigation" aria-label="주요 메뉴">
                          <Link href="/">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-chat">
                              <MessageSquare className="h-4 w-4" />
                              <span className="hidden sm:inline">채팅</span>
                            </Button>
                          </Link>
                          <Link href="/dashboard">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-dashboard">
                              <LayoutDashboard className="h-4 w-4" />
                              <span className="hidden sm:inline">대시보드</span>
                            </Button>
                          </Link>
                          <Link href="/workflow">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-workflow">
                              <GitBranch className="h-4 w-4" />
                              <span className="hidden sm:inline">워크플로우</span>
                            </Button>
                          </Link>
                          <Link href="/prediction">
                            <Button variant="secondary" size="sm" className="gap-2" data-testid="nav-prediction">
                              <TrendingUp className="h-4 w-4" />
                              <span className="hidden sm:inline">예측 분석</span>
                            </Button>
                          </Link>
                          <Link href="/document-writer">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-document-writer">
                              <FileText className="h-4 w-4" />
                              <span className="hidden sm:inline">문서 작성</span>
                            </Button>
                          </Link>
                          <Link href="/knowledge-base">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-knowledge-base">
                              <BookOpen className="h-4 w-4" />
                              <span className="hidden sm:inline">지식베이스</span>
                            </Button>
                          </Link>
                          <Link href="/language-pipeline">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-language-pipeline">
                              <Network className="h-4 w-4" />
                              <span className="hidden sm:inline">언어 파이프라인</span>
                            </Button>
                          </Link>
                          {isAdmin ? (
                            <>
                              <Link href="/admin">
                                <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-admin">
                                  <Settings className="h-4 w-4" />
                                  <span className="hidden sm:inline">관리자</span>
                                </Button>
                              </Link>
                              <Button variant="ghost" size="sm" className="gap-2" onClick={handleAdminLogout} data-testid="button-admin-logout">
                                <LogOut className="h-4 w-4" />
                                <span className="hidden sm:inline">로그아웃</span>
                              </Button>
                            </>
                          ) : (
                            <Button variant="ghost" size="sm" className="gap-2" onClick={() => setShowAdminLoginDialog(true)} data-testid="button-admin-login">
                              <Settings className="h-4 w-4" />
                              <span className="hidden sm:inline">관리자</span>
                            </Button>
                          )}
                        </nav>
                        <div className="flex items-center gap-2">
                          <AnalysisProgressIndicator />
                          <ThemeToggle />
                        </div>
                      </header>
                      <main className="flex-1 overflow-hidden">
                        <ErrorBoundary fallbackLabel="예측 분석을 불러올 수 없습니다.">
                          <PredictionPage />
                        </ErrorBoundary>
                      </main>
                    </div>
                  </div>
                </Route>
                <Route path="/">
                  <OnboardingOverlay />
                  {/* 스킵 네비게이션 - KWCAG 웹 접근성 지침 */}
                  <a 
                    href="#main-content" 
                    className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-primary focus:text-primary-foreground focus:p-3 focus:rounded-md focus:m-2"
                    data-testid="skip-navigation-link"
                  >
                    본문으로 바로 가기
                  </a>
                  <div className="flex h-screen w-full" role="application" aria-label="AI 빅데이터 분석 플랫폼">
                    <ResizablePanelGroup 
                      direction="horizontal" 
                      className="h-full"
                      autoSaveId="sidebar-layout"
                    >
                      <ResizablePanel 
                        ref={sidebarPanelRef}
                        defaultSize={20} 
                        minSize={15} 
                        maxSize={40}
                        collapsible
                        collapsedSize={0}
                        onCollapse={() => setSidebarCollapsed(true)}
                        onExpand={() => setSidebarCollapsed(false)}
                        className={sidebarCollapsed ? "min-w-0" : "min-w-[200px]"}
                      >
                        <ResizableAppSidebar
                          conversations={conversations}
                          activeConversationId={activeConversationId || undefined}
                          onNewConversation={handleNewConversation}
                          onSelectConversation={handleSelectConversation}
                          onDeleteConversation={handleDeleteConversation}
                          uploadedFiles={uploadedFiles}
                          onFileUpload={handleFileUpload}
                          onFileRemove={handleFileRemove}
                        />
                      </ResizablePanel>
                      <ResizableHandle withHandle className="bg-border hover:bg-primary/20 transition-colors" />
                      <ResizablePanel defaultSize={80} minSize={50}>
                        <div className="flex flex-1 flex-col h-full">
                          <header className="flex h-14 items-center justify-between gap-4 border-b px-4">
                            <div className="flex items-center gap-2">
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={handleToggleSidebar}
                                data-testid="button-sidebar-toggle"
                                aria-label={sidebarCollapsed ? "사이드바 열기" : "사이드바 닫기"}
                                aria-expanded={!sidebarCollapsed}
                                aria-controls="sidebar-panel"
                              >
                                {sidebarCollapsed ? (
                                  <PanelLeft className="h-5 w-5" aria-hidden="true" />
                                ) : (
                                  <PanelLeftClose className="h-5 w-5" aria-hidden="true" />
                                )}
                              </Button>
                            </div>
                            <nav className="flex items-center gap-1" role="navigation" aria-label="주요 메뉴">
                              <Link href="/">
                                <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-chat">
                                  <MessageSquare className="h-4 w-4" />
                                  <span className="hidden sm:inline">채팅</span>
                                </Button>
                              </Link>
                              <Link href="/dashboard">
                                <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-dashboard">
                                  <LayoutDashboard className="h-4 w-4" />
                                  <span className="hidden sm:inline">대시보드</span>
                                </Button>
                              </Link>
                              <Link href="/workflow">
                                <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-workflow">
                                  <GitBranch className="h-4 w-4" />
                                  <span className="hidden sm:inline">워크플로우</span>
                                </Button>
                              </Link>
                              <Link href="/prediction">
                                <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-prediction">
                                  <TrendingUp className="h-4 w-4" />
                                  <span className="hidden sm:inline">예측 분석</span>
                                </Button>
                              </Link>
                              <Link href="/document-writer">
                                <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-document-writer">
                                  <FileText className="h-4 w-4" />
                                  <span className="hidden sm:inline">문서 작성</span>
                                </Button>
                              </Link>
                              <Link href="/knowledge-base">
                                <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-knowledge-base">
                                  <BookOpen className="h-4 w-4" />
                                  <span className="hidden sm:inline">지식베이스</span>
                                </Button>
                              </Link>
                              <Link href="/language-pipeline">
                                <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-language-pipeline">
                                  <Network className="h-4 w-4" />
                                  <span className="hidden sm:inline">언어 파이프라인</span>
                                </Button>
                              </Link>
                              {isAdmin ? (
                                <>
                                  <Link href="/admin">
                                    <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-admin">
                                      <Settings className="h-4 w-4" />
                                      <span className="hidden sm:inline">관리자</span>
                                    </Button>
                                  </Link>
                                  <Button variant="ghost" size="sm" className="gap-2" onClick={handleAdminLogout} data-testid="button-admin-logout">
                                    <LogOut className="h-4 w-4" />
                                    <span className="hidden sm:inline">로그아웃</span>
                                  </Button>
                                </>
                              ) : (
                                <Button variant="ghost" size="sm" className="gap-2" onClick={() => setShowAdminLoginDialog(true)} data-testid="button-admin-login">
                                  <Settings className="h-4 w-4" />
                                  <span className="hidden sm:inline">관리자</span>
                                </Button>
                              )}
                            </nav>
                            <div className="flex items-center gap-2">
                              <AnalysisProgressIndicator />
                              <ThemeToggle />
                            </div>
                          </header>
                          <main id="main-content" className="flex-1 overflow-hidden" role="main" aria-label="채팅 영역">
                            <ErrorBoundary fallbackLabel="채팅 화면을 불러올 수 없습니다. 페이지를 새로고침 해주세요.">
                              <ChatPage
                                modelStatus={modelStatus}
                                messages={currentMessages}
                                onUpdateMessages={handleUpdateMessages}
                                conversationId={activeConversationId}
                                uploadedFiles={uploadedFiles}
                                visitorName={visitor?.name}
                                onLoginFlow={handleLoginFlow}
                                historyHeaders={accountHistory.current?.headers}
                                historyPending={isVisitorLoading || isAdminLoading || Boolean(access && !accountHistory.current)}
                              />
                            </ErrorBoundary>
                          </main>
                        </div>
                      </ResizablePanel>
                    </ResizablePanelGroup>
                  </div>
                </Route>
                <Route path="/knowledge-base">
                  <div className="flex h-screen w-full">
                    <div className="flex flex-1 flex-col">
                      <header className="flex h-14 items-center justify-between gap-4 border-b px-4">
                        <div className="w-10" />
                        <nav className="flex items-center gap-1" role="navigation" aria-label="주요 메뉴">
                          <Link href="/">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-chat">
                              <MessageSquare className="h-4 w-4" />
                              <span className="hidden sm:inline">채팅</span>
                            </Button>
                          </Link>
                          <Link href="/dashboard">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-dashboard">
                              <LayoutDashboard className="h-4 w-4" />
                              <span className="hidden sm:inline">대시보드</span>
                            </Button>
                          </Link>
                          <Link href="/workflow">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-workflow">
                              <GitBranch className="h-4 w-4" />
                              <span className="hidden sm:inline">워크플로우</span>
                            </Button>
                          </Link>
                          <Link href="/prediction">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-prediction">
                              <TrendingUp className="h-4 w-4" />
                              <span className="hidden sm:inline">예측 분석</span>
                            </Button>
                          </Link>
                          <Link href="/document-writer">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-document-writer">
                              <FileText className="h-4 w-4" />
                              <span className="hidden sm:inline">문서 작성</span>
                            </Button>
                          </Link>
                          <Link href="/knowledge-base">
                            <Button variant="secondary" size="sm" className="gap-2" data-testid="nav-knowledge-base">
                              <BookOpen className="h-4 w-4" />
                              <span className="hidden sm:inline">지식베이스</span>
                            </Button>
                          </Link>
                          <Link href="/language-pipeline">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-language-pipeline">
                              <Network className="h-4 w-4" />
                              <span className="hidden sm:inline">언어 파이프라인</span>
                            </Button>
                          </Link>
                          {isAdmin ? (
                            <>
                              <Link href="/admin">
                                <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-admin">
                                  <Settings className="h-4 w-4" />
                                  <span className="hidden sm:inline">관리자</span>
                                </Button>
                              </Link>
                              <Button variant="ghost" size="sm" className="gap-2" onClick={handleAdminLogout} data-testid="button-admin-logout">
                                <LogOut className="h-4 w-4" />
                                <span className="hidden sm:inline">로그아웃</span>
                              </Button>
                            </>
                          ) : (
                            <Button variant="ghost" size="sm" className="gap-2" onClick={() => setShowAdminLoginDialog(true)} data-testid="button-admin-login">
                              <Settings className="h-4 w-4" />
                              <span className="hidden sm:inline">관리자</span>
                            </Button>
                          )}
                        </nav>
                        <div className="flex items-center gap-2">
                          <AnalysisProgressIndicator />
                          <ThemeToggle />
                        </div>
                      </header>
                      <main className="flex-1 overflow-hidden">
                        <ErrorBoundary fallbackLabel="지식베이스를 불러올 수 없습니다.">
                          <KnowledgeBasePage key={isAdmin ? "admin" : "public"} />
                        </ErrorBoundary>
                      </main>
                    </div>
                  </div>
                </Route>
                <Route path="/document-writer">
                  <div className="flex h-screen w-full">
                    <div className="flex flex-1 flex-col">
                      <header className="flex h-14 items-center justify-between gap-4 border-b px-4">
                        <div className="w-10" />
                        <nav className="flex items-center gap-1" role="navigation" aria-label="주요 메뉴">
                          <Link href="/">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-chat">
                              <MessageSquare className="h-4 w-4" />
                              <span className="hidden sm:inline">채팅</span>
                            </Button>
                          </Link>
                          <Link href="/dashboard">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-dashboard">
                              <LayoutDashboard className="h-4 w-4" />
                              <span className="hidden sm:inline">대시보드</span>
                            </Button>
                          </Link>
                          <Link href="/workflow">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-workflow">
                              <GitBranch className="h-4 w-4" />
                              <span className="hidden sm:inline">워크플로우</span>
                            </Button>
                          </Link>
                          <Link href="/prediction">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-prediction">
                              <TrendingUp className="h-4 w-4" />
                              <span className="hidden sm:inline">예측 분석</span>
                            </Button>
                          </Link>
                          <Link href="/document-writer">
                            <Button variant="secondary" size="sm" className="gap-2" data-testid="nav-document-writer">
                              <FileText className="h-4 w-4" />
                              <span className="hidden sm:inline">문서 작성</span>
                            </Button>
                          </Link>
                          <Link href="/knowledge-base">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-knowledge-base">
                              <BookOpen className="h-4 w-4" />
                              <span className="hidden sm:inline">지식베이스</span>
                            </Button>
                          </Link>
                          <Link href="/language-pipeline">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-language-pipeline">
                              <Network className="h-4 w-4" />
                              <span className="hidden sm:inline">언어 파이프라인</span>
                            </Button>
                          </Link>
                          {isAdmin ? (
                            <>
                              <Link href="/admin">
                                <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-admin">
                                  <Settings className="h-4 w-4" />
                                  <span className="hidden sm:inline">관리자</span>
                                </Button>
                              </Link>
                              <Button variant="ghost" size="sm" className="gap-2" onClick={handleAdminLogout} data-testid="button-admin-logout">
                                <LogOut className="h-4 w-4" />
                                <span className="hidden sm:inline">로그아웃</span>
                              </Button>
                            </>
                          ) : (
                            <Button variant="ghost" size="sm" className="gap-2" onClick={() => setShowAdminLoginDialog(true)} data-testid="button-admin-login">
                              <Settings className="h-4 w-4" />
                              <span className="hidden sm:inline">관리자</span>
                            </Button>
                          )}
                        </nav>
                        <div className="flex items-center gap-2">
                          <AnalysisProgressIndicator />
                          <ThemeToggle />
                        </div>
                      </header>
                      <main className="flex-1 overflow-hidden">
                        <ErrorBoundary fallbackLabel="문서 작성을 불러올 수 없습니다.">
                          <DocumentWriterPage />
                        </ErrorBoundary>
                      </main>
                    </div>
                  </div>
                </Route>
                <Route path="/language-pipeline">
                  <div className="flex h-screen w-full">
                    <div className="flex flex-1 flex-col">
                      <header className="flex h-14 items-center justify-between gap-4 border-b px-4">
                        <div className="w-10" />
                        <nav className="flex items-center gap-1" role="navigation" aria-label="주요 메뉴">
                          <Link href="/">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-chat">
                              <MessageSquare className="h-4 w-4" />
                              <span className="hidden sm:inline">채팅</span>
                            </Button>
                          </Link>
                          <Link href="/dashboard">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-dashboard">
                              <LayoutDashboard className="h-4 w-4" />
                              <span className="hidden sm:inline">대시보드</span>
                            </Button>
                          </Link>
                          <Link href="/workflow">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-workflow">
                              <GitBranch className="h-4 w-4" />
                              <span className="hidden sm:inline">워크플로우</span>
                            </Button>
                          </Link>
                          <Link href="/prediction">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-prediction">
                              <TrendingUp className="h-4 w-4" />
                              <span className="hidden sm:inline">예측 분석</span>
                            </Button>
                          </Link>
                          <Link href="/document-writer">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-document-writer">
                              <FileText className="h-4 w-4" />
                              <span className="hidden sm:inline">문서 작성</span>
                            </Button>
                          </Link>
                          <Link href="/knowledge-base">
                            <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-knowledge-base">
                              <BookOpen className="h-4 w-4" />
                              <span className="hidden sm:inline">지식베이스</span>
                            </Button>
                          </Link>
                          <Link href="/language-pipeline">
                            <Button variant="secondary" size="sm" className="gap-2" data-testid="nav-language-pipeline">
                              <Network className="h-4 w-4" />
                              <span className="hidden sm:inline">언어 파이프라인</span>
                            </Button>
                          </Link>
                          {isAdmin ? (
                            <>
                              <Link href="/admin">
                                <Button variant="ghost" size="sm" className="gap-2" data-testid="nav-admin">
                                  <Settings className="h-4 w-4" />
                                  <span className="hidden sm:inline">관리자</span>
                                </Button>
                              </Link>
                              <Button variant="ghost" size="sm" className="gap-2" onClick={handleAdminLogout} data-testid="button-admin-logout">
                                <LogOut className="h-4 w-4" />
                                <span className="hidden sm:inline">로그아웃</span>
                              </Button>
                            </>
                          ) : (
                            <Button variant="ghost" size="sm" className="gap-2" onClick={() => setShowAdminLoginDialog(true)} data-testid="button-admin-login">
                              <Settings className="h-4 w-4" />
                              <span className="hidden sm:inline">관리자</span>
                            </Button>
                          )}
                        </nav>
                        <div className="flex items-center gap-2">
                          <AnalysisProgressIndicator />
                          <ThemeToggle />
                        </div>
                      </header>
                      <main className="flex-1 overflow-auto">
                        <ErrorBoundary fallbackLabel="언어 파이프라인을 불러올 수 없습니다.">
                          <LanguagePipelinePage />
                        </ErrorBoundary>
                      </main>
                    </div>
                  </div>
                </Route>
                <Route component={NotFound} />
              </Switch>
              </AssistantModeProvider>
              <Toaster />
              
              {/* 관리자 로그인 다이얼로그 */}
              <Dialog open={showAdminLoginDialog} onOpenChange={(open) => {
                setShowAdminLoginDialog(open);
                if (!open) {
                  setAdminPassword("");
                  setAdminLoginError("");
                }
              }}>
                <DialogContent className="sm:max-w-[400px]">
                  <DialogHeader>
                    <DialogTitle>관리자 로그인</DialogTitle>
                    <DialogDescription>
                      관리자 비밀번호를 입력해 주세요.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="grid gap-4 py-4">
                    <div className="grid gap-2">
                      <Label htmlFor="admin-password">비밀번호</Label>
                      <Input
                        id="admin-password"
                        type="password"
                        placeholder="비밀번호 입력"
                        value={adminPassword}
                        onChange={(e) => {
                          setAdminPassword(e.target.value);
                          setAdminLoginError("");
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            handleAdminLogin();
                          }
                        }}
                        data-testid="input-admin-password"
                      />
                      {adminLoginError && (
                        <p className="text-sm text-destructive">{adminLoginError}</p>
                      )}
                    </div>
                  </div>
                  <DialogFooter>
                    <Button variant="outline" onClick={() => setShowAdminLoginDialog(false)}>
                      취소
                    </Button>
                    <Button onClick={handleAdminLogin} data-testid="button-admin-login-submit">
                      로그인
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>

              {/* 비밀번호 변경 안내 다이얼로그 (설치 환경 첫 로그인 시) */}
              <Dialog open={showPasswordChangeDialog} onOpenChange={() => {}}>
                <DialogContent className="sm:max-w-[440px]" onInteractOutside={(e) => e.preventDefault()}>
                  <DialogHeader>
                    <DialogTitle>초기 비밀번호 변경 안내</DialogTitle>
                    <DialogDescription>
                      현재 초기 비밀번호를 사용 중입니다. 보안을 위해 새 비밀번호로 변경하시겠습니까?
                    </DialogDescription>
                  </DialogHeader>
                  <div className="grid gap-4 py-4">
                    <div className="grid gap-2">
                      <Label htmlFor="new-password">새 비밀번호 <span className="text-muted-foreground text-xs">(8자 이상)</span></Label>
                      <Input
                        id="new-password"
                        type="password"
                        placeholder="새 비밀번호 입력"
                        value={newPassword}
                        onChange={(e) => {
                          setNewPassword(e.target.value);
                          setPasswordChangeError("");
                        }}
                        data-testid="input-new-password"
                      />
                    </div>
                    <div className="grid gap-2">
                      <Label htmlFor="new-password-confirm">새 비밀번호 확인</Label>
                      <Input
                        id="new-password-confirm"
                        type="password"
                        placeholder="비밀번호 재입력"
                        value={newPasswordConfirm}
                        onChange={(e) => {
                          setNewPasswordConfirm(e.target.value);
                          setPasswordChangeError("");
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handlePasswordChange();
                        }}
                        data-testid="input-new-password-confirm"
                      />
                    </div>
                    {passwordChangeError && (
                      <p className="text-sm text-destructive">{passwordChangeError}</p>
                    )}
                  </div>
                  <DialogFooter className="flex-wrap gap-2">
                    <Button
                      variant="outline"
                      onClick={handleSkipPasswordChange}
                      disabled={isPasswordChanging}
                      data-testid="button-skip-password-change"
                    >
                      현재 비밀번호 유지
                    </Button>
                    <Button
                      onClick={handlePasswordChange}
                      disabled={isPasswordChanging}
                      data-testid="button-confirm-password-change"
                    >
                      {isPasswordChanging ? "변경 중..." : "비밀번호 변경"}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </ChatInputProvider>
          </AnalysisProgressProvider>
        </ThemeProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

// 최상위 App 컴포넌트 - Embed 모드 분기
export default function App() {
  // 초기 렌더링 시점에 embed 모드 결정 (hooks 이전)
  const isEmbed = getIsEmbedMode();
  
  if (isEmbed) {
    return <EmbedApp />;
  }
  
  return <MainApp />;
}
