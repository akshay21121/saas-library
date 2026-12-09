import type { FloorPlanObjectType } from '@librarypilot/shared';
import type Konva from 'konva';
import {
  useEffect,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
} from 'react';
import { Image as KonvaImage, Layer, Line, Rect, Stage, Transformer } from 'react-konva';
import { useFloorPlanStore } from '@/store/floorPlanStore';
import { FloorPlanElementRenderer } from './FloorPlanElementRenderer';

interface FloorPlanCanvasProps {
  isReadOnly: boolean;
  onDropNewElement: (type: FloorPlanObjectType, x: number, y: number) => void;
  onDropRestoreSeat?: (seatId: string, x: number, y: number) => void;
  stageContainerRef: React.RefObject<HTMLDivElement | null>;
}

function snapValue(val: number, gridSize: number, enabled: boolean): number {
  if (!enabled || gridSize <= 1) return Math.round(val);
  return Math.round(val / gridSize) * gridSize;
}

export function FloorPlanCanvas({
  isReadOnly,
  onDropNewElement,
  onDropRestoreSeat,
  stageContainerRef,
}: FloorPlanCanvasProps) {
  const {
    meta,
    objects,
    shifts,
    seatStatuses,
    selectedIds,
    zoom,
    pan,
    toolMode,
    isPreview,
    selectOnly,
    toggleSelection,
    selectMany,
    clearSelection,
    updateObject,
    setZoom,
    setPan,
  } = useFloorPlanStore();

  const stageRef = useRef<Konva.Stage | null>(null);
  const transformerRef = useRef<Konva.Transformer | null>(null);

  const [size, setSize] = useState({ width: 900, height: 620 });
  const [bgImage, setBgImage] = useState<HTMLImageElement | null>(null);
  const [lasso, setLasso] = useState<{
    active: boolean;
    startX: number;
    startY: number;
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);

  // Measure container responsively
  useEffect(() => {
    const el = stageContainerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 100 && rect.height > 100) {
        setSize({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
      }
    };
    updateSize();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [stageContainerRef]);

  // Load background image
  useEffect(() => {
    const url = meta?.backgroundImageUrl;
    if (!url) {
      setBgImage(null);
      return;
    }
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => setBgImage(img);
    img.src = url;
  }, [meta?.backgroundImageUrl]);

  // Attach Transformer to unlocked selected nodes
  useEffect(() => {
    const transformer = transformerRef.current;
    const stage = stageRef.current;
    if (!transformer || !stage || isPreview || isReadOnly) {
      transformer?.nodes([]);
      return;
    }

    const lockedIds = new Set(objects.filter((o) => o.isLocked).map((o) => o.id));
    const nodes = selectedIds
      .filter((id) => !lockedIds.has(id))
      .map((id) => stage.findOne(`#${id}`))
      .filter((n): n is Konva.Node => Boolean(n));

    transformer.nodes(nodes);
    transformer.getLayer()?.batchDraw();
  }, [selectedIds, objects, isPreview, isReadOnly]);

  if (!meta) return null;

  const sortedObjects = [...objects].sort((a, b) => a.layerIndex - b.layerIndex);
  const canEdit = !isPreview && !isReadOnly;

  const gridLines: number[][] = [];
  if (meta.showGrid) {
    const step = Math.max(10, meta.gridSize);
    for (let x = 0; x <= meta.canvasWidth; x += step) {
      gridLines.push([x, 0, x, meta.canvasHeight]);
    }
    for (let y = 0; y <= meta.canvasHeight; y += step) {
      gridLines.push([0, y, meta.canvasWidth, y]);
    }
  }

  const getCanvasPointFromStage = (stage: Konva.Stage) => {
    const pointer = stage.getPointerPosition();
    if (!pointer) return { x: 0, y: 0 };
    return {
      x: (pointer.x - pan.x) / zoom,
      y: (pointer.y - pan.y) / zoom,
    };
  };

  const handleStageMouseDown = (e: Konva.KonvaEventObject<MouseEvent>) => {
    const stage = e.target.getStage();
    if (!stage) return;

    const clickedOnEmpty = e.target === stage || e.target.name() === 'canvas-paper';
    if (!clickedOnEmpty) return;

    if (!e.evt.shiftKey) {
      clearSelection();
    }

    if (toolMode === 'select' && canEdit) {
      const pt = getCanvasPointFromStage(stage);
      setLasso({
        active: true,
        startX: pt.x,
        startY: pt.y,
        x: pt.x,
        y: pt.y,
        width: 0,
        height: 0,
      });
    }
  };

  const handleStageMouseMove = (e: Konva.KonvaEventObject<MouseEvent>) => {
    if (!lasso?.active) return;
    const stage = e.target.getStage();
    if (!stage) return;
    const pt = getCanvasPointFromStage(stage);
    setLasso({
      active: true,
      startX: lasso.startX,
      startY: lasso.startY,
      x: Math.min(lasso.startX, pt.x),
      y: Math.min(lasso.startY, pt.y),
      width: Math.abs(pt.x - lasso.startX),
      height: Math.abs(pt.y - lasso.startY),
    });
  };

  const handleStageMouseUp = () => {
    if (!lasso?.active) return;
    if (lasso.width > 5 && lasso.height > 5) {
      const matchedIds = objects
        .filter((o) => {
          const ox2 = o.x + o.width;
          const oy2 = o.y + o.height;
          return (
            o.x < lasso.x + lasso.width &&
            ox2 > lasso.x &&
            o.y < lasso.y + lasso.height &&
            oy2 > lasso.y
          );
        })
        .map((o) => o.id);
      selectMany(matchedIds);
    }
    setLasso(null);
  };

  const handleWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const stage = stageRef.current;
    if (!stage) return;
    const pointer = stage.getPointerPosition();
    if (!pointer) return;

    const scaleBy = 1.08;
    const oldScale = zoom;
    const newScale = e.evt.deltaY < 0 ? oldScale * scaleBy : oldScale / scaleBy;
    const clamped = Math.min(3, Math.max(0.25, Number(newScale.toFixed(2))));

    const mousePointTo = {
      x: (pointer.x - pan.x) / oldScale,
      y: (pointer.y - pan.y) / oldScale,
    };

    setZoom(clamped);
    setPan({
      x: pointer.x - mousePointTo.x * clamped,
      y: pointer.y - mousePointTo.y * clamped,
    });
  };

  const handleDrop = (e: ReactDragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!canEdit) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const canvasX = snapValue(
      (e.clientX - rect.left - pan.x) / zoom,
      meta.gridSize,
      meta.snapToGrid,
    );
    const canvasY = snapValue(
      (e.clientY - rect.top - pan.y) / zoom,
      meta.gridSize,
      meta.snapToGrid,
    );

    const restoreSeatId = e.dataTransfer.getData('application/librarypilot-restore-seat');
    if (restoreSeatId && onDropRestoreSeat) {
      onDropRestoreSeat(restoreSeatId, Math.max(0, canvasX), Math.max(0, canvasY));
      return;
    }

    const rawType = e.dataTransfer.getData('application/librarypilot-element');
    if (!rawType) return;
    onDropNewElement(rawType as FloorPlanObjectType, Math.max(0, canvasX), Math.max(0, canvasY));
  };

  return (
    <div
      ref={stageContainerRef}
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
      className="relative h-full w-full overflow-hidden bg-slate-200/80"
    >
      <Stage
        ref={stageRef}
        width={size.width}
        height={size.height}
        x={pan.x}
        y={pan.y}
        scaleX={zoom}
        scaleY={zoom}
        draggable={toolMode === 'pan' || isPreview}
        onDragEnd={(e) => {
          if (e.target === stageRef.current) {
            setPan({ x: e.target.x(), y: e.target.y() });
          }
        }}
        onMouseDown={handleStageMouseDown}
        onMouseMove={handleStageMouseMove}
        onMouseUp={handleStageMouseUp}
        onWheel={handleWheel}
      >
        <Layer>
          <Rect
            name="canvas-paper"
            x={0}
            y={0}
            width={meta.canvasWidth}
            height={meta.canvasHeight}
            fill="#ffffff"
            stroke="#cbd5e1"
            strokeWidth={2}
            shadowColor="#0f172a"
            shadowBlur={12}
            shadowOpacity={0.08}
          />
          {bgImage && (
            <KonvaImage
              image={bgImage}
              x={0}
              y={0}
              width={meta.canvasWidth}
              height={meta.canvasHeight}
              opacity={meta.backgroundOpacity}
              listening={false}
            />
          )}
          {gridLines.map((pts, idx) => (
            <Line
              key={idx}
              points={pts}
              stroke="#e2e8f0"
              strokeWidth={1}
              listening={false}
            />
          ))}
        </Layer>

        <Layer>
          {sortedObjects.map((obj) => (
            <FloorPlanElementRenderer
              key={obj.id}
              obj={obj}
              shifts={shifts}
              seatStatus={obj.seatId ? seatStatuses[obj.seatId] : undefined}
              isSelected={canEdit && selectedIds.includes(obj.id)}
              isDraggable={canEdit && toolMode === 'select'}
              onSelect={(e) => {
                if (!canEdit) return;
                e.cancelBubble = true;
                if ('shiftKey' in e.evt && e.evt.shiftKey) {
                  toggleSelection(obj.id);
                } else {
                  selectOnly(obj.id);
                }
              }}
              onDragEnd={(e) => {
                if (!canEdit || obj.isLocked) return;
                const nx = snapValue(e.target.x(), meta.gridSize, meta.snapToGrid);
                const ny = snapValue(e.target.y(), meta.gridSize, meta.snapToGrid);
                e.target.position({ x: nx, y: ny });
                updateObject(obj.id, { x: nx, y: ny }, true);
              }}
              onTransformEnd={(e) => {
                if (!canEdit || obj.isLocked) return;
                const node = e.target;
                const scaleX = node.scaleX();
                const scaleY = node.scaleY();
                node.scaleX(1);
                node.scaleY(1);

                const nextW = Math.max(8, Math.round(obj.width * scaleX));
                const nextH = Math.max(8, Math.round(obj.height * scaleY));
                updateObject(
                  obj.id,
                  {
                    x: snapValue(node.x(), meta.gridSize, meta.snapToGrid),
                    y: snapValue(node.y(), meta.gridSize, meta.snapToGrid),
                    width: nextW,
                    height: nextH,
                    rotation: Math.round(node.rotation()),
                  },
                  true,
                );
              }}
            />
          ))}

          {lasso?.active && (
            <Rect
              x={lasso.x}
              y={lasso.y}
              width={lasso.width}
              height={lasso.height}
              fill="rgba(37, 99, 235, 0.12)"
              stroke="#2563eb"
              strokeWidth={1}
              dash={[4, 4]}
            />
          )}

          {canEdit && (
            <Transformer
              ref={transformerRef}
              rotateEnabled
              keepRatio={false}
              boundBoxFunc={(oldBox, newBox) => {
                if (newBox.width < 12 || newBox.height < 12) return oldBox;
                return newBox;
              }}
            />
          )}
        </Layer>
      </Stage>
    </div>
  );
}
