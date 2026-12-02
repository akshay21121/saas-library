import {
  healthResponseSchema,
  type ActivateAccountInput,
  type AuthUser,
  type ForgotPasswordInput,
  type HealthResponse,
  type LoginInput,
  type ResetPasswordInput,
} from '@librarypilot/shared';
import { useAuthStore } from '@/store/authStore';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api/v1';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
  }
}

interface AuthResponsePayload {
  accessToken: string;
  user: AuthUser;
}

let refreshPromise: Promise<AuthResponsePayload | null> | null = null;

async function parseError(response: Response): Promise<ApiClientError> {
  try {
    const body = (await response.json()) as { error?: { code?: string; message?: string } };
    return new ApiClientError(
      response.status,
      body.error?.code ?? 'API_ERROR',
      body.error?.message ?? `Request failed (${response.status})`,
    );
  } catch {
    return new ApiClientError(
      response.status,
      'API_ERROR',
      `Request failed (${response.status})`,
    );
  }
}

export async function refreshSession(): Promise<AuthResponsePayload | null> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch(`${API_BASE}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
        });
        if (!res.ok) {
          useAuthStore.getState().clearAuth();
          return null;
        }
        const data = (await res.json()) as AuthResponsePayload;
        useAuthStore.getState().setAuth(data.accessToken, data.user);
        return data;
      } catch {
        useAuthStore.getState().clearAuth();
        return null;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { skipAuthRetry?: boolean } = {},
): Promise<T> {
  const { skipAuthRetry, headers, ...rest } = options;
  const token = useAuthStore.getState().accessToken;

  const makeFetch = (authToken: string | null) => {
    const isFormData = typeof FormData !== 'undefined' && rest.body instanceof FormData;
    return fetch(`${API_BASE}${path}`, {
      credentials: 'include',
      ...rest,
      headers: {
        ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        ...(headers ?? {}),
      },
    });
  };

  let response = await makeFetch(token);

  if (response.status === 401 && !skipAuthRetry) {
    const refreshed = await refreshSession();
    if (refreshed) {
      response = await makeFetch(refreshed.accessToken);
    }
  }

  if (!response.ok) {
    throw await parseError(response);
  }

  return (await response.json()) as T;
}

export async function fetchApiHealth(): Promise<HealthResponse> {
  const response = await fetch(`${API_BASE}/health`, {
    credentials: 'include',
  });
  if (!response.ok) {
    throw new Error(`Health check failed with status ${response.status}`);
  }
  const json: unknown = await response.json();
  return healthResponseSchema.parse(json);
}

export async function loginApi(input: LoginInput): Promise<AuthResponsePayload> {
  return apiRequest<AuthResponsePayload>('/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
    skipAuthRetry: true,
  });
}

export async function logoutApi(): Promise<void> {
  try {
    await apiRequest<{ ok: boolean }>('/auth/logout', {
      method: 'POST',
      skipAuthRetry: true,
    });
  } finally {
    useAuthStore.getState().clearAuth();
  }
}

export async function activateAccountApi(
  input: ActivateAccountInput,
): Promise<{ ok: boolean; email: string }> {
  return apiRequest<{ ok: boolean; email: string }>('/auth/activate', {
    method: 'POST',
    body: JSON.stringify(input),
    skipAuthRetry: true,
  });
}

export async function forgotPasswordApi(
  input: ForgotPasswordInput,
): Promise<{ ok: boolean; message: string }> {
  return apiRequest<{ ok: boolean; message: string }>('/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify(input),
    skipAuthRetry: true,
  });
}

export async function resetPasswordApi(
  input: ResetPasswordInput,
): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>('/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify(input),
    skipAuthRetry: true,
  });
}

export async function stopInspectionApi(): Promise<AuthResponsePayload> {
  return apiRequest<AuthResponsePayload>('/auth/inspection/stop', {
    method: 'POST',
  });
}
