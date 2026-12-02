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

  it('validates login inputs and redirects authenticated Library Owner to /owner', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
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
      }),
    );

    renderAt('/login');

    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByText(/enter a valid email address/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/email address/i), {
      target: { value: 'owner@apex.com' },
    });
    fireEvent.change(screen.getByLabelText(/password/i), {
      target: { value: 'OwnerPass123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    expect(await screen.findByText('Apex Study Library')).toBeInTheDocument();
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
