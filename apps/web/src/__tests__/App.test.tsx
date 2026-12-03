import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../App';

describe('App shell & Public Marketing Website', () => {
  it('renders LibraryPilot public marketing website on main root without exposing Super Admin links', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          domain: 'library.masterdesk.in',
          supportEmail: 'support@library.masterdesk.in',
          homeContent: {},
          pages: [],
          posts: [],
          plans: [],
          libraries: [],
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

    expect(screen.getAllByText('LibraryPilot').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: 'Owner Login' })).toBeInTheDocument();
    expect(screen.getByText(/Visual Floor Plan Preview/i)).toBeInTheDocument();
    expect(screen.getByText(/Purpose-Built Library Management Features/i)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /super admin/i })).not.toBeInTheDocument();
  });
});
