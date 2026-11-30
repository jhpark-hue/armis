/**
 * SAS Client - SAS Stored Process 호출 클라이언트
 * 
 * SAS Viya 또는 SAS 9.x 서버의 Stored Process를 호출합니다.
 * 
 * 환경변수로 설정:
 * - SAS_SERVER_URL: SAS 서버 URL
 * - SAS_SERVER_IP: SAS 서버 IP
 * - SAS_USERNAME: SAS 사용자명
 * - SAS_PASSWORD: SAS 비밀번호
 */

// SAS 서버 설정 (환경변수에서 로드 - 기본값 없음으로 보안 강화)
export const SAS_DEFAULT_CONFIG = {
  serverUrl: process.env.SAS_SERVER_URL || '',
  serverIp: process.env.SAS_SERVER_IP || '',
  webAppUrl: process.env.SAS_WEB_APP_URL || '',
  username: process.env.SAS_USERNAME || '',
  password: process.env.SAS_PASSWORD || '',
};

export interface SasStoredProcessParams {
  serverUrl: string;
  username: string;
  password: string;
  program: string;
  parameters?: Record<string, string>;
}

export interface SasExecutionResult {
  success: boolean;
  html?: string;
  error?: string;
  executedAt: Date;
  duration: number;
}

// 세션 쿠키 캐시 (SAS 서버별)
const sessionCookieCache: Map<string, { cookies: string; expires: Date }> = new Map();

/**
 * Set-Cookie 헤더에서 Cookie 헤더 형식으로 변환
 * Set-Cookie: JSESSIONID=abc123; Path=/; HttpOnly -> JSESSIONID=abc123
 */
function parseCookies(setCookieHeader: string): string {
  // 여러 쿠키가 있을 수 있음 (쉼표로 구분되거나 여러 헤더)
  const cookies: string[] = [];
  
  // Set-Cookie 헤더에서 쿠키 이름=값 부분만 추출
  const parts = setCookieHeader.split(/,(?=[^;]*=)/); // 쿠키 경계에서 분리
  
  for (const part of parts) {
    const match = part.trim().match(/^([^=]+=[^;]+)/);
    if (match) {
      cookies.push(match[1].trim());
    }
  }
  
  return cookies.join('; ');
}

/**
 * SAS Logon Manager 폼 기반 인증
 * 
 * 2단계 인증 흐름:
 * 1. GET /SASLogon/login → 로그인 페이지 + hidden 필드(lt, execution) + 세션 쿠키
 * 2. POST /SASLogon/login → credentials + hidden 필드 → SASSESSION 쿠키 획득
 */
async function initSasSession(serverUrl: string, username: string, password: string): Promise<string | null> {
  const cacheKey = `${serverUrl}:${username}`;
  const cached = sessionCookieCache.get(cacheKey);
  
  // 캐시된 쿠키가 있고 만료되지 않았으면 재사용
  if (cached && cached.expires > new Date()) {
    console.log(`[SAS] Using cached session cookie`);
    return cached.cookies;
  }
  
  // 캐시 무효화
  sessionCookieCache.delete(cacheKey);
  
  try {
    console.log(`[SAS] Starting 2-step form-based authentication...`);
    
    // 쿠키 jar (모든 쿠키 수집)
    let allCookies: string[] = [];
    
    // ========================================
    // Step 1: GET 로그인 페이지 (hidden 필드 + 세션 쿠키)
    // ========================================
    const loginPageUrl = `${serverUrl}/SASLogon/login`;
    console.log(`[SAS] Step 1: GET login page: ${loginPageUrl}`);
    
    const loginPageResponse = await fetch(loginPageUrl, {
      method: 'GET',
      headers: {
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'ko-KR,ko;q=0.9',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      },
      redirect: 'follow',
    });
    
    // 세션 쿠키 수집
    const step1Cookies = loginPageResponse.headers.get('set-cookie');
    if (step1Cookies) {
      allCookies.push(parseCookies(step1Cookies));
      console.log(`[SAS] Step 1 cookies: ${allCookies[0].substring(0, 50)}...`);
    }
    
    const loginPageHtml = await loginPageResponse.text();
    
    // hidden 필드 파싱 (lt, execution, _eventId 등)
    const ltMatch = loginPageHtml.match(/name="lt"\s+value="([^"]+)"/);
    const executionMatch = loginPageHtml.match(/name="execution"\s+value="([^"]+)"/);
    const eventIdMatch = loginPageHtml.match(/name="_eventId"\s+value="([^"]+)"/);
    
    const lt = ltMatch ? ltMatch[1] : '';
    const execution = executionMatch ? executionMatch[1] : '';
    const eventId = eventIdMatch ? eventIdMatch[1] : 'submit';
    
    console.log(`[SAS] Hidden fields: lt=${lt ? 'found' : 'none'}, execution=${execution ? 'found' : 'none'}, _eventId=${eventId}`);
    
    // ========================================
    // Step 2: POST 로그인 폼 (credentials + hidden 필드)
    // ========================================
    console.log(`[SAS] Step 2: POST login form with credentials...`);
    
    const loginFormData = new URLSearchParams();
    loginFormData.append('username', username);
    loginFormData.append('password', password);
    if (lt) loginFormData.append('lt', lt);
    if (execution) loginFormData.append('execution', execution);
    loginFormData.append('_eventId', eventId);
    loginFormData.append('submit', 'Log In');
    
    const loginResponse = await fetch(loginPageUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'ko-KR,ko;q=0.9',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Origin': serverUrl,
        'Referer': loginPageUrl,
        'Cookie': allCookies.join('; '),
      },
      body: loginFormData.toString(),
      redirect: 'follow',
    });
    
    console.log(`[SAS] Step 2 response status: ${loginResponse.status}`);
    
    // Step 2 쿠키 수집 (SASSESSION 포함 기대)
    const step2Cookies = loginResponse.headers.get('set-cookie');
    if (step2Cookies) {
      allCookies.push(parseCookies(step2Cookies));
      console.log(`[SAS] Step 2 cookies: ${step2Cookies.substring(0, 100)}...`);
    }
    
    // 응답 본문 확인
    const loginResultHtml = await loginResponse.text();
    const isStillLoginPage = loginResultHtml.includes('SAS Logon Manager') || 
                              loginResultHtml.includes('id="loginbox"') || 
                              loginResultHtml.includes('Invalid credentials');
    
    if (isStillLoginPage) {
      console.error(`[SAS] Login failed - still showing login page or invalid credentials`);
      console.error(`[SAS] Response preview: ${loginResultHtml.substring(0, 300)}...`);
      return null;
    }
    
    // 모든 쿠키 병합
    const finalCookies = allCookies.join('; ');
    console.log(`[SAS] Authentication successful! Final cookies: ${finalCookies.substring(0, 80)}...`);
    
    // 30분 캐시
    const expires = new Date(Date.now() + 30 * 60 * 1000);
    sessionCookieCache.set(cacheKey, { cookies: finalCookies, expires });
    
    return finalCookies;
  } catch (error) {
    console.error(`[SAS] Session initialization error:`, error);
    return null;
  }
}

export async function executeSasStoredProcess(params: SasStoredProcessParams): Promise<SasExecutionResult> {
  const startTime = Date.now();
  
  try {
    // 1. 먼저 세션 초기화하여 쿠키 획득 (브라우저의 $(document).ready와 동일)
    console.log(`[SAS] Step 1: Initializing session...`);
    const sessionCookie = await initSasSession(params.serverUrl, params.username, params.password);
    
    if (sessionCookie === null) {
      return {
        success: false,
        error: 'SAS 세션 초기화 실패: 자격 증명을 확인하세요.',
        executedAt: new Date(),
        duration: Date.now() - startTime,
      };
    }
    
    // 2. 세션 쿠키와 함께 실제 Stored Process 호출
    console.log(`[SAS] Step 2: Executing stored process with session cookie`);
    
    // HTML 페이지와 동일하게 URL 구성
    const url = `${params.serverUrl}/SASStoredProcess/do?_username=${encodeURIComponent(params.username)}&_password=${encodeURIComponent(params.password)}`;
    
    // FormData 구성 (HTML과 동일)
    const formData = new FormData();
    formData.append('_action', 'execute');
    formData.append('_program', params.program);
    
    if (params.parameters) {
      for (const [key, value] of Object.entries(params.parameters)) {
        formData.append(key, value);
      }
    }
    
    console.log(`[SAS] Executing stored process: ${params.program}`);
    console.log(`[SAS] Parameters:`, params.parameters);
    
    // 세션 쿠키 포함 헤더
    const headers: Record<string, string> = {
      'Accept': 'text/html,*/*',
      'Accept-Language': 'ko-KR,ko;q=0.9',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Origin': params.serverUrl,
      'Referer': `${params.serverUrl}/sas.html`,
      'X-Requested-With': 'XMLHttpRequest', // jQuery Ajax 기본 헤더
    };
    
    // 세션 쿠키가 있으면 Cookie 헤더 추가
    if (sessionCookie) {
      headers['Cookie'] = sessionCookie;
      console.log(`[SAS] Using session cookie: ${sessionCookie.substring(0, 50)}...`);
    }
    
    // URL에 자격 증명 포함 (sas.html과 동일)
    const storedProcessUrl = `${params.serverUrl}/SASStoredProcess/do?_username=${encodeURIComponent(params.username)}&_password=${encodeURIComponent(params.password)}`;
    
    console.log(`[SAS] Calling stored process...`);
    
    // AbortController로 타임아웃 설정 (60초)
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 60000);
    
    let response: Response | null = null;
    let currentCookies = sessionCookie;
    let redirectCount = 0;
    const maxRedirects = 15;
    let currentUrl = storedProcessUrl;
    let finalFormData: FormData | null = formData;
    
    try {
      // 수동 리다이렉트 처리 (쿠키 수집 + 최종 POST)
      while (redirectCount < maxRedirects) {
        const requestHeaders: Record<string, string> = { ...headers };
        if (currentCookies) {
          requestHeaders['Cookie'] = currentCookies;
        }
        
        // 첫 번째와 마지막 요청은 POST, 중간 리다이렉트는 GET
        const isFirstRequest = redirectCount === 0;
        const method = isFirstRequest ? 'POST' : 'GET';
        
        response = await fetch(currentUrl, {
          method,
          headers: requestHeaders,
          body: isFirstRequest ? finalFormData : undefined,
          redirect: 'manual',
          signal: controller.signal,
        });
        
        console.log(`[SAS] Response ${redirectCount}: status=${response.status}, url=${currentUrl.substring(0, 60)}...`);
        
        // 쿠키 수집
        const newCookies = response.headers.get('set-cookie');
        if (newCookies) {
          const parsedNew = parseCookies(newCookies);
          if (parsedNew) {
            currentCookies = currentCookies ? `${currentCookies}; ${parsedNew}` : parsedNew;
          }
        }
        
        // 리다이렉트 처리 (3xx)
        if (response.status >= 300 && response.status < 400) {
          const location = response.headers.get('location');
          if (!location) {
            throw new Error('리다이렉트 Location 헤더 없음');
          }
          
          currentUrl = location.startsWith('http') ? location : `${params.serverUrl}${location}`;
          redirectCount++;
          
          // 마지막 리다이렉트가 /SASStoredProcess/do로 돌아오면 POST로 재요청
          if (currentUrl.includes('/SASStoredProcess/do') && !currentUrl.includes('j_spring_cas_security_check')) {
            console.log(`[SAS] Final redirect to stored process, will POST with FormData`);
            // 다음 반복에서 POST로 요청
            const postHeaders: Record<string, string> = { ...headers };
            if (currentCookies) {
              postHeaders['Cookie'] = currentCookies;
            }
            
            response = await fetch(currentUrl, {
              method: 'POST',
              headers: postHeaders,
              body: formData,
              redirect: 'manual',
              signal: controller.signal,
            });
            
            console.log(`[SAS] Final POST response: status=${response.status}`);
            
            // 쿠키 수집
            const finalCookies = response.headers.get('set-cookie');
            if (finalCookies) {
              const parsedFinal = parseCookies(finalCookies);
              if (parsedFinal) {
                currentCookies = currentCookies ? `${currentCookies}; ${parsedFinal}` : parsedFinal;
              }
            }
            
            // 200이면 성공
            if (response.status === 200) {
              break;
            }
          }
          continue;
        }
        
        // 성공 또는 오류 응답
        break;
      }
      
      if (redirectCount >= maxRedirects) {
        throw new Error(`최대 리다이렉트 횟수(${maxRedirects}) 초과`);
      }
      
      if (!response) {
        throw new Error('응답 없음');
      }
    } catch (fetchError) {
      clearTimeout(timeoutId);
      const errorMsg = fetchError instanceof Error ? fetchError.message : 'Unknown fetch error';
      console.error(`[SAS] Fetch error details:`, fetchError);
      throw new Error(`네트워크 오류: ${errorMsg}`);
    }
    clearTimeout(timeoutId);
    
    if (!response) {
      throw new Error('응답 없음');
    }
    
    console.log(`[SAS] Final response status: ${response.status}`);
    
    if (!response.ok) {
      throw new Error(`SAS server returned ${response.status}: ${response.statusText}`);
    }
    
    const html = await response.text();
    const duration = Date.now() - startTime;
    
    // 로그인 페이지 감지 - 인증 실패 시 SAS Logon Manager 페이지 반환
    if (html.includes('SAS Logon Manager') || html.includes('id="loginbox"') || html.includes('id="credentials"')) {
      console.error(`[SAS] Authentication failed - login page returned`);
      // 세션 캐시 무효화
      sessionCookieCache.delete(`${params.serverUrl}:${params.username}`);
      return {
        success: false,
        error: 'SAS 서버 인증 실패: 로그인 페이지가 반환되었습니다. 사용자명/비밀번호를 확인하세요.',
        executedAt: new Date(),
        duration,
      };
    }
    
    console.log(`[SAS] Stored process completed in ${duration}ms (${html.length} bytes)`);
    
    return {
      success: true,
      html,
      executedAt: new Date(),
      duration,
    };
  } catch (error) {
    const duration = Date.now() - startTime;
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    
    console.error(`[SAS] Stored process failed:`, errorMessage);
    
    return {
      success: false,
      error: errorMessage,
      executedAt: new Date(),
      duration,
    };
  }
}

export async function testSasConnection(serverUrl: string, username: string, password: string): Promise<boolean> {
  try {
    // initSasSession을 통해 세션 초기화 테스트 (Hello World 호출 포함)
    console.log(`[SAS] Testing connection via session initialization...`);
    
    const sessionCookie = await initSasSession(serverUrl, username, password);
    
    if (sessionCookie === null) {
      console.error('[SAS] Connection test failed: session initialization failed');
      return false;
    }
    
    console.log(`[SAS] Connection test successful (session cookie obtained)`);
    return true;
  } catch (error) {
    console.error('[SAS] Connection test failed:', error);
    return false;
  }
}

// ============================================================================
// SAS 자동 감지 시스템 (Auto-Detection)
// ============================================================================

// SAS 연결 상태 캐시
interface SasConnectionStatus {
  available: boolean;
  lastChecked: Date;
  serverUrl: string;
  errorMessage?: string;
}

let sasConnectionCache: SasConnectionStatus | null = null;
const SAS_CHECK_INTERVAL = 5 * 60 * 1000; // 5분마다 재확인
const SAS_CONNECTION_TIMEOUT = 5000; // 5초 타임아웃

// SAS 연계 전역 활성화/비활성화 상태
// 환경변수 SAS_INTEGRATION_ENABLED로 기본값 설정 가능 (폐쇄망은 'false' 권장)
let sasIntegrationEnabled = process.env.SAS_INTEGRATION_ENABLED !== 'false';

/**
 * SAS 연계 활성화 상태 확인
 */
export function isSasIntegrationEnabled(): boolean {
  return sasIntegrationEnabled;
}

/**
 * SAS 연계 활성화/비활성화 토글
 */
export function setSasIntegrationEnabled(enabled: boolean): void {
  sasIntegrationEnabled = enabled;
  if (!enabled) {
    console.log('[SAS] SAS 연계가 비활성화되었습니다. 자동 감지가 중단됩니다.');
  } else {
    console.log('[SAS] SAS 연계가 활성화되었습니다.');
    // 활성화 시 캐시 초기화하여 다시 체크
    resetSasCache();
  }
}

/**
 * SAS 서버 가용성 확인 (타임아웃 포함)
 * 시스템 시작 시 또는 주기적으로 호출됨
 */
export async function checkSasAvailability(): Promise<SasConnectionStatus> {
  const now = new Date();
  const serverUrl = SAS_DEFAULT_CONFIG.serverUrl;
  
  // SAS 연계가 비활성화된 경우 체크 스킵
  if (!sasIntegrationEnabled) {
    const disabledStatus: SasConnectionStatus = {
      available: false,
      lastChecked: now,
      serverUrl,
      errorMessage: 'SAS 연계가 비활성화되어 있습니다.',
    };
    sasConnectionCache = disabledStatus;
    return disabledStatus;
  }
  
  // 캐시된 결과가 있고, 5분 이내면 캐시 반환
  if (sasConnectionCache && (now.getTime() - sasConnectionCache.lastChecked.getTime()) < SAS_CHECK_INTERVAL) {
    return sasConnectionCache;
  }
  const username = SAS_DEFAULT_CONFIG.username;
  const password = SAS_DEFAULT_CONFIG.password;
  
  console.log(`[SAS Auto-Detection] Checking SAS server availability: ${serverUrl}`);
  
  try {
    // AbortController로 타임아웃 구현
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), SAS_CONNECTION_TIMEOUT);
    
    const testProgram = '%2FProducts%2FSAS+Intelligence+Platform%2FSamples%2FSample%3A+Hello+World';
    const url = `${serverUrl}/SASStoredProcess/do?_username=${encodeURIComponent(username)}&_password=${encodeURIComponent(password)}`;
    
    const formData = new URLSearchParams();
    formData.append('_program', testProgram);
    
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: formData.toString(),
      signal: controller.signal,
    });
    
    clearTimeout(timeoutId);
    
    const available = response.ok;
    
    sasConnectionCache = {
      available,
      lastChecked: now,
      serverUrl,
      errorMessage: available ? undefined : `HTTP ${response.status}`,
    };
    
    if (available) {
      console.log(`✅ [SAS Auto-Detection] SAS 서버 연결 성공 - SAS 연계 활성화됨`);
    } else {
      console.log(`⚠️ [SAS Auto-Detection] SAS 서버 응답 오류 (${response.status}) - SAS 연계 비활성화됨`);
    }
    
    return sasConnectionCache;
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    const isTimeout = errorMessage.includes('abort');
    
    sasConnectionCache = {
      available: false,
      lastChecked: now,
      serverUrl,
      errorMessage: isTimeout ? '연결 타임아웃 (5초)' : errorMessage,
    };
    
    if (isTimeout) {
      console.log(`⚠️ [SAS Auto-Detection] SAS 서버 연결 타임아웃 - 폐쇄망 환경으로 판단, SAS 연계 비활성화됨`);
    } else {
      console.log(`⚠️ [SAS Auto-Detection] SAS 서버 연결 실패: ${errorMessage} - SAS 연계 비활성화됨`);
    }
    
    return sasConnectionCache;
  }
}

/**
 * 현재 SAS 연결 상태 반환 (캐시된 값)
 */
export function getSasStatus(): SasConnectionStatus | null {
  return sasConnectionCache;
}

/**
 * SAS 데이터셋의 변수(컬럼) 목록 조회
 * PROC CONTENTS 결과를 파싱하여 변수 정보 반환
 * 
 * @param dataName 데이터셋 이름 (예: hbi.hmeq)
 * @returns 변수 목록 또는 null
 */
export interface SasVariable {
  name: string;
  type: 'numeric' | 'character';
  length: number;
  label?: string;
}

export interface SasDatasetInfo {
  success: boolean;
  dataName: string;
  variables?: SasVariable[];
  variableNames?: string[];  // 간단한 변수명 목록
  error?: string;
}

// 하드코딩된 SAS 데이터셋 변수 정보 (SAS 서버 접근 불가 시 사용)
const SAS_DATASET_METADATA: Record<string, SasVariable[]> = {
  'hbi.hmeq': [
    { name: 'BAD', type: 'numeric', length: 8, label: '대출 부실 여부 (0=정상, 1=부실)' },
    { name: 'LOAN', type: 'numeric', length: 8, label: '대출 금액' },
    { name: 'MORTDUE', type: 'numeric', length: 8, label: '주택담보대출 잔액' },
    { name: 'VALUE', type: 'numeric', length: 8, label: '현재 부동산 가치' },
    { name: 'REASON', type: 'character', length: 8, label: '대출 목적 (DebtCon/HomeImp)' },
    { name: 'JOB', type: 'character', length: 8, label: '직업 분류' },
    { name: 'YOJ', type: 'numeric', length: 8, label: '현재 직장 근속 연수' },
    { name: 'DEROG', type: 'numeric', length: 8, label: '불량 신용 보고 수' },
    { name: 'DELINQ', type: 'numeric', length: 8, label: '연체 신용 라인 수' },
    { name: 'CLAGE', type: 'numeric', length: 8, label: '가장 오래된 신용 라인 연령(월)' },
    { name: 'NINQ', type: 'numeric', length: 8, label: '최근 신용 조회 수' },
    { name: 'CLNO', type: 'numeric', length: 8, label: '신용 라인 수' },
    { name: 'DEBTINC', type: 'numeric', length: 8, label: '부채 대 소득 비율' },
  ],
};

// SAS 모델별 기본 매개변수 정보
export interface SasModelDefaultParams {
  modelId: string;
  program: string;
  data: string;
  class?: string;      // 범주형 독립변수
  interval?: string;   // 연속형 독립변수
  target?: string;     // 종속변수
  description: string;
}

export const SAS_MODEL_DEFAULT_PARAMS: SasModelDefaultParams[] = [
  {
    modelId: 'sas_001',
    program: '/ANALYTICS/sas_001',
    data: 'hbi.hmeq',
    class: 'job reason',       // 독립변수: 반드시 범주형 변수
    interval: 'yoj loan',      // 독립변수: 반드시 연속형 변수
    target: 'bad',             // 종속변수: 반드시 범주형 변수
    description: '로지스틱 회귀 - hbi.hmeq 데이터의 bad(대출 부실) 예측',
  },
  {
    modelId: 'sas_002',
    program: '/ANALYTICS/sas_002',
    data: 'hbi.hmeq',
    interval: 'yoj loan',      // 독립변수: 반드시 연속형 변수
    target: 'value',           // 종속변수: 반드시 연속형 변수
    description: '선형 회귀 - hbi.hmeq 데이터의 value(부동산 가치) 예측',
  },
  {
    modelId: 'sas_003',
    program: '/ANALYTICS/sas_003',
    data: 'hbi.hmeq',
    interval: 'yoj loan',      // 반드시 2개 이상 변수
    description: '상관 분석 - yoj(근속연수)와 loan(대출금액) 상관관계',
  },
];

/**
 * SAS 모델의 기본 매개변수 조회
 */
export function getSasModelDefaultParams(modelId: string): SasModelDefaultParams | undefined {
  return SAS_MODEL_DEFAULT_PARAMS.find(m => m.modelId === modelId);
}

/**
 * 모든 SAS 모델의 기본 매개변수 목록 반환
 */
export function getAllSasModelDefaultParams(): SasModelDefaultParams[] {
  return SAS_MODEL_DEFAULT_PARAMS;
}

export async function getSasDatasetVariables(dataName: string): Promise<SasDatasetInfo> {
  // 1. 하드코딩된 메타데이터 먼저 확인
  const normalizedName = dataName.toLowerCase().trim();
  const cachedMetadata = SAS_DATASET_METADATA[normalizedName];
  
  if (cachedMetadata) {
    console.log(`[SAS] Using cached metadata for ${dataName}: ${cachedMetadata.length} variables`);
    return {
      success: true,
      dataName,
      variables: cachedMetadata,
      variableNames: cachedMetadata.map(v => v.name),
    };
  }
  
  // 2. SAS 서버 연결 가능 시 PROC CONTENTS 호출 (향후 구현)
  if (!isSasAvailable()) {
    console.log(`[SAS] Server not available, cannot fetch metadata for ${dataName}`);
    return {
      success: false,
      dataName,
      error: 'SAS 서버에 연결할 수 없습니다. 데이터셋 정보를 조회하려면 SAS 서버가 필요합니다.',
    };
  }
  
  // TODO: SAS 서버에서 PROC CONTENTS 호출하여 변수 목록 조회
  // 현재는 하드코딩된 데이터만 지원
  return {
    success: false,
    dataName,
    error: `데이터셋 '${dataName}'의 메타데이터가 등록되지 않았습니다. hbi.hmeq 데이터셋만 현재 지원됩니다.`,
  };
}

/**
 * 사용 가능한 SAS 데이터셋 목록 반환
 */
export function getAvailableSasDatasets(): string[] {
  return Object.keys(SAS_DATASET_METADATA);
}

/**
 * SAS 연결 상태 캐시 초기화 (재확인 강제)
 */
export function resetSasCache(): void {
  sasConnectionCache = null;
  console.log('[SAS Auto-Detection] Cache reset, next check will re-verify connection');
}

/**
 * SAS 연계 사용 가능 여부 (간단한 boolean 반환)
 */
export function isSasAvailable(): boolean {
  return sasConnectionCache?.available ?? false;
}

export const SAS_PREDEFINED_MODELS = [
  {
    id: 'sas_001',
    name: '로지스틱 회귀',
    program: '/ANALYTICS/sas_001',
    description: '범주형 종속변수 예측을 위한 로지스틱 회귀 분석',
    parameters: [
      { name: 'data', type: 'string', description: '데이터명 (예: hbi.hmeq)', required: true },
      { name: 'class', type: 'string', description: '독립변수 (범주형)', required: true },
      { name: 'interval', type: 'string', description: '독립변수 (연속형)', required: true },
      { name: 'target', type: 'string', description: '종속변수 (범주형)', required: true },
    ],
  },
  {
    id: 'sas_002',
    name: '선형 회귀',
    program: '/ANALYTICS/sas_002',
    description: '연속형 종속변수 예측을 위한 선형 회귀 분석',
    parameters: [
      { name: 'data', type: 'string', description: '데이터명', required: true },
      { name: 'interval', type: 'string', description: '독립변수 (연속형)', required: true },
      { name: 'target', type: 'string', description: '종속변수 (연속형)', required: true },
    ],
  },
  {
    id: 'sas_003',
    name: '상관 분석',
    program: '/ANALYTICS/sas_003',
    description: '변수 간 상관관계 분석',
    parameters: [
      { name: 'data', type: 'string', description: '데이터명', required: true },
      { name: 'interval', type: 'string', description: '분석 변수 (2개 이상)', required: true },
    ],
  },
];
