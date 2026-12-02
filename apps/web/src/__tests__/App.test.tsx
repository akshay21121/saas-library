import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../App';

describe('App shell', () => {
  it('renders LibraryPilot foundation shell and role links', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          status: 'ok',
          service: '@librarypilot/api',
          timestamp: new Date().toISOString(),
          environment: 'test',
          hostContext: { kind: 'LOCAL_DEV', host: 'localhost', slug: null },
        }),
      }),
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/']}>
          <App />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByText('LibraryPilot')).toBeInTheDocument();
    expect(screen.getByText('Supreme Admin')).toBeInTheDocument();
    expect(screen.getByText('Library Owner')).toBeInTheDocument();
  });
});
