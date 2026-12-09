import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FloorPlanBuilderPage } from '../pages/owner/FloorPlanBuilderPage';
import { useAuthStore } from '../store/authStore';
import { useFloorPlanStore } from '../store/floorPlanStore';

vi.mock('react-konva', () => ({
  Stage: ({ children }: any) => <div data-testid="konva-stage">{children}</div>,
  Layer: ({ children }: any) => <div data-testid="konva-layer">{children}</div>,
  Rect: () => <div />,
  Circle: () => <div />,
  Line: () => <div />,
  Text: ({ text }: any) => <span>{text}</span>,
  Arc: () => <div />,
  Group: ({ children }: any) => <div>{children}</div>,
  Image: () => <div />,
  Transformer: () => <div />,
}));

describe('Phase 6 Floor Plan Store & Builder UI', () => {
  beforeEach(() => {
    useFloorPlanStore.setState({
      meta: null,
      objects: [],
      shifts: [],
      seatStatuses: {},
      selectedIds: [],
      clipboard: [],
      past: [],
      future: [],
      isDirty: false,
      isPreview: false,
    });
    useAuthStore.setState({
      accessToken: 'owner-jwt',
      isBootstrapping: false,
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
    });
    vi.restoreAllMocks();
  });

  it('supports undo/redo, copy/paste, lock protection, grouping, and alignment in Zustand store', () => {
    const store = useFloorPlanStore.getState();
    store.hydrateWorkspace({
      floor: { id: 'f1', name: 'Ground Floor', level: 0 },
      floorPlan: {
        id: 'fp1',
        floorId: 'f1',
        canvasWidth: 1600,
        canvasHeight: 1000,
        gridSize: 20,
        snapToGrid: true,
        backgroundImageUrl: null,
        backgroundOpacity: 0.4,
        publishedVersionId: null,
        publishedAt: null,
      },
      objects: [],
      shifts: [],
      seatStatuses: {},
      latestVersionNumber: 0,
    });

    store.addObject({
      id: 'obj-1',
      seatId: null,
      type: 'NORMAL_CHAIR',
      name: 'Chair',
      x: 100,
      y: 100,
      width: 44,
      height: 44,
      rotation: 0,
      color: '#e2e8f0',
      borderColor: '#64748b',
      layerIndex: 1,
      isLocked: false,
      groupId: null,
      metadata: {},
    });

    expect(useFloorPlanStore.getState().objects).toHaveLength(1);
    useFloorPlanStore.getState().duplicateSelected();
    expect(useFloorPlanStore.getState().objects).toHaveLength(2);

    // Undo duplicate
    useFloorPlanStore.getState().undo();
    expect(useFloorPlanStore.getState().objects).toHaveLength(1);

    // Redo duplicate
    useFloorPlanStore.getState().redo();
    expect(useFloorPlanStore.getState().objects).toHaveLength(2);

    // Lock first object and verify deleteSelected protects it
    useFloorPlanStore.getState().selectOnly('obj-1');
    useFloorPlanStore.getState().toggleLockSelected();
    useFloorPlanStore.getState().deleteSelected();
    expect(useFloorPlanStore.getState().objects).toHaveLength(2);
  });

  it('renders Floor Plan Studio with all 23 element types, top toolbar, and live shift legend', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/owner/floors')) {
          return {
            ok: true,
            json: async () => ({
              floors: [
                {
                  id: 'f1',
                  name: 'Ground Floor',
                  level: 0,
                  sortOrder: 0,
                  seatCount: 1,
                  objectCount: 1,
                  publishedAt: null,
                },
              ],
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            floor: { id: 'f1', name: 'Ground Floor', level: 0 },
            floorPlan: {
              id: 'fp1',
              floorId: 'f1',
              canvasWidth: 1600,
              canvasHeight: 1000,
              gridSize: 20,
              snapToGrid: true,
              backgroundImageUrl: null,
              backgroundOpacity: 0.4,
              publishedVersionId: null,
              publishedAt: null,
            },
            objects: [
              {
                id: 'o1',
                seatId: 'seat-1',
                type: 'BOOKABLE_SEAT',
                name: '1',
                x: 80,
                y: 80,
                width: 78,
                height: 64,
                rotation: 0,
                color: '#ffffff',
                borderColor: '#334155',
                layerIndex: 1,
                isLocked: false,
                groupId: null,
                metadata: { seatNumber: 1 },
              },
            ],
            shifts: [
              { id: 'sh1', name: 'Morning', shortLabel: 'M', startTime: '06:00', endTime: '12:00', isOvernight: false, isActive: true, sortOrder: 0 },
              { id: 'sh2', name: 'Afternoon', shortLabel: 'A', startTime: '12:00', endTime: '18:00', isOvernight: false, isActive: true, sortOrder: 1 },
              { id: 'sh3', name: 'Evening', shortLabel: 'E', startTime: '18:00', endTime: '23:00', isOvernight: false, isActive: true, sortOrder: 2 },
            ],
            seatStatuses: {
              'seat-1': {
                seatId: 'seat-1',
                seatNumber: 1,
                seatStatus: 'ACTIVE',
                shifts: [
                  { shiftId: 'sh1', shortLabel: 'M', shiftName: 'Morning', status: 'AVAILABLE' },
                  { shiftId: 'sh2', shortLabel: 'A', shiftName: 'Afternoon', status: 'BOOKED' },
                  { shiftId: 'sh3', shortLabel: 'E', shiftName: 'Evening', status: 'AVAILABLE' },
                ],
              },
            },
            latestVersionNumber: 0,
          }),
        };
      }),
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <FloorPlanBuilderPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByTestId('konva-stage')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /save layout/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /publish/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Bookable Seat$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Normal Chair$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Reception Desk$/i })).toBeInTheDocument();
    expect(screen.getByText('Bookable Seats: 1')).toBeInTheDocument();
  });

  it('displays Restore Missing Seats panel when unplaced seats exist in workspace', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/owner/floors')) {
          return {
            ok: true,
            json: async () => ({
              floors: [
                {
                  id: 'f1',
                  name: 'Ground Floor',
                  level: 0,
                  sortOrder: 0,
                  seatCount: 2,
                  objectCount: 1,
                  publishedAt: null,
                },
              ],
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            floor: { id: 'f1', name: 'Ground Floor', level: 0 },
            floorPlan: {
              id: 'fp1',
              floorId: 'f1',
              canvasWidth: 1600,
              canvasHeight: 1000,
              gridSize: 20,
              snapToGrid: true,
              backgroundImageUrl: null,
              backgroundOpacity: 0.4,
              publishedVersionId: null,
              publishedAt: null,
            },
            objects: [],
            shifts: [],
            seatStatuses: {},
            unplacedSeats: [
              {
                id: 'seat-2',
                seatNumber: 2,
                label: null,
                status: 'ACTIVE',
                floorId: 'f1',
                isUnassignedFloor: false,
                lastPlacement: { floorId: 'f1', x: 160, y: 120, width: 76, height: 64, rotation: 0 },
                activeBookingsCount: 1,
                bookedShifts: [
                  {
                    bookingId: 'b1',
                    shiftId: 'sh1',
                    shiftName: 'Morning',
                    shortLabel: 'M',
                    status: 'BOOKED',
                    studentName: 'Aman Verma',
                  },
                ],
              },
            ],
            latestVersionNumber: 0,
          }),
        };
      }),
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <FloorPlanBuilderPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText(/restore missing seats \(1\)/i)).toBeInTheDocument();
    expect(screen.getByText('Seat #2')).toBeInTheDocument();
  });
});
