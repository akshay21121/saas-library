import { SEAT_SHIFT_STATUS_COLORS } from '@librarypilot/shared';
import type Konva from 'konva';
import { useEffect, useState } from 'react';
import { Arc, Circle, Group, Image as KonvaImage, Line, Rect, Text } from 'react-konva';
import type {
  FloorPlanObjectDto,
  SeatLiveStatusDto,
  ShiftDto,
} from '@/lib/floorPlanApi';

interface RendererProps {
  obj: FloorPlanObjectDto;
  shifts: ShiftDto[];
  seatStatus?: SeatLiveStatusDto;
  isSelected: boolean;
  isDraggable: boolean;
  onSelect: (e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => void;
  onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) => void;
  onTransformEnd: (e: Konva.KonvaEventObject<Event>) => void;
}

function CustomImageNode({
  src,
  width,
  height,
  borderColor,
}: {
  src?: string;
  width: number;
  height: number;
  borderColor: string;
}) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    if (!src) {
      setImg(null);
      return;
    }
    const image = new window.Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => setImg(image);
    image.src = src;
  }, [src]);

  if (!img) {
    return (
      <>
        <Rect width={width} height={height} fill="#f8fafc" stroke={borderColor} strokeWidth={1.5} dash={[4, 4]} cornerRadius={4} />
        <Text width={width} height={height} text="Image" align="center" verticalAlign="middle" fontSize={11} fill="#64748b" />
      </>
    );
  }

  return <KonvaImage image={img} width={width} height={height} />;
}

export function FloorPlanElementRenderer({
  obj,
  shifts,
  seatStatus,
  isSelected,
  isDraggable,
  onSelect,
  onDragEnd,
  onTransformEnd,
}: RendererProps) {
  const fill = obj.color || '#f8fafc';
  const stroke = isSelected ? '#2563eb' : obj.borderColor || '#475569';
  const strokeWidth = isSelected ? 2 : 1.5;
  const w = obj.width;
  const h = obj.height;

  const renderShape = () => {
    switch (obj.type) {
      case 'BOOKABLE_SEAT': {
        const displayNum = seatStatus?.seatNumber ?? (Number(obj.name) || obj.name);
        const shiftItems =
          seatStatus?.shifts ??
          shifts.map((s) => ({
            shiftId: s.id,
            shortLabel: s.shortLabel,
            shiftName: s.name,
            status: 'AVAILABLE' as const,
          }));
        const headerH = Math.max(18, Math.round(h * 0.42));
        const bodyH = h - headerH;
        const pad = 2;

        return (
          <>
            <Rect
              width={w}
              height={h}
              fill="#ffffff"
              stroke={isSelected ? '#2563eb' : '#1e293b'}
              strokeWidth={isSelected ? 2.5 : 1.5}
              cornerRadius={6}
              shadowColor="#0f172a"
              shadowBlur={4}
              shadowOpacity={0.08}
            />
            <Rect
              x={1}
              y={1}
              width={w - 2}
              height={headerH - 1}
              fill="#f1f5f9"
              cornerRadius={[5, 5, 0, 0]}
            />
            <Text
              x={0}
              y={2}
              width={w}
              height={headerH - 2}
              text={String(displayNum)}
              align="center"
              verticalAlign="middle"
              fontSize={Math.max(11, Math.min(16, Math.round(headerH * 0.6)))}
              fontStyle="bold"
              fill="#0f172a"
            />
            {shiftItems.length > 0 ? (
              shiftItems.map((sh, idx) => {
                const segW = (w - pad * (shiftItems.length + 1)) / shiftItems.length;
                const segX = pad + idx * (segW + pad);
                const segColor = SEAT_SHIFT_STATUS_COLORS[sh.status];
                return (
                  <Group key={sh.shiftId} x={segX} y={headerH + 2}>
                    <Rect
                      width={Math.max(8, segW)}
                      height={Math.max(10, bodyH - 4)}
                      fill={segColor}
                      cornerRadius={3}
                    />
                    <Text
                      width={Math.max(8, segW)}
                      height={Math.max(10, bodyH - 4)}
                      text={sh.shortLabel}
                      align="center"
                      verticalAlign="middle"
                      fontSize={Math.max(9, Math.min(12, Math.round(segW * 0.48)))}
                      fontStyle="bold"
                      fill="#ffffff"
                    />
                  </Group>
                );
              })
            ) : (
              <Text
                x={0}
                y={headerH}
                width={w}
                height={bodyH}
                text="No Shifts"
                align="center"
                verticalAlign="middle"
                fontSize={9}
                fill="#64748b"
              />
            )}
          </>
        );
      }

      case 'NORMAL_CHAIR':
        return (
          <>
            <Rect
              x={w * 0.15}
              y={h * 0.25}
              width={w * 0.7}
              height={h * 0.65}
              fill={fill}
              stroke={stroke}
              strokeWidth={strokeWidth}
              cornerRadius={6}
            />
            <Rect
              x={w * 0.2}
              y={h * 0.08}
              width={w * 0.6}
              height={h * 0.22}
              fill="#94a3b8"
              stroke={stroke}
              strokeWidth={1}
              cornerRadius={4}
            />
          </>
        );

      case 'SINGLE_TABLE':
      case 'DOUBLE_TABLE':
      case 'FOUR_PERSON_TABLE':
        return (
          <>
            <Rect
              width={w}
              height={h}
              fill={fill}
              stroke={stroke}
              strokeWidth={strokeWidth}
              cornerRadius={4}
            />
            <Text
              width={w}
              height={h}
              text={obj.name}
              align="center"
              verticalAlign="middle"
              fontSize={10}
              fill="#78350f"
            />
          </>
        );

      case 'WALL':
        return <Rect width={w} height={h} fill={fill} stroke={stroke} strokeWidth={strokeWidth} />;

      case 'DOOR':
        return (
          <>
            <Rect width={6} height={h} fill={stroke} />
            <Arc
              x={0}
              y={h}
              innerRadius={w - 4}
              outerRadius={w - 4}
              angle={90}
              rotation={-90}
              stroke={stroke}
              strokeWidth={1.5}
              dash={[4, 3]}
            />
          </>
        );

      case 'WINDOW':
        return (
          <>
            <Rect width={w} height={h} fill={fill} stroke={stroke} strokeWidth={strokeWidth} />
            <Line points={[0, h / 2, w, h / 2]} stroke={stroke} strokeWidth={1.5} />
          </>
        );

      case 'PILLAR':
        return (
          <>
            <Rect width={w} height={h} fill={fill} stroke={stroke} strokeWidth={strokeWidth} />
            <Line points={[0, 0, w, h]} stroke={stroke} strokeWidth={1} />
            <Line points={[w, 0, 0, h]} stroke={stroke} strokeWidth={1} />
          </>
        );

      case 'STAIRS': {
        const steps = Math.max(4, Math.floor(h / 14));
        return (
          <>
            <Rect width={w} height={h} fill={fill} stroke={stroke} strokeWidth={strokeWidth} />
            {Array.from({ length: steps }).map((_, i) => {
              const yPos = ((i + 1) * h) / (steps + 1);
              return <Line key={i} points={[0, yPos, w, yPos]} stroke={stroke} strokeWidth={1} />;
            })}
            <Text width={w} height={h} text={obj.name} align="center" verticalAlign="middle" fontSize={10} fill="#1e293b" />
          </>
        );
      }

      case 'CUSTOM_CIRCLE':
      case 'FAN':
      case 'PLANT':
        return (
          <>
            <Circle
              x={w / 2}
              y={h / 2}
              radius={Math.min(w, h) / 2 - 1}
              fill={fill}
              stroke={stroke}
              strokeWidth={strokeWidth}
            />
            <Text
              width={w}
              height={h}
              text={obj.type === 'FAN' ? 'FAN' : obj.type === 'PLANT' ? '🌿' : ''}
              align="center"
              verticalAlign="middle"
              fontSize={obj.type === 'PLANT' ? 16 : 9}
              fill="#334155"
            />
          </>
        );

      case 'CUSTOM_LINE':
        return (
          <Rect
            y={Math.max(0, h / 2 - 2)}
            width={w}
            height={Math.max(4, h)}
            fill={fill}
            stroke={stroke}
            strokeWidth={1}
            cornerRadius={2}
          />
        );

      case 'TEXT_LABEL':
        return (
          <Text
            width={w}
            height={h}
            text={String(obj.metadata?.text ?? obj.name)}
            fontSize={Number(obj.metadata?.fontSize ?? 14)}
            fontStyle="bold"
            fill={obj.color || '#0f172a'}
            verticalAlign="middle"
          />
        );

      case 'CUSTOM_IMAGE':
        return (
          <CustomImageNode
            src={typeof obj.metadata?.imageUrl === 'string' ? obj.metadata.imageUrl : undefined}
            width={w}
            height={h}
            borderColor={stroke}
          />
        );

      default:
        // BOOKSHELF, RECEPTION_DESK, WASHROOM, AC, CCTV, COMPUTER, CUSTOM_RECTANGLE
        return (
          <>
            <Rect
              width={w}
              height={h}
              fill={fill}
              stroke={stroke}
              strokeWidth={strokeWidth}
              cornerRadius={4}
            />
            <Text
              width={w}
              height={h}
              text={obj.name}
              align="center"
              verticalAlign="middle"
              fontSize={10}
              fill="#0f172a"
              padding={4}
            />
          </>
        );
    }
  };

  return (
    <Group
      id={obj.id}
      name="fp-obj"
      x={obj.x}
      y={obj.y}
      width={w}
      height={h}
      rotation={obj.rotation}
      draggable={isDraggable && !obj.isLocked}
      onClick={onSelect}
      onTap={onSelect}
      onDragEnd={onDragEnd}
      onTransformEnd={onTransformEnd}
    >
      {renderShape()}
      {obj.isLocked && isSelected && (
        <Text x={2} y={2} text="🔒" fontSize={10} />
      )}
    </Group>
  );
}
