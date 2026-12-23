export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:4000/api/v1'
).replace(/\/+$/, '');

export const WS_REALTIME_URL =
  process.env.NEXT_PUBLIC_WS_URL || 'http://localhost:4000/realtime';

export function resolveMediaUrl(
  urlOrPath: string | null | undefined,
  explicitToken?: string | null,
): string | null {
  if (!urlOrPath) return null;
  if (
    urlOrPath.startsWith('data:') ||
    urlOrPath.startsWith('blob:') ||
    urlOrPath.startsWith('http://') ||
    urlOrPath.startsWith('https://')
  ) {
    return urlOrPath;
  }
  const hostOrigin = API_BASE_URL.replace(/\/api\/v1$/, '');
  const fullUrl = `${hostOrigin}${urlOrPath.startsWith('/') ? '' : '/'}${urlOrPath}`;
  const jwt =
    explicitToken ??
    (typeof window !== 'undefined'
      ? window.localStorage.getItem('alpr_jwt')
      : null);
  if (jwt && !jwt.startsWith('demo-jwt-') && !fullUrl.includes('token=')) {
    const sep = fullUrl.includes('?') ? '&' : '?';
    return `${fullUrl}${sep}token=${encodeURIComponent(jwt)}`;
  }
  return fullUrl;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {},
): Promise<T> {
  const { token, headers, ...rest } = options;
  const mergedHeaders: Record<string, string> = {
    ...(headers as Record<string, string>),
  };

  if (!(rest.body instanceof FormData) && !mergedHeaders['Content-Type']) {
    mergedHeaders['Content-Type'] = 'application/json';
  }
  if (token) {
    mergedHeaders['Authorization'] = `Bearer ${token}`;
  }

  const resp = await fetch(`${API_BASE_URL}/${path.replace(/^\/+/, '')}`, {
    ...rest,
    headers: mergedHeaders,
  });

  const json = await resp.json().catch(() => null);
  if (!resp.ok || (json && json.success === false)) {
    const errMsg =
      json?.error?.message || `HTTP ${resp.status}: Yêu cầu thất bại`;
    throw new Error(errMsg);
  }
  return (json && 'data' in json ? json.data : json) as T;
}
