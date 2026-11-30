import { QueryClient, QueryFunction } from "@tanstack/react-query";

async function throwIfResNotOk(res: Response) {
  if (!res.ok) {
    const text = (await res.text()) || res.statusText;
    throw new Error(`${res.status}: ${text}`);
  }
}

// Safe JSON parsing helper - handles HTML responses gracefully
export async function safeJsonParse(res: Response): Promise<any> {
  const contentType = res.headers.get('content-type') || '';
  const text = await res.text();
  
  // Check if response is HTML (error page)
  if (text.startsWith('<!DOCTYPE') || text.startsWith('<html') || contentType.includes('text/html')) {
    throw new Error('서버에서 예기치 않은 응답을 받았습니다. 페이지를 새로고침해 주세요.');
  }
  
  try {
    return JSON.parse(text);
  } catch (e) {
    console.error('JSON parse error:', text.substring(0, 200));
    throw new Error('서버 응답을 처리할 수 없습니다. 다시 시도해 주세요.');
  }
}

export async function apiRequest(url: string, options?: RequestInit): Promise<Response>;
/** Backwards-compatible overload for older callers using method, URL, body. */
export async function apiRequest(method: string, url: string, body?: unknown): Promise<Response>;
export async function apiRequest(
  urlOrMethod: string,
  optionsOrUrl?: RequestInit | string,
  legacyBody?: unknown,
): Promise<Response> {
  const legacy = typeof optionsOrUrl === "string";
  const url = legacy ? optionsOrUrl : urlOrMethod;
  const options = legacy
    ? { method: urlOrMethod, body: legacyBody == null ? undefined : JSON.stringify(legacyBody) }
    : optionsOrUrl;
  const method = options?.method || "GET";
  const res = await fetch(url, {
    ...options,
    method,
    headers: {
      ...(options?.body ? { "Content-Type": "application/json" } : {}),
      ...(options?.headers || {}),
    },
    body: options?.body,
    credentials: "include",
  });

  await throwIfResNotOk(res);
  return res;
}

type UnauthorizedBehavior = "returnNull" | "throw";
export const getQueryFn: <T>(options: {
  on401: UnauthorizedBehavior;
}) => QueryFunction<T> =
  ({ on401: unauthorizedBehavior }) =>
  async ({ queryKey }) => {
    const res = await fetch(queryKey.join("/") as string, {
      credentials: "include",
    });

    if (unauthorizedBehavior === "returnNull" && res.status === 401) {
      return null;
    }

    await throwIfResNotOk(res);
    return await res.json();
  };

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      queryFn: getQueryFn({ on401: "throw" }),
      refetchInterval: false,
      refetchOnWindowFocus: false,
      staleTime: Infinity,
      retry: false,
    },
    mutations: {
      retry: false,
    },
  },
});
