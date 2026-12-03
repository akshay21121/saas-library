import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { useAuthStore } from '../store/authStore';

function renderAt(path: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Phase 3 Auth UI & Role Guards', () => {
  beforeEach(() => {
    useAuthStore.setState({
      accessToken: null,
      user: null,
      isBootstrapping: false,
    });
    vi.restoreAllMocks();
  });

  it('validates login inputs, requires 6-digit Email OTP, and redirects authenticated Library Owner to /owner', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/public/auth-context')) {
          return {
            ok: true,
            json: async () => ({
              hostKind: 'TENANT_SUBDOMAIN',
              isMainDomain: false,
              isTenantHost: true,
              library: {
                id: '22222222-2222-4222-8222-222222222222',
                name: 'Apex Study Library',
                subdomainSlug: 'apex',
                logoUrl: null,
                primaryColor: '#1e3a8a',
                accentColor: '#2563eb',
                tagline: 'Quiet Reading Zone',
              },
            }),
          };
        }
        if (url.includes('/auth/owner/login')) {
          return {
            ok: true,
            json: async () => ({
              otpRequired: true,
              challengeToken: 'challenge-token-1234567890123456',
              maskedEmail: 'ow***@apex.com',
              expiresInSeconds: 300,
              resendCooldownSeconds: 60,
              role: 'LIBRARY_OWNER',
              libraryName: 'Apex Study Library',
            }),
          };
        }
        if (url.includes('/auth/login/verify-otp')) {
          return {
            ok: true,
            json: async () => ({
              accessToken: 'jwt-token',
              user: {
                id: '11111111-1111-4111-8111-111111111111',
                email: 'owner@apex.com',
                name: 'Apex Owner',
                role: 'LIBRARY_OWNER',
                tenantId: '22222222-2222-4222-8222-222222222222',
                tenantName: 'Apex Study Library',
                subdomainSlug: 'apex',
                inspection: null,
              },
            }),
          };
        }
        return { ok: true, json: async () => ({}) };
      }),
    );

    renderAt('/login');

    fireEvent.click(screen.getByRole('button', { name: /sign in with email otp/i }));
    expect(await screen.findByText(/enter a valid email address/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/owner email address/i), {
      target: { value: 'owner@apex.com' },
    });
    fireEvent.change(screen.getByLabelText(/password/i), {
      target: { value: 'OwnerPass123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /sign in with email otp/i }));

    expect(await screen.findByText(/Email Verification Required/i)).toBeInTheDocument();
    expect(screen.getByText('ow***@apex.com')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/6-Digit Email OTP/i), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: /verify otp & sign in/i }));

    expect(await screen.findByText('Apex Study Library')).toBeInTheDocument();
  });

  it('renders dedicated Super Admin Console login on /admin and completes Email OTP sign-in', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/auth/admin/login')) {
          return {
            ok: true,
            json: async () => ({
              otpRequired: true,
              challengeToken: 'admin-challenge-token-123456789012',
              maskedEmail: 'ad***@library.masterdesk.in',
              expiresInSeconds: 300,
              resendCooldownSeconds: 60,
              role: 'SUPREME_ADMIN',
            }),
          };
        }
        if (url.includes('/auth/login/verify-otp')) {
          return {
            ok: true,
            json: async () => ({
              accessToken: 'admin-jwt-token',
              user: {
                id: '11111111-1111-4111-8111-111111111111',
                email: 'admin@library.masterdesk.in',
                name: 'Supreme Admin',
                role: 'SUPREME_ADMIN',
                tenantId: null,
                tenantName: null,
                subdomainSlug: null,
                inspection: null,
              },
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            totalLibraries: 0,
            activeLibraries: 0,
            trialLibraries: 0,
            suspendedLibraries: 0,
            estimatedMrr: 0,
            failedEmails: 0,
            recentLibraries: [],
            libraries: [],
            plans: [],
          }),
        };
      }),
    );

    renderAt('/admin');

    expect(await screen.findByText(/Super Admin Console/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/super admin email/i), {
      target: { value: 'admin@library.masterdesk.in' },
    });
    fireEvent.change(screen.getByLabelText(/password/i), {
      target: { value: 'AdminPass123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /continue with email otp/i }));

    expect(await screen.findByText('ad***@library.masterdesk.in')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/6-Digit Email OTP/i), {
      target: { value: '654321' },
    });
    fireEvent.click(screen.getByRole('button', { name: /verify otp & sign in/i }));

    expect(await screen.findByText(/Libraries & Provisioning/i)).toBeInTheDocument();
  });

  it('renders Read-Only Inspection banner when Supreme Admin inspects /owner', async () => {
    useAuthStore.setState({
      accessToken: 'admin-inspect-jwt',
      isBootstrapping: false,
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        email: 'admin@library.masterdesk.in',
        name: 'Supreme Admin',
        role: 'SUPREME_ADMIN',
        tenantId: null,
        tenantName: null,
        subdomainSlug: null,
        inspection: {
          tenantId: '22222222-2222-4222-8222-222222222222',
          tenantName: 'Bright Library',
          subdomainSlug: 'bright',
          readOnly: true,
        },
      },
    });

    renderAt('/owner');

    expect(await screen.findByText(/READ-ONLY INSPECTION MODE: Viewing/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Bright Library' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /exit inspection/i })).toBeInTheDocument();
  });

  it('activates owner account from token query parameter', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ ok: true, email: 'owner@apex.com' }),
      }),
    );

    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/activate?token=valid-activation-token-123456']}>
          <Routes>
            <Route path="/*" element={<App />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    fireEvent.change(screen.getByLabelText(/^new password$/i), {
      target: { value: 'StrongPass123' },
    });
    fireEvent.change(screen.getByLabelText(/confirm password/i), {
      target: { value: 'StrongPass123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /activate & set password/i }));

    await waitFor(() => {
      expect(screen.getByText(/owner@apex\.com/i)).toBeInTheDocument();
      expect(screen.getByText(/continue to login/i)).toBeInTheDocument();
    });
  });
});
