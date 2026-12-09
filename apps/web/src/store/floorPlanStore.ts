import { create } from 'zustand';
import type {
  FloorPlanObjectDto,
  FloorPlanWorkspaceDto,
  SeatLiveStatusDto,
  ShiftDto,
  UnplacedSeatDto,
} from '@/lib/floorPlanApi';

export interface FloorPlanMeta {
  floorPlanId: string;
  floorId: string;
  floorName: string;
  canvasWidth: number;
  canvasHeight: number;
  gridSize: number;
  snapToGrid: boolean;
  showGrid: boolean;
  backgroundImageUrl: string | null;
  backgroundOpacity: number;
  publishedAt: string | null;
  latestVersionNumber: number;
}

type AlignDirection = 'left' | 'centerH' | 'right' | 'top' | 'centerV' | 'bottom';

interface FloorPlanState {
  meta: FloorPlanMeta | null;
  objects: FloorPlanObjectDto[];
  shifts: ShiftDto[];
  seatStatuses: Record<string, SeatLiveStatusDto>;
  unplacedSeats: UnplacedSeatDto[];
  selectedIds: string[];
  clipboard: FloorPlanObjectDto[];
  past: FloorPlanObjectDto[][];
  future: FloorPlanObjectDto[][];
  zoom: number;
  pan: { x: number; y: number };
  toolMode: 'select' | 'pan';
  isPreview: boolean;
  isDirty: boolean;

  hydrateWorkspace: (workspace: FloorPlanWorkspaceDto) => void;
  setObjectsWithHistory: (updater: (prev: FloorPlanObjectDto[]) => FloorPlanObjectDto[]) => void;
  addObject: (obj: FloorPlanObjectDto) => void;
  updateObject: (id: string, patch: Partial<FloorPlanObjectDto>, recordHistory?: boolean) => void;
  replaceObject: (id: string, nextObj: FloorPlanObjectDto) => void;
  selectOnly: (id: string) => void;
  toggleSelection: (id: string) => void;
  selectMany: (ids: string[]) => void;
  clearSelection: () => void;
  deleteSelected: () => void;
  copySelected: () => void;
  pasteClipboard: () => void;
  duplicateSelected: () => void;
  groupSelected: () => void;
  ungroupSelected: () => void;
  toggleLockSelected: () => void;
  changeLayer: (direction: 'forward' | 'backward' | 'front' | 'back') => void;
  alignSelected: (direction: AlignDirection) => void;
  undo: () => void;
  redo: () => void;
  setZoom: (zoom: number) => void;
  setPan: (pan: { x: number; y: number }) => void;
  setToolMode: (mode: 'select' | 'pan') => void;
  setPreview: (preview: boolean) => void;
  updateMeta: (patch: Partial<FloorPlanMeta>) => void;
  markClean: (objects?: FloorPlanObjectDto[]) => void;
  setShifts: (shifts: ShiftDto[]) => void;
  removeUnplacedSeat: (seatId: string) => void;
  removeObjectById: (objectId: string) => void;
}

function cloneObjects(list: FloorPlanObjectDto[]): FloorPlanObjectDto[] {
  return list.map((item) => ({
    ...item,
    metadata: { ...item.metadata },
  }));
}

function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export const useFloorPlanStore = create<FloorPlanState>((set, get) => ({
  meta: null,
  objects: [],
  shifts: [],
  seatStatuses: {},
  unplacedSeats: [],
  selectedIds: [],
  clipboard: [],
  past: [],
  future: [],
  zoom: 1,
  pan: { x: 24, y: 24 },
  toolMode: 'select',
  isPreview: false,
  isDirty: false,

  hydrateWorkspace: (workspace) =>
    set({
      meta: {
        floorPlanId: workspace.floorPlan.id,
        floorId: workspace.floor.id,
        floorName: workspace.floor.name,
        canvasWidth: workspace.floorPlan.canvasWidth,
        canvasHeight: workspace.floorPlan.canvasHeight,
        gridSize: workspace.floorPlan.gridSize,
        snapToGrid: workspace.floorPlan.snapToGrid,
        showGrid: true,
        backgroundImageUrl: workspace.floorPlan.backgroundImageUrl,
        backgroundOpacity: workspace.floorPlan.backgroundOpacity,
        publishedAt: workspace.floorPlan.publishedAt,
        latestVersionNumber: workspace.latestVersionNumber,
      },
      objects: cloneObjects(workspace.objects),
      shifts: workspace.shifts,
      seatStatuses: workspace.seatStatuses,
      unplacedSeats: workspace.unplacedSeats ?? [],
      selectedIds: [],
      past: [],
      future: [],
      isDirty: false,
    }),

  setObjectsWithHistory: (updater) =>
    set((state) => {
      const next = updater(cloneObjects(state.objects));
      return {
        past: [...state.past.slice(-49), cloneObjects(state.objects)],
        future: [],
        objects: next,
        isDirty: true,
      };
    }),

  addObject: (obj) =>
    set((state) => ({
      past: [...state.past.slice(-49), cloneObjects(state.objects)],
      future: [],
      objects: [...state.objects, obj],
      selectedIds: [obj.id],
      isDirty: true,
    })),

  updateObject: (id, patch, recordHistory = true) =>
    set((state) => {
      const next = state.objects.map((o) => (o.id === id ? { ...o, ...patch } : o));
      return {
        ...(recordHistory
          ? {
              past: [...state.past.slice(-49), cloneObjects(state.objects)],
              future: [],
            }
          : {}),
        objects: next,
        isDirty: true,
      };
    }),

  replaceObject: (id, nextObj) =>
    set((state) => ({
      past: [...state.past.slice(-49), cloneObjects(state.objects)],
      future: [],
      objects: state.objects.map((o) => (o.id === id ? nextObj : o)),
      isDirty: true,
    })),

  selectOnly: (id) =>
    set((state) => {
      const target = state.objects.find((o) => o.id === id);
      if (target?.groupId) {
        const groupIds = state.objects
          .filter((o) => o.groupId === target.groupId)
          .map((o) => o.id);
        return { selectedIds: groupIds };
      }
      return { selectedIds: [id] };
    }),

  toggleSelection: (id) =>
    set((state) => {
      const exists = state.selectedIds.includes(id);
      return {
        selectedIds: exists
          ? state.selectedIds.filter((item) => item !== id)
          : [...state.selectedIds, id],
      };
    }),

  selectMany: (ids) => set({ selectedIds: [...new Set(ids)] }),

  clearSelection: () => set({ selectedIds: [] }),

  deleteSelected: () => {
    const state = get();
    if (state.selectedIds.length === 0) return;
    const selectedSet = new Set(state.selectedIds);
    const nextObjects = state.objects.filter(
      (o) => !selectedSet.has(o.id) || o.isLocked,
    );
    const remainingSelected = nextObjects
      .filter((o) => selectedSet.has(o.id))
      .map((o) => o.id);

    set({
      past: [...state.past.slice(-49), cloneObjects(state.objects)],
      future: [],
      objects: nextObjects,
      selectedIds: remainingSelected,
      isDirty: true,
    });
  },

  copySelected: () => {
    const state = get();
    if (state.selectedIds.length === 0) return;
    const selectedSet = new Set(state.selectedIds);
    // Do not copy seatId so pasted items don't conflict with existing seats
    const copied = state.objects
      .filter((o) => selectedSet.has(o.id))
      .map((o) => ({
        ...o,
        seatId: null,
        metadata: { ...o.metadata },
      }));
    set({ clipboard: copied });
  },

  pasteClipboard: () => {
    const state = get();
    if (state.clipboard.length === 0) return;
    const maxLayer = state.objects.reduce((m, o) => Math.max(m, o.layerIndex), 0);
    const pasted = state.clipboard.map((item, idx) => ({
      ...item,
      id: newId(),
      seatId: null,
      groupId: null,
      x: item.x + 24,
      y: item.y + 24,
      layerIndex: maxLayer + idx + 1,
      metadata: { ...item.metadata },
    }));
    set({
      past: [...state.past.slice(-49), cloneObjects(state.objects)],
      future: [],
      objects: [...state.objects, ...pasted],
      selectedIds: pasted.map((p) => p.id),
      isDirty: true,
    });
  },

  duplicateSelected: () => {
    get().copySelected();
    get().pasteClipboard();
  },

  groupSelected: () => {
    const state = get();
    if (state.selectedIds.length < 2) return;
    const groupId = newId();
    const selectedSet = new Set(state.selectedIds);
    state.setObjectsWithHistory((prev) =>
      prev.map((o) => (selectedSet.has(o.id) ? { ...o, groupId } : o)),
    );
  },

  ungroupSelected: () => {
    const state = get();
    if (state.selectedIds.length === 0) return;
    const selectedSet = new Set(state.selectedIds);
    state.setObjectsWithHistory((prev) =>
      prev.map((o) => (selectedSet.has(o.id) ? { ...o, groupId: null } : o)),
    );
  },

  toggleLockSelected: () => {
    const state = get();
    if (state.selectedIds.length === 0) return;
    const selectedSet = new Set(state.selectedIds);
    const allLocked = state.objects
      .filter((o) => selectedSet.has(o.id))
      .every((o) => o.isLocked);
    state.setObjectsWithHistory((prev) =>
      prev.map((o) => (selectedSet.has(o.id) ? { ...o, isLocked: !allLocked } : o)),
    );
  },

  changeLayer: (direction) => {
    const state = get();
    if (state.selectedIds.length === 0) return;
    const selectedSet = new Set(state.selectedIds);
    const maxLayer = state.objects.reduce((m, o) => Math.max(m, o.layerIndex), 0);
    const minLayer = state.objects.reduce((m, o) => Math.min(m, o.layerIndex), 0);

    state.setObjectsWithHistory((prev) =>
      prev.map((o) => {
        if (!selectedSet.has(o.id)) return o;
        if (direction === 'forward') return { ...o, layerIndex: o.layerIndex + 1 };
        if (direction === 'backward') return { ...o, layerIndex: Math.max(0, o.layerIndex - 1) };
        if (direction === 'front') return { ...o, layerIndex: maxLayer + 1 };
        return { ...o, layerIndex: Math.max(0, minLayer - 1) };
      }),
    );
  },

  alignSelected: (direction) => {
    const state = get();
    if (state.selectedIds.length < 2) return;
    const selectedSet = new Set(state.selectedIds);
    const selected = state.objects.filter((o) => selectedSet.has(o.id) && !o.isLocked);
    if (selected.length < 2) return;

    const minX = Math.min(...selected.map((o) => o.x));
    const maxX = Math.max(...selected.map((o) => o.x + o.width));
    const midX = (minX + maxX) / 2;
    const minY = Math.min(...selected.map((o) => o.y));
    const maxY = Math.max(...selected.map((o) => o.y + o.height));
    const midY = (minY + maxY) / 2;

    state.setObjectsWithHistory((prev) =>
      prev.map((o) => {
        if (!selectedSet.has(o.id) || o.isLocked) return o;
        switch (direction) {
          case 'left':
            return { ...o, x: minX };
          case 'centerH':
            return { ...o, x: midX - o.width / 2 };
          case 'right':
            return { ...o, x: maxX - o.width };
          case 'top':
            return { ...o, y: minY };
          case 'centerV':
            return { ...o, y: midY - o.height / 2 };
          case 'bottom':
            return { ...o, y: maxY - o.height };
        }
      }),
    );
  },

  undo: () =>
    set((state) => {
      if (state.past.length === 0) return state;
      const previous = state.past[state.past.length - 1]!;
      return {
        past: state.past.slice(0, -1),
        future: [cloneObjects(state.objects), ...state.future],
        objects: cloneObjects(previous),
        selectedIds: [],
        isDirty: true,
      };
    }),

  redo: () =>
    set((state) => {
      if (state.future.length === 0) return state;
      const next = state.future[0]!;
      return {
        past: [...state.past, cloneObjects(state.objects)],
        future: state.future.slice(1),
        objects: cloneObjects(next),
        selectedIds: [],
        isDirty: true,
      };
    }),

  setZoom: (zoom) => set({ zoom: Math.min(3, Math.max(0.25, zoom)) }),
  setPan: (pan) => set({ pan }),
  setToolMode: (toolMode) => set({ toolMode }),
  setPreview: (isPreview) => set({ isPreview, selectedIds: [] }),
  updateMeta: (patch) =>
    set((state) => ({
      meta: state.meta ? { ...state.meta, ...patch } : null,
      isDirty: true,
    })),
  markClean: (objects) =>
    set((state) => ({
      ...(objects ? { objects: cloneObjects(objects) } : {}),
      isDirty: false,
    })),
  setShifts: (shifts) => set({ shifts }),
  removeUnplacedSeat: (seatId) =>
    set((state) => ({
      unplacedSeats: state.unplacedSeats.filter((s) => s.id !== seatId),
    })),
  removeObjectById: (objectId) =>
    set((state) => ({
      objects: state.objects.filter((o) => o.id !== objectId),
      selectedIds: state.selectedIds.filter((id) => id !== objectId),
    })),
}));
