import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiClientError } from '@/lib/api';
import {
  createFloorApi,
  deleteFloorApi,
  type FloorSummaryDto,
} from '@/lib/floorPlanApi';

interface FloorManagerModalProps {
  floors: FloorSummaryDto[];
  isReadOnly: boolean;
  onSelectFloor: (floorId: string) => void;
  onClose: () => void;
}

const PRESET_FLOORS = [
  { name: 'Basement', level: -1 },
  { name: 'Ground Floor', level: 0 },
  { name: 'First Floor', level: 1 },
  { name: 'Second Floor', level: 2 },
];

export function FloorManagerModal({
  floors,
  isReadOnly,
  onSelectFloor,
  onClose,
}: FloorManagerModalProps) {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [level, setLevel] = useState(floors.length);
  const [error, setError] = useState<string | null>(null);

  const createMutation = useMutation({
    mutationFn: () => createFloorApi({ name: name.trim(), level }),
    onSuccess: (res) => {
      setError(null);
      setName('');
      void queryClient.invalidateQueries({ queryKey: ['owner-floors'] });
      onSelectFloor(res.floor.id);
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : 'Unable to create floor');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (floorId: string) => deleteFloorApi(floorId),
    onSuccess: () => {
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ['owner-floors'] });
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : 'Unable to delete floor');
    },
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-lg rounded-xl border bg-white shadow-xl">
        <div className="flex items-center justify-between border-b px-5 py-3.5">
          <h2 className="text-base font-semibold">Manage Floors & Rooms</h2>
          <Button variant="ghost" size="sm" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="space-y-4 p-5">
          {error && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          <div className="space-y-2">
            {floors.map((f) => (
              <div
                key={f.id}
                className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm"
              >
                <div>
                  <p className="font-medium">{f.name}</p>
                  <p className="text-xs text-muted-foreground">
                    Level {f.level} • {f.objectCount} objects • {f.seatCount} seats
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      onSelectFloor(f.id);
                      onClose();
                    }}
                  >
                    Open
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={isReadOnly || floors.length <= 1 || deleteMutation.isPending}
                    onClick={() => deleteMutation.mutate(f.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-red-600" />
                  </Button>
                </div>
              </div>
            ))}
          </div>

          {!isReadOnly && (
            <div className="space-y-3 border-t pt-4">
              <div className="flex flex-wrap gap-1.5">
                {PRESET_FLOORS.map((preset) => (
                  <Button
                    key={preset.name}
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    onClick={() => {
                      setName(preset.name);
                      setLevel(preset.level);
                    }}
                  >
                    + {preset.name}
                  </Button>
                ))}
              </div>
              <div className="grid grid-cols-[1fr_90px_auto] items-end gap-2">
                <div className="space-y-1">
                  <Label className="text-xs">Floor / Room Name</Label>
                  <Input
                    placeholder="e.g. First Floor"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Level</Label>
                  <Input
                    type="number"
                    value={level}
                    onChange={(e) => setLevel(Number(e.target.value) || 0)}
                  />
                </div>
                <Button
                  disabled={!name.trim() || createMutation.isPending}
                  onClick={() => createMutation.mutate()}
                >
                  {createMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Plus className="h-4 w-4" />
                  )}
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
