import { SEAT_SHIFT_STATUS_COLORS } from '@librarypilot/shared';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  ArrowDown,
  ArrowUp,
  Armchair,
  Group,
  Lock,
  Trash2,
  Ungroup,
  Unlock,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useFloorPlanStore } from '@/store/floorPlanStore';

interface ObjectPropertiesPanelProps {
  isReadOnly: boolean;
  onConvertChairToSeat: (objectId: string) => void;
  convertingChair: boolean;
  onVacateBooking?: (bookingId: string) => void;
  onRemoveSeatFromFloorPlan?: (seatId: string, objectId: string) => void;
  removingFromFloor?: boolean;
  onDeleteSeatPermanently?: (seatId: string, seatNumber: number) => void;
}

export function ObjectPropertiesPanel({
  isReadOnly,
  onConvertChairToSeat,
  convertingChair,
  onVacateBooking,
  onRemoveSeatFromFloorPlan,
  removingFromFloor,
  onDeleteSeatPermanently,
}: ObjectPropertiesPanelProps) {
  const {
    objects,
    selectedIds,
    seatStatuses,
    updateObject,
    toggleLockSelected,
    deleteSelected,
    changeLayer,
    groupSelected,
    ungroupSelected,
    alignSelected,
  } = useFloorPlanStore();

  const selectedObjects = objects.filter((o) => selectedIds.includes(o.id));
  const single = selectedObjects.length === 1 ? selectedObjects[0]! : null;
  const seatStatus = single?.seatId ? seatStatuses[single.seatId] : undefined;

  if (selectedObjects.length === 0) {
    return (
      <div className="space-y-4 p-4 text-xs text-muted-foreground">
        <p className="text-sm font-semibold text-foreground">Properties</p>
        <p>Select an element on the canvas to inspect or edit its position, size, rotation, color, layer, or lock state.</p>
        <div className="space-y-1.5 rounded-lg border bg-slate-50 p-3">
          <p className="font-medium text-foreground">Shortcuts</p>
          <p>Ctrl+Z / Ctrl+Y — Undo / Redo</p>
          <p>Ctrl+C / Ctrl+V — Copy / Paste</p>
          <p>Ctrl+D — Duplicate</p>
          <p>Del — Delete selected</p>
          <p>Shift+Click / Drag — Multi-select / Lasso</p>
          <p>Mouse Wheel — Zoom</p>
        </div>
      </div>
    );
  }

  if (selectedObjects.length > 1) {
    const hasGroup = selectedObjects.some((o) => Boolean(o.groupId));
    return (
      <div className="space-y-4 p-4">
        <div className="flex items-center justify-between">
          <p className="text-sm font-semibold">{selectedObjects.length} Objects Selected</p>
          <Badge variant="secondary">Multi</Badge>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">Alignment</Label>
          <div className="grid grid-cols-3 gap-1.5">
            <Button size="sm" variant="outline" disabled={isReadOnly} onClick={() => alignSelected('left')} title="Align Left">
              <AlignStartHorizontal className="h-3.5 w-3.5" />
            </Button>
            <Button size="sm" variant="outline" disabled={isReadOnly} onClick={() => alignSelected('centerH')} title="Center Horizontal">
              <AlignCenterHorizontal className="h-3.5 w-3.5" />
            </Button>
            <Button size="sm" variant="outline" disabled={isReadOnly} onClick={() => alignSelected('right')} title="Align Right">
              <AlignEndHorizontal className="h-3.5 w-3.5" />
            </Button>
            <Button size="sm" variant="outline" disabled={isReadOnly} onClick={() => alignSelected('top')} title="Align Top">
              <AlignStartVertical className="h-3.5 w-3.5" />
            </Button>
            <Button size="sm" variant="outline" disabled={isReadOnly} onClick={() => alignSelected('centerV')} title="Center Vertical">
              <AlignCenterVertical className="h-3.5 w-3.5" />
            </Button>
            <Button size="sm" variant="outline" disabled={isReadOnly} onClick={() => alignSelected('bottom')} title="Align Bottom">
              <AlignEndVertical className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button size="sm" variant="outline" disabled={isReadOnly} onClick={groupSelected}>
            <Group className="mr-1.5 h-3.5 w-3.5" />
            Group
          </Button>
          {hasGroup && (
            <Button size="sm" variant="outline" disabled={isReadOnly} onClick={ungroupSelected}>
              <Ungroup className="mr-1.5 h-3.5 w-3.5" />
              Ungroup
            </Button>
          )}
          <Button size="sm" variant="outline" disabled={isReadOnly} onClick={toggleLockSelected}>
            <Lock className="mr-1.5 h-3.5 w-3.5" />
            Toggle Lock
          </Button>
          <Button size="sm" variant="destructive" disabled={isReadOnly} onClick={deleteSelected}>
            <Trash2 className="mr-1.5 h-3.5 w-3.5" />
            Delete
          </Button>
        </div>
      </div>
    );
  }

  const obj = single!;

  return (
    <div className="space-y-4 p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold">Object Properties</p>
        <Badge variant="outline" className="text-[10px]">
          {obj.type}
        </Badge>
      </div>

      {obj.type === 'NORMAL_CHAIR' && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 p-3">
          <p className="text-xs text-blue-900">
            Decorative chair (not bookable). Convert to link it to the Seat Database.
          </p>
          <Button
            size="sm"
            className="mt-2 w-full"
            disabled={isReadOnly || convertingChair}
            onClick={() => onConvertChairToSeat(obj.id)}
          >
            <Armchair className="mr-1.5 h-3.5 w-3.5" />
            {convertingChair ? 'Converting...' : 'Convert to Bookable Seat'}
          </Button>
        </div>
      )}

      {obj.type === 'BOOKABLE_SEAT' && (
        <div className="space-y-2 rounded-lg border bg-slate-50 p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium">Seat Number</span>
            <Badge variant="secondary">#{seatStatus?.seatNumber ?? obj.name}</Badge>
          </div>
          <Input
            type="number"
            min={1}
            disabled={isReadOnly || obj.isLocked}
            value={Number(obj.metadata?.seatNumber ?? obj.name) || 1}
            onChange={(e) => {
              const num = Math.max(1, Number(e.target.value) || 1);
              updateObject(obj.id, {
                name: String(num),
                metadata: { ...obj.metadata, seatNumber: num },
              });
            }}
          />
          <div className="space-y-1 pt-1">
            <p className="text-[11px] font-medium text-muted-foreground">Live Shift Availability</p>
            {seatStatus && seatStatus.shifts.length > 0 ? (
              seatStatus.shifts.map((s) => (
                <div
                  key={s.shiftId}
                  className="flex items-center justify-between gap-1 rounded border bg-white px-2 py-1 text-xs"
                >
                  <div>
                    <span className="font-medium">
                      {s.shiftName} ({s.shortLabel})
                    </span>
                    {s.studentName && (
                      <p className="text-[10px] text-muted-foreground">{s.studentName}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <span
                      className="rounded px-1.5 py-0.5 text-[10px] font-semibold text-white"
                      style={{ backgroundColor: SEAT_SHIFT_STATUS_COLORS[s.status] }}
                    >
                      {s.status}
                    </span>
                    {s.bookingId && onVacateBooking && !isReadOnly && (
                      <button
                        type="button"
                        className="rounded border px-1.5 py-0.5 text-[10px] text-red-700 hover:bg-red-50"
                        onClick={() => onVacateBooking(s.bookingId!)}
                      >
                        Vacate
                      </button>
                    )}
                  </div>
                </div>
              ))
            ) : (
              <p className="text-[11px] text-muted-foreground">
                No active shifts configured yet.
              </p>
            )}
            <Link to="/owner/seats" className="block pt-1">
              <Button size="sm" variant="outline" className="h-7 w-full text-xs">
                Assign / Manage in Seat List
              </Button>
            </Link>
            {obj.seatId && onRemoveSeatFromFloorPlan && !isReadOnly && (
              <div className="space-y-1.5 border-t pt-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 w-full text-xs text-amber-800 hover:bg-amber-50"
                  disabled={removingFromFloor}
                  onClick={() => onRemoveSeatFromFloorPlan(obj.seatId!, obj.id)}
                >
                  {removingFromFloor ? 'Removing...' : 'Remove from Floor Plan'}
                </Button>
                {onDeleteSeatPermanently && (
                  <Button
                    size="sm"
                    variant="destructive"
                    className="h-7 w-full text-xs"
                    onClick={() =>
                      onDeleteSeatPermanently(
                        obj.seatId!,
                        seatStatus?.seatNumber ?? (Number(obj.name) || 0),
                      )
                    }
                  >
                    <Trash2 className="mr-1 h-3 w-3" />
                    Delete Seat Permanently
                  </Button>
                )}
                <p className="text-[10px] leading-snug text-muted-foreground">
                  Removing from Floor Plan preserves this seat, shifts, and bookings so it can be restored anytime.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="space-y-3">
        <div className="space-y-1">
          <Label className="text-xs">Object Name</Label>
          <Input
            disabled={isReadOnly || obj.isLocked}
            value={obj.name}
            onChange={(e) => updateObject(obj.id, { name: e.target.value }, false)}
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label className="text-xs">X Position</Label>
            <Input
              type="number"
              disabled={isReadOnly || obj.isLocked}
              value={Math.round(obj.x)}
              onChange={(e) => updateObject(obj.id, { x: Number(e.target.value) || 0 }, false)}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Y Position</Label>
            <Input
              type="number"
              disabled={isReadOnly || obj.isLocked}
              value={Math.round(obj.y)}
              onChange={(e) => updateObject(obj.id, { y: Number(e.target.value) || 0 }, false)}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Width</Label>
            <Input
              type="number"
              min={8}
              disabled={isReadOnly || obj.isLocked}
              value={Math.round(obj.width)}
              onChange={(e) =>
                updateObject(obj.id, { width: Math.max(8, Number(e.target.value) || 8) }, false)
              }
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Height</Label>
            <Input
              type="number"
              min={8}
              disabled={isReadOnly || obj.isLocked}
              value={Math.round(obj.height)}
              onChange={(e) =>
                updateObject(obj.id, { height: Math.max(8, Number(e.target.value) || 8) }, false)
              }
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label className="text-xs">Rotation (°)</Label>
            <Input
              type="number"
              disabled={isReadOnly || obj.isLocked}
              value={Math.round(obj.rotation)}
              onChange={(e) =>
                updateObject(obj.id, { rotation: Number(e.target.value) || 0 }, false)
              }
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Layer</Label>
            <Input
              type="number"
              min={0}
              disabled={isReadOnly}
              value={obj.layerIndex}
              onChange={(e) =>
                updateObject(
                  obj.id,
                  { layerIndex: Math.max(0, Number(e.target.value) || 0) },
                  false,
                )
              }
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label className="text-xs">Fill Color</Label>
            <Input
              type="color"
              disabled={isReadOnly || obj.isLocked}
              value={obj.color?.startsWith('#') ? obj.color : '#f8fafc'}
              onChange={(e) => updateObject(obj.id, { color: e.target.value }, false)}
              className="h-8 p-1"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Border Color</Label>
            <Input
              type="color"
              disabled={isReadOnly || obj.isLocked}
              value={obj.borderColor?.startsWith('#') ? obj.borderColor : '#475569'}
              onChange={(e) => updateObject(obj.id, { borderColor: e.target.value }, false)}
              className="h-8 p-1"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={isReadOnly}
            onClick={() => changeLayer('forward')}
          >
            <ArrowUp className="mr-1 h-3.5 w-3.5" />
            Forward
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={isReadOnly}
            onClick={() => changeLayer('backward')}
          >
            <ArrowDown className="mr-1 h-3.5 w-3.5" />
            Backward
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <Button
            size="sm"
            variant="outline"
            disabled={isReadOnly}
            onClick={toggleLockSelected}
          >
            {obj.isLocked ? (
              <>
                <Unlock className="mr-1.5 h-3.5 w-3.5" />
                Unlock
              </>
            ) : (
              <>
                <Lock className="mr-1.5 h-3.5 w-3.5" />
                Lock
              </>
            )}
          </Button>
          {obj.type === 'BOOKABLE_SEAT' && obj.seatId && onRemoveSeatFromFloorPlan ? (
            <Button
              size="sm"
              variant="outline"
              className="text-amber-800"
              disabled={isReadOnly || obj.isLocked || removingFromFloor}
              onClick={() => onRemoveSeatFromFloorPlan(obj.seatId!, obj.id)}
            >
              <Trash2 className="mr-1.5 h-3.5 w-3.5" />
              Remove
            </Button>
          ) : (
            <Button
              size="sm"
              variant="destructive"
              disabled={isReadOnly || obj.isLocked}
              onClick={deleteSelected}
            >
              <Trash2 className="mr-1.5 h-3.5 w-3.5" />
              Delete
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
