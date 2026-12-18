import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Layers, Loader2, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { AlertBanner } from '@/components/ui/feedback';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ModalBody, ModalFooter, ModalHeader, ModalShell } from '@/components/ui/modal';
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
    <ModalShell size="lg" ariaLabel="Manage Floors & Rooms" onClose={onClose}>
      <ModalHeader
        title="Manage Floors & Rooms"
        description="Switch active floors, add new reading zones, or remove unused rooms."
        icon={<Layers className="h-4 w-4" />}
        onClose={onClose}
      />
      <ModalBody>
        {error && <AlertBanner tone="error">{error}</AlertBanner>}

        <div className="space-y-2">
          {floors.map((f) => (
            <div
              key={f.id}
              className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/60 px-3.5 py-2.5 text-sm transition hover:border-blue-200 hover:bg-white"
            >
              <div>
                <p className="font-semibold text-slate-900">{f.name}</p>
                <p className="text-xs text-slate-500">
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
                  <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                </Button>
              </div>
            </div>
          ))}
        </div>

        {!isReadOnly && (
          <div className="space-y-3 border-t border-slate-200 pt-4">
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
                variant="orange"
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
      </ModalBody>
      <ModalFooter>
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          Close
        </Button>
      </ModalFooter>
    </ModalShell>
  );
}
