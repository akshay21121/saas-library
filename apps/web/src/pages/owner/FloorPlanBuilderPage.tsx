import { SEAT_SHIFT_STATUS_COLORS, type FloorPlanObjectType } from '@librarypilot/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Grid,
  Hand,
  Image as ImageIcon,
  Layers,
  List,
  Loader2,
  Maximize2,
  MousePointer,
  Plus,
  Redo2,
  RotateCcw,
  Rocket,
  Save,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApiClientError } from '@/lib/api';
import {
  convertChairToSeatApi,
  createBookableSeatApi,
  fetchFloorPlanWorkspaceApi,
  fetchFloorsApi,
  initDefaultShiftsApi,
  publishFloorPlanApi,
  removeSeatFromFloorPlanApi,
  restoreMissingSeatsApi,
  restoreSeatToFloorPlanApi,
  saveFloorPlanApi,
  uploadFloorBackgroundApi,
  uploadFloorCustomImageApi,
} from '@/lib/floorPlanApi';
import {
  deleteSeatApi,
  fetchSeatDependenciesApi,
  vacateBookingApi,
  type SeatDependenciesDto,
} from '@/lib/seatBookingApi';
import { useAuthStore } from '@/store/authStore';
import { useFloorPlanStore } from '@/store/floorPlanStore';
import { FloorManagerModal } from './floor-plan/FloorManagerModal';
import { FloorPlanCanvas } from './floor-plan/FloorPlanCanvas';
import { ObjectPropertiesPanel } from './floor-plan/ObjectPropertiesPanel';
import { ELEMENT_CATALOG, ELEMENT_CATEGORIES } from './floor-plan/elementCatalog';

function genId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function FloorPlanBuilderPage() {
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const isReadOnly = user?.inspection?.readOnly === true;

  const [activeFloorId, setActiveFloorId] = useState<string>('');
  const [showFloorModal, setShowFloorModal] = useState(false);
  const [showGridMenu, setShowGridMenu] = useState(false);
  const [showRestoreModal, setShowRestoreModal] = useState(false);
  const [permDeleteTarget, setPermDeleteTarget] = useState<{
    seatId: string;
    seatNumber: number;
  } | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const bgFileInputRef = useRef<HTMLInputElement | null>(null);
  const customImgInputRef = useRef<HTMLInputElement | null>(null);

  const store = useFloorPlanStore();

  const floorsQuery = useQuery({
    queryKey: ['owner-floors'],
    queryFn: fetchFloorsApi,
  });

  useEffect(() => {
    const first = floorsQuery.data?.[0];
    if (!activeFloorId && first) {
      setActiveFloorId(first.id);
    } else if (
      activeFloorId &&
      floorsQuery.data &&
      !floorsQuery.data.some((f) => f.id === activeFloorId) &&
      first
    ) {
      setActiveFloorId(first.id);
    }
  }, [floorsQuery.data, activeFloorId]);

  const workspaceQuery = useQuery({
    queryKey: ['floor-plan-workspace', activeFloorId],
    queryFn: () => fetchFloorPlanWorkspaceApi(activeFloorId),
    enabled: Boolean(activeFloorId),
  });

  useEffect(() => {
    if (workspaceQuery.data) {
      store.hydrateWorkspace(workspaceQuery.data);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceQuery.data]);

  const invalidateFloorAndSeats = () => {
    void queryClient.invalidateQueries({ queryKey: ['floor-plan-workspace', activeFloorId] });
    void queryClient.invalidateQueries({ queryKey: ['owner-seats'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-floors'] });
    void queryClient.invalidateQueries({ queryKey: ['owner-overview'] });
  };

  const flushDirtyLayoutIfNeeded = async () => {
    const current = useFloorPlanStore.getState();
    if (!current.isDirty || !current.meta || !activeFloorId) return;
    const saved = await saveFloorPlanApi(activeFloorId, {
      canvasWidth: current.meta.canvasWidth,
      canvasHeight: current.meta.canvasHeight,
      gridSize: current.meta.gridSize,
      snapToGrid: current.meta.snapToGrid,
      backgroundOpacity: current.meta.backgroundOpacity,
      backgroundImageUrl: current.meta.backgroundImageUrl,
      objects: current.objects,
    });
    store.markClean(saved.objects);
  };

  const permDeleteDepsQuery = useQuery<SeatDependenciesDto>({
    queryKey: ['seat-dependencies', permDeleteTarget?.seatId],
    queryFn: () => fetchSeatDependenciesApi(permDeleteTarget!.seatId),
    enabled: Boolean(permDeleteTarget?.seatId),
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!store.meta) throw new Error('No floor plan loaded');
      return saveFloorPlanApi(activeFloorId, {
        canvasWidth: store.meta.canvasWidth,
        canvasHeight: store.meta.canvasHeight,
        gridSize: store.meta.gridSize,
        snapToGrid: store.meta.snapToGrid,
        backgroundOpacity: store.meta.backgroundOpacity,
        backgroundImageUrl: store.meta.backgroundImageUrl,
        objects: store.objects,
      });
    },
    onSuccess: (res) => {
      store.markClean(res.objects);
      setBanner({ type: 'success', text: 'Floor plan layout saved and synced with Seat Management.' });
      invalidateFloorAndSeats();
    },
    onError: (err) => {
      setBanner({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Unable to save layout.',
      });
    },
  });

  const publishMutation = useMutation({
    mutationFn: async () => {
      if (store.isDirty) {
        await saveMutation.mutateAsync();
      }
      return publishFloorPlanApi(activeFloorId);
    },
    onSuccess: (res) => {
      setBanner({
        type: 'success',
        text: `Published layout version v${res.version.versionNumber}.`,
      });
      invalidateFloorAndSeats();
    },
    onError: (err) => {
      setBanner({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Unable to publish layout.',
      });
    },
  });

  const createSeatMutation = useMutation({
    mutationFn: async (coords: { x: number; y: number; width: number; height: number }) => {
      await flushDirtyLayoutIfNeeded();
      return createBookableSeatApi(activeFloorId, {
        x: coords.x,
        y: coords.y,
        width: coords.width,
        height: coords.height,
        rotation: 0,
        layerIndex: useFloorPlanStore.getState().objects.length + 1,
      });
    },
    onSuccess: (res) => {
      store.addObject(res.object);
      store.markClean();
      invalidateFloorAndSeats();
      setBanner({
        type: 'success',
        text: `Seat #${res.seat.seatNumber} created and synced with Seat Management.`,
      });
    },
    onError: (err) => {
      setBanner({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Unable to create bookable seat.',
      });
    },
  });

  const restoreSeatMutation = useMutation({
    mutationFn: async (input: { seatId: string; x?: number; y?: number }) => {
      await flushDirtyLayoutIfNeeded();
      return restoreSeatToFloorPlanApi(activeFloorId, input);
    },
    onSuccess: (res) => {
      store.addObject(res.object);
      store.removeUnplacedSeat(res.seat.id);
      store.markClean();
      invalidateFloorAndSeats();
      setBanner({
        type: 'success',
        text: `Restored Seat #${res.seat.seatNumber} onto the Floor Plan with all bookings preserved.`,
      });
    },
    onError: (err) => {
      setBanner({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Unable to restore seat.',
      });
    },
  });

  const restoreAllMutation = useMutation({
    mutationFn: async (seatIds?: string[]) => {
      await flushDirtyLayoutIfNeeded();
      return restoreMissingSeatsApi(activeFloorId, seatIds);
    },
    onSuccess: (res) => {
      setShowRestoreModal(false);
      invalidateFloorAndSeats();
      setBanner({
        type: 'success',
        text:
          res.restoredCount > 0
            ? `Restored ${res.restoredCount} missing seat(s) to Floor Plan without duplicates.`
            : 'No missing seats needed restoration.',
      });
    },
    onError: (err) => {
      setBanner({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Unable to restore missing seats.',
      });
    },
  });

  const removeFromFloorMutation = useMutation({
    mutationFn: async ({ seatId, objectId }: { seatId: string; objectId: string }) => {
      await flushDirtyLayoutIfNeeded();
      const res = await removeSeatFromFloorPlanApi(activeFloorId, seatId);
      return { ...res, objectId };
    },
    onSuccess: (res) => {
      store.removeObjectById(res.objectId);
      store.markClean();
      invalidateFloorAndSeats();
      setBanner({
        type: 'success',
        text: 'Seat removed from Floor Plan only. Its database record, student assignment, and bookings remain intact — use "Restore Missing Seats" to place it back anytime.',
      });
    },
    onError: (err) => {
      setBanner({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Unable to remove seat from floor plan.',
      });
    },
  });

  const permanentDeleteMutation = useMutation({
    mutationFn: async (seatId: string) => {
      await flushDirtyLayoutIfNeeded();
      return deleteSeatApi(seatId);
    },
    onSuccess: () => {
      setPermDeleteTarget(null);
      invalidateFloorAndSeats();
      setBanner({ type: 'success', text: 'Seat permanently deleted.' });
    },
    onError: (err) => {
      setBanner({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Unable to permanently delete seat.',
      });
    },
  });

  const convertChairMutation = useMutation({
    mutationFn: async (objectId: string) => {
      await flushDirtyLayoutIfNeeded();
      return convertChairToSeatApi(activeFloorId, { objectId });
    },
    onSuccess: (res, objectId) => {
      store.replaceObject(objectId, res.object);
      store.markClean();
      setBanner({
        type: 'success',
        text: `Converted chair to Bookable Seat #${res.seat.seatNumber}.`,
      });
      invalidateFloorAndSeats();
    },
    onError: (err) => {
      setBanner({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Unable to convert chair.',
      });
    },
  });

  const initShiftsMutation = useMutation({
    mutationFn: initDefaultShiftsApi,
    onSuccess: (res) => {
      store.setShifts(res.shifts);
      void queryClient.invalidateQueries({ queryKey: ['floor-plan-workspace', activeFloorId] });
      setBanner({ type: 'success', text: 'Default M / A / E shifts initialized.' });
    },
  });

  const vacateMutation = useMutation({
    mutationFn: (bookingId: string) => vacateBookingApi(bookingId, { status: 'COMPLETED' }),
    onSuccess: () => {
      invalidateFloorAndSeats();
      setBanner({ type: 'success', text: 'Seat vacated and synced with Seat Management.' });
    },
    onError: (err) => {
      setBanner({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Unable to vacate seat.',
      });
    },
  });

  const handlePlaceElement = (type: FloorPlanObjectType, x: number, y: number) => {
    if (isReadOnly || store.isPreview || !activeFloorId) return;
    const item = ELEMENT_CATALOG.find((c) => c.type === type);
    if (!item) return;

    if (type === 'BOOKABLE_SEAT') {
      createSeatMutation.mutate({
        x,
        y,
        width: item.defaultWidth,
        height: item.defaultHeight,
      });
      return;
    }

    const maxLayer = store.objects.reduce((m, o) => Math.max(m, o.layerIndex), 0);
    store.addObject({
      id: genId(),
      seatId: null,
      type,
      name: item.label,
      x,
      y,
      width: item.defaultWidth,
      height: item.defaultHeight,
      rotation: 0,
      color: item.defaultColor,
      borderColor: item.defaultBorder,
      layerIndex: maxLayer + 1,
      isLocked: false,
      groupId: null,
      metadata: type === 'TEXT_LABEL' ? { text: 'Reading Zone', fontSize: 16 } : {},
    });
  };

  const handleUploadBackground = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeFloorId) return;
    try {
      const res = await uploadFloorBackgroundApi(activeFloorId, file);
      store.updateMeta({ backgroundImageUrl: res.asset.publicUrl });
      setBanner({ type: 'success', text: 'Floor plan background image uploaded.' });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Background upload failed.',
      });
    }
  };

  const handleUploadCustomImage = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const res = await uploadFloorCustomImageApi(file);
      const maxLayer = store.objects.reduce((m, o) => Math.max(m, o.layerIndex), 0);
      store.addObject({
        id: genId(),
        seatId: null,
        type: 'CUSTOM_IMAGE',
        name: file.name.slice(0, 40),
        x: 160,
        y: 160,
        width: 160,
        height: 120,
        rotation: 0,
        color: '#f8fafc',
        borderColor: '#94a3b8',
        layerIndex: maxLayer + 1,
        isLocked: false,
        groupId: null,
        metadata: { imageUrl: res.asset.publicUrl },
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof ApiClientError ? err.message : 'Image upload failed.',
      });
    }
  };

  const handleFitToScreen = () => {
    if (!stageContainerRef.current || !store.meta) return;
    const rect = stageContainerRef.current.getBoundingClientRect();
    const scaleX = (rect.width - 40) / store.meta.canvasWidth;
    const scaleY = (rect.height - 40) / store.meta.canvasHeight;
    const nextZoom = Math.max(0.25, Math.min(1.5, Number(Math.min(scaleX, scaleY).toFixed(2))));
    store.setZoom(nextZoom);
    store.setPan({ x: 20, y: 20 });
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (isReadOnly || store.isPreview) return;

      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        store.undo();
      } else if ((mod && e.key.toLowerCase() === 'y') || (mod && e.shiftKey && e.key.toLowerCase() === 'z')) {
        e.preventDefault();
        store.redo();
      } else if (mod && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        store.copySelected();
      } else if (mod && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        store.pasteClipboard();
      } else if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        store.duplicateSelected();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        store.deleteSelected();
      } else if (e.key === 'Escape') {
        store.clearSelection();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isReadOnly, store]);

  const floors = floorsQuery.data ?? [];
  const bookableSeatCount = store.objects.filter((o) => o.type === 'BOOKABLE_SEAT').length;

  return (
    <div className="flex h-[calc(100vh-120px)] min-h-[640px] flex-col overflow-hidden rounded-xl border bg-white shadow-sm">
      {/* TOP TOOLBAR */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-slate-50 px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <select
            aria-label="Select floor"
            className="h-8 rounded-md border border-input bg-white px-2 text-xs font-medium"
            value={activeFloorId}
            onChange={(e) => setActiveFloorId(e.target.value)}
          >
            {floors.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>

          <Button size="sm" variant="outline" className="h-8 px-2 text-xs" onClick={() => setShowFloorModal(true)}>
            <Layers className="mr-1 h-3.5 w-3.5" />
            Floors
          </Button>

          <Link to="/owner/seats?view=finder">
            <Button size="sm" variant="outline" className="h-8 px-2 text-xs">
              Find Seat
            </Button>
          </Link>

          <div className="mx-1 h-5 w-px bg-slate-300" />

          <Button
            size="sm"
            variant={store.toolMode === 'select' ? 'default' : 'outline'}
            className="h-8 px-2 text-xs"
            onClick={() => store.setToolMode('select')}
            title="Select / Lasso"
          >
            <MousePointer className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="sm"
            variant={store.toolMode === 'pan' ? 'default' : 'outline'}
            className="h-8 px-2 text-xs"
            onClick={() => store.setToolMode('pan')}
            title="Pan Canvas"
          >
            <Hand className="h-3.5 w-3.5" />
          </Button>

          <Button
            size="sm"
            variant="outline"
            className="h-8 px-2"
            disabled={isReadOnly || store.past.length === 0}
            onClick={store.undo}
            title="Undo"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-8 px-2"
            disabled={isReadOnly || store.future.length === 0}
            onClick={store.redo}
            title="Redo"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </Button>

          <div className="mx-1 h-5 w-px bg-slate-300" />

          <Button size="sm" variant="outline" className="h-8 px-2" onClick={() => store.setZoom(store.zoom - 0.1)} title="Zoom Out">
            <ZoomOut className="h-3.5 w-3.5" />
          </Button>
          <span className="min-w-[42px] text-center text-xs font-medium">
            {Math.round(store.zoom * 100)}%
          </span>
          <Button size="sm" variant="outline" className="h-8 px-2" onClick={() => store.setZoom(store.zoom + 0.1)} title="Zoom In">
            <ZoomIn className="h-3.5 w-3.5" />
          </Button>
          <Button size="sm" variant="outline" className="h-8 px-2 text-xs" onClick={handleFitToScreen} title="Fit to Screen">
            <Maximize2 className="mr-1 h-3.5 w-3.5" />
            Fit
          </Button>

          <div className="relative">
            <Button
              size="sm"
              variant="outline"
              className="h-8 px-2 text-xs"
              onClick={() => setShowGridMenu((v) => !v)}
            >
              <Grid className="mr-1 h-3.5 w-3.5" />
              Grid
            </Button>
            {showGridMenu && store.meta && (
              <div className="absolute left-0 top-9 z-30 w-56 space-y-2 rounded-lg border bg-white p-3 text-xs shadow-lg">
                <label className="flex items-center justify-between">
                  <span>Show Grid</span>
                  <input
                    type="checkbox"
                    checked={store.meta.showGrid}
                    onChange={(e) => store.updateMeta({ showGrid: e.target.checked })}
                  />
                </label>
                <label className="flex items-center justify-between">
                  <span>Snap to Grid</span>
                  <input
                    type="checkbox"
                    checked={store.meta.snapToGrid}
                    onChange={(e) => store.updateMeta({ snapToGrid: e.target.checked })}
                  />
                </label>
                <div className="flex items-center justify-between gap-2">
                  <span>Grid Size</span>
                  <Input
                    type="number"
                    min={10}
                    max={100}
                    className="h-7 w-16 text-xs"
                    value={store.meta.gridSize}
                    onChange={(e) =>
                      store.updateMeta({ gridSize: Math.max(10, Number(e.target.value) || 20) })
                    }
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>BG Opacity</span>
                  <Input
                    type="number"
                    min={0}
                    max={1}
                    step={0.1}
                    className="h-7 w-16 text-xs"
                    value={store.meta.backgroundOpacity}
                    onChange={(e) =>
                      store.updateMeta({
                        backgroundOpacity: Math.min(1, Math.max(0, Number(e.target.value) || 0)),
                      })
                    }
                  />
                </div>
              </div>
            )}
          </div>

          <input
            ref={bgFileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => void handleUploadBackground(e)}
          />
          <Button
            size="sm"
            variant="outline"
            className="h-8 px-2 text-xs"
            disabled={isReadOnly}
            onClick={() => bgFileInputRef.current?.click()}
          >
            <ImageIcon className="mr-1 h-3.5 w-3.5" />
            BG Image
          </Button>

          <Link to="/owner/seats">
            <Button size="sm" variant="outline" className="h-8 px-2 text-xs">
              <List className="mr-1 h-3.5 w-3.5" />
              Seat List
            </Button>
          </Link>

          {store.unplacedSeats.length > 0 && (
            <Button
              size="sm"
              variant="outline"
              className="h-8 border-amber-300 bg-amber-50 px-2 text-xs text-amber-900 hover:bg-amber-100"
              disabled={isReadOnly}
              onClick={() => setShowRestoreModal(true)}
            >
              <RotateCcw className="mr-1 h-3.5 w-3.5" />
              Restore Missing Seats ({store.unplacedSeats.length})
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {store.selectedIds.length > 0 && (
            <>
              <Button size="sm" variant="outline" className="h-8 px-2 text-xs" onClick={store.clearSelection}>
                Clear ({store.selectedIds.length})
              </Button>
              <Button
                size="sm"
                variant="destructive"
                className="h-8 px-2 text-xs"
                disabled={isReadOnly}
                onClick={store.deleteSelected}
              >
                <Trash2 className="mr-1 h-3.5 w-3.5" />
                Bulk Delete
              </Button>
            </>
          )}

          <Button
            size="sm"
            variant={store.isPreview ? 'default' : 'outline'}
            className="h-8 px-2 text-xs"
            onClick={() => store.setPreview(!store.isPreview)}
          >
            {store.isPreview ? <EyeOff className="mr-1 h-3.5 w-3.5" /> : <Eye className="mr-1 h-3.5 w-3.5" />}
            {store.isPreview ? 'Exit Preview' : 'Preview'}
          </Button>

          <Button
            size="sm"
            variant="outline"
            className="h-8 px-2.5 text-xs"
            disabled={isReadOnly || saveMutation.isPending}
            onClick={() => saveMutation.mutate()}
          >
            {saveMutation.isPending ? (
              <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="mr-1 h-3.5 w-3.5" />
            )}
            Save Layout
          </Button>

          <Button
            size="sm"
            className="h-8 px-2.5 text-xs"
            disabled={isReadOnly || publishMutation.isPending}
            onClick={() => publishMutation.mutate()}
          >
            {publishMutation.isPending ? (
              <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Rocket className="mr-1 h-3.5 w-3.5" />
            )}
            Publish
          </Button>
        </div>
      </div>

      {banner && (
        <div
          className={`flex items-center justify-between border-b px-4 py-1.5 text-xs ${
            banner.type === 'success'
              ? 'bg-emerald-50 text-emerald-900'
              : 'bg-red-50 text-red-700'
          }`}
        >
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5" />
            {banner.text}
          </span>
          <button type="button" className="underline" onClick={() => setBanner(null)}>
            Dismiss
          </button>
        </div>
      )}

      {store.shifts.length === 0 && !workspaceQuery.isLoading && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-amber-50 px-4 py-2 text-xs text-amber-900">
          <span>
            No active shifts configured yet. Initialize standard shifts (Morning M, Afternoon A,
            Evening E) or configure custom shifts to see shift-wise seat sections.
          </span>
          {!isReadOnly && (
            <Button
              size="sm"
              variant="outline"
              className="h-7 bg-white text-xs"
              onClick={() => initShiftsMutation.mutate()}
              disabled={initShiftsMutation.isPending}
            >
              <Plus className="mr-1 h-3 w-3" />
              Initialize 3 Shifts (M / A / E)
            </Button>
          )}
        </div>
      )}

      {/* MAIN STUDIO WORKSPACE */}
      <div className="grid flex-1 grid-cols-1 overflow-hidden lg:grid-cols-[220px_minmax(0,1fr)_260px]">
        {/* LEFT ELEMENT TOOLBAR */}
        <aside className="overflow-y-auto border-r bg-slate-50/60 p-3">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Elements
            </p>
            <input
              ref={customImgInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => void handleUploadCustomImage(e)}
            />
          </div>
          <div className="space-y-4">
            {store.unplacedSeats.length > 0 && (
              <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/70 p-2">
                <div className="flex items-center justify-between gap-1">
                  <p className="text-[11px] font-semibold text-amber-900">
                    Missing Seats ({store.unplacedSeats.length})
                  </p>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-6 bg-white px-1.5 text-[10px]"
                    disabled={isReadOnly || restoreAllMutation.isPending}
                    onClick={() => restoreAllMutation.mutate(undefined)}
                  >
                    Restore All
                  </Button>
                </div>
                <p className="text-[10px] leading-snug text-amber-800">
                  Drag onto canvas or click Restore to reuse existing seat records without duplicates.
                </p>
                <div className="space-y-1.5">
                  {store.unplacedSeats.map((us) => (
                    <div
                      key={us.id}
                      draggable={!isReadOnly && !store.isPreview}
                      onDragStart={(e) => {
                        e.dataTransfer.setData('application/librarypilot-restore-seat', us.id);
                      }}
                      className="flex items-center justify-between gap-1.5 rounded border bg-white px-2 py-1.5 text-[11px] shadow-sm"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-800">Seat #{us.seatNumber}</p>
                        {us.activeBookingsCount > 0 && (
                          <p className="truncate text-[10px] text-emerald-700">
                            {us.activeBookingsCount} active booking(s)
                          </p>
                        )}
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-6 shrink-0 px-1.5 text-[10px]"
                        disabled={isReadOnly || restoreSeatMutation.isPending}
                        onClick={() => restoreSeatMutation.mutate({ seatId: us.id })}
                      >
                        Restore
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {ELEMENT_CATEGORIES.map((category) => (
              <div key={category} className="space-y-1.5">
                <p className="text-[11px] font-semibold text-slate-600">{category}</p>
                <div className="grid grid-cols-2 gap-1.5">
                  {ELEMENT_CATALOG.filter((e) => e.category === category).map((item) => (
                    <button
                      key={item.type}
                      type="button"
                      draggable={!isReadOnly && !store.isPreview}
                      onDragStart={(e) => {
                        e.dataTransfer.setData('application/librarypilot-element', item.type);
                      }}
                      onClick={() => {
                        if (item.type === 'CUSTOM_IMAGE') {
                          customImgInputRef.current?.click();
                        } else {
                          handlePlaceElement(item.type, 120, 120);
                        }
                      }}
                      disabled={isReadOnly || store.isPreview}
                      className="rounded-md border bg-white px-2 py-1.5 text-left text-[11px] font-medium text-slate-700 shadow-sm transition hover:border-primary hover:text-primary disabled:opacity-50"
                      title={`Drag onto canvas or click to add ${item.label}`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </aside>

        {/* CENTER KONVA CANVAS */}
        <div className="relative flex-1 overflow-hidden">
          {workspaceQuery.isLoading ? (
            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
              Loading floor plan workspace...
            </div>
          ) : (
            <FloorPlanCanvas
              isReadOnly={isReadOnly}
              onDropNewElement={handlePlaceElement}
              onDropRestoreSeat={(seatId, x, y) => {
                if (isReadOnly || store.isPreview || !activeFloorId) return;
                restoreSeatMutation.mutate({ seatId, x, y });
              }}
              stageContainerRef={stageContainerRef}
            />
          )}
        </div>

        {/* RIGHT OBJECT PROPERTIES */}
        <aside className="overflow-y-auto border-l bg-white">
          <ObjectPropertiesPanel
            isReadOnly={isReadOnly}
            onConvertChairToSeat={(objectId) => convertChairMutation.mutate(objectId)}
            convertingChair={convertChairMutation.isPending}
            onVacateBooking={(bookingId) => vacateMutation.mutate(bookingId)}
            onRemoveSeatFromFloorPlan={(seatId, objectId) =>
              removeFromFloorMutation.mutate({ seatId, objectId })
            }
            removingFromFloor={removeFromFloorMutation.isPending}
            onDeleteSeatPermanently={(seatId, seatNumber) =>
              setPermDeleteTarget({ seatId, seatNumber })
            }
          />
        </aside>
      </div>

      {/* BOTTOM STATUS & SHIFT LEGEND */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-slate-50 px-4 py-1.5 text-[11px] text-muted-foreground">
        <div className="flex items-center gap-3">
          <span>Floor: {store.meta?.floorName ?? '—'}</span>
          <span>Objects: {store.objects.length}</span>
          <span>Bookable Seats: {bookableSeatCount}</span>
          {store.isDirty && <Badge variant="warning">Unsaved changes</Badge>}
          {store.meta?.latestVersionNumber ? (
            <span>Published v{store.meta.latestVersionNumber}</span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: SEAT_SHIFT_STATUS_COLORS.AVAILABLE }} />
            Available
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: SEAT_SHIFT_STATUS_COLORS.BOOKED }} />
            Booked
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: SEAT_SHIFT_STATUS_COLORS.RESERVED }} />
            Reserved
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: SEAT_SHIFT_STATUS_COLORS.INACTIVE }} />
            Inactive
          </span>
        </div>
      </div>

      {showFloorModal && (
        <FloorManagerModal
          floors={floors}
          isReadOnly={isReadOnly}
          onSelectFloor={(id) => setActiveFloorId(id)}
          onClose={() => setShowFloorModal(false)}
        />
      )}

      {showRestoreModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-xl border bg-white p-5 shadow-xl">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h3 className="font-semibold">Restore Missing Seats</h3>
                <p className="text-xs text-muted-foreground">
                  These seats exist in Seat Management with their bookings intact, but have no placement on the visual layout.
                </p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setShowRestoreModal(false)}>
                Close
              </Button>
            </div>

            {store.unplacedSeats.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                All seats for this floor are already placed on the Floor Plan.
              </p>
            ) : (
              <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                {store.unplacedSeats.map((us) => (
                  <div
                    key={us.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-xs"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900">Seat #{us.seatNumber}</span>
                        <Badge variant="outline">{us.status}</Badge>
                        {us.isUnassignedFloor && <Badge variant="secondary">Unassigned Floor</Badge>}
                      </div>
                      {us.lastPlacement && (
                        <p className="text-[11px] text-muted-foreground">
                          Saved position: ({Math.round(us.lastPlacement.x)}, {Math.round(us.lastPlacement.y)})
                        </p>
                      )}
                      {us.bookedShifts.length > 0 && (
                        <p className="text-[11px] text-emerald-700">
                          Active bookings:{' '}
                          {us.bookedShifts
                            .map((b) => `${b.shiftName}${b.studentName ? ` (${b.studentName})` : ''}`)
                            .join(', ')}
                        </p>
                      )}
                    </div>
                    <Button
                      size="sm"
                      disabled={isReadOnly || restoreSeatMutation.isPending}
                      onClick={() => restoreSeatMutation.mutate({ seatId: us.id })}
                    >
                      Restore to Floor Plan
                    </Button>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-4 flex justify-end gap-2 border-t pt-3">
              <Button variant="outline" onClick={() => setShowRestoreModal(false)}>
                Cancel
              </Button>
              {store.unplacedSeats.length > 0 && (
                <Button
                  disabled={isReadOnly || restoreAllMutation.isPending}
                  onClick={() => restoreAllMutation.mutate(undefined)}
                >
                  Restore All Missing ({store.unplacedSeats.length})
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {permDeleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl border bg-white p-5 shadow-xl">
            <h3 className="text-base font-semibold text-red-700">
              Permanently Delete Seat #{permDeleteTarget.seatNumber}?
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Permanent deletion removes this seat record completely. To remove only its visual placement while keeping bookings and history, use &ldquo;Remove from Floor Plan&rdquo; instead.
            </p>

            {permDeleteDepsQuery.isLoading ? (
              <p className="py-4 text-xs text-muted-foreground">Checking seat dependencies...</p>
            ) : permDeleteDepsQuery.data ? (
              <div className="mt-3 space-y-1.5 rounded-lg border bg-slate-50 p-3 text-xs">
                <p>Active / Reserved Bookings: <strong>{permDeleteDepsQuery.data.activeBookings}</strong></p>
                <p>Historical Bookings: <strong>{permDeleteDepsQuery.data.historicalBookings}</strong></p>
                <p>Linked Fee Structures: <strong>{permDeleteDepsQuery.data.feeStructureCount}</strong></p>
                {!permDeleteDepsQuery.data.canDeletePermanently && (
                  <p className="pt-1 font-medium text-red-700">
                    Cannot permanently delete while active bookings, booking history, or fee links exist.
                  </p>
                )}
              </div>
            ) : null}

            <div className="mt-4 flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setPermDeleteTarget(null)}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                size="sm"
                disabled={
                  isReadOnly ||
                  permanentDeleteMutation.isPending ||
                  permDeleteDepsQuery.isLoading ||
                  !permDeleteDepsQuery.data?.canDeletePermanently
                }
                onClick={() => permanentDeleteMutation.mutate(permDeleteTarget.seatId)}
              >
                {permanentDeleteMutation.isPending ? 'Deleting...' : 'Confirm Permanent Delete'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
