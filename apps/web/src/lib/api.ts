import {
  healthResponseSchema,
  type ActivateAccountInput,
  type AuthUser,
  type ForgotPasswordInput,
  type HealthResponse,
  type LoginInput,
  type ResendLoginOtpInput,
  type ResetPasswordInput,
  type VerifyLoginOtpInput,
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

export interface AuthResponsePayload {
  accessToken: string;
  user: AuthUser;
}

export interface OtpChallengePayload {
  otpRequired: true;
  challengeToken: string;
  maskedEmail: string;
  expiresInSeconds: number;
  resendCooldownSeconds: number;
  role: string;
  libraryName?: string | null;
}

export interface PublicAuthContextDto {
  hostKind: string;
  isMainDomain: boolean;
  isTenantHost: boolean;
  library: {
    id: string;
    name: string;
    subdomainSlug: string;
    logoUrl: string | null;
    primaryColor: string;
    accentColor: string;
    tagline: string | null;
  } | null;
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

export async function uploadFormDataWithProgress<T>(
  path: string,
  method: 'POST' | 'PATCH',
  formData: FormData,
  onProgress?: (percent: number) => void,
): Promise<T> {
  if (import.meta.env.MODE === 'test' || typeof XMLHttpRequest === 'undefined') {
    onProgress?.(50);
    const result = await apiRequest<T>(path, { method, body: formData });
    onProgress?.(100);
    return result;
  }

  const sendOnce = (authToken: string | null): Promise<{ status: number; bodyText: string }> =>
    new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open(method, `${API_BASE}${path}`);
      xhr.withCredentials = true;
      if (authToken) {
        xhr.setRequestHeader('Authorization', `Bearer ${authToken}`);
      }
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          const pct = Math.min(99, Math.round((event.loaded / event.total) * 100));
          onProgress?.(pct);
        }
      };
      xhr.onload = () => {
        resolve({ status: xhr.status, bodyText: xhr.responseText });
      };
      xhr.onerror = () => reject(new Error('Network error while uploading image'));
      xhr.send(formData);
    });

  let res = await sendOnce(useAuthStore.getState().accessToken);
  if (res.status === 401) {
    const refreshed = await refreshSession();
    if (refreshed) {
      res = await sendOnce(refreshed.accessToken);
    }
  }

  if (res.status < 200 || res.status >= 300) {
    try {
      const parsed = JSON.parse(res.bodyText) as { error?: { code?: string; message?: string } };
      throw new ApiClientError(
        res.status,
        parsed.error?.code ?? 'UPLOAD_ERROR',
        parsed.error?.message ?? `Upload failed (${res.status})`,
      );
    } catch (err) {
      if (err instanceof ApiClientError) throw err;
      throw new ApiClientError(res.status, 'UPLOAD_ERROR', `Upload failed (${res.status})`);
    }
  }

  onProgress?.(100);
  return JSON.parse(res.bodyText) as T;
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

export async function fetchPublicAuthContextApi(
  slug?: string,
): Promise<PublicAuthContextDto> {
  const qs = slug ? `?slug=${encodeURIComponent(slug)}` : '';
  return apiRequest<PublicAuthContextDto>(`/public/auth-context${qs}`, {
    skipAuthRetry: true,
  });
}

export async function loginApi(
  input: LoginInput & { portal?: 'admin' | 'owner'; tenantSlug?: string },
): Promise<OtpChallengePayload> {
  return apiRequest<OtpChallengePayload>('/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
    skipAuthRetry: true,
  });
}

export async function adminLoginApi(input: LoginInput): Promise<OtpChallengePayload> {
  return apiRequest<OtpChallengePayload>('/auth/admin/login', {
    method: 'POST',
    body: JSON.stringify(input),
    skipAuthRetry: true,
  });
}

export async function ownerLoginApi(
  input: LoginInput & { tenantSlug?: string },
): Promise<OtpChallengePayload> {
  return apiRequest<OtpChallengePayload>('/auth/owner/login', {
    method: 'POST',
    body: JSON.stringify(input),
    skipAuthRetry: true,
  });
}

export async function verifyLoginOtpApi(
  input: VerifyLoginOtpInput,
): Promise<AuthResponsePayload> {
  return apiRequest<AuthResponsePayload>('/auth/login/verify-otp', {
    method: 'POST',
    body: JSON.stringify(input),
    skipAuthRetry: true,
  });
}

export async function resendLoginOtpApi(
  input: ResendLoginOtpInput,
): Promise<OtpChallengePayload> {
  return apiRequest<OtpChallengePayload>('/auth/login/resend-otp', {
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
