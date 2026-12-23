import { memo } from "react";
import { Ellipse, Group, Line, Rect } from "react-konva";
import type { DrawnItem } from "./model/furniture";
import { furnitureSymbol, type Stroke } from "./model/furnitureSymbol";

const COLORS = { fill: "#ffffff", line: "#8b8f98", selected: "#2563eb", collision: "#dc2626" };

function Shape(props: {
  shape: Stroke;
  stroke: string;
  strokeWidth: number;
  fill?: string;
  dash?: number[];
}) {
  const { shape, ...style } = props;
  if (shape.kind === "line") return <Line points={shape.points} {...style} />;
  if (shape.kind === "ellipse")
    return <Ellipse x={shape.x} y={shape.y} radiusX={shape.rx} radiusY={shape.ry} {...style} />;
  return (
    <Rect
      x={shape.x}
      y={shape.y}
      width={shape.w}
      height={shape.h}
      cornerRadius={shape.r}
      {...style}
    />
  );
}

/** Furniture as floor plan symbols, in plan metres. `pixel` is the size of a screen pixel. */
export const FurnitureShapes = memo(function FurnitureShapes({
  drawn,
  pixel,
  selected,
  collidingId,
}: {
  drawn: readonly DrawnItem[];
  pixel: number;
  selected: string | null;
  collidingId: string | null;
}) {
  return drawn.map(({ item, spec }) => {
    const symbol = furnitureSymbol(spec);
    const active = item.id === selected;
    const color =
      item.id === collidingId ? COLORS.collision : active ? COLORS.selected : COLORS.line;
    const dash = symbol.above ? [pixel * 4, pixel * 3] : undefined;
    return (
      <Group
        key={item.id}
        x={item.position.x}
        y={item.position.z}
        rotation={(-item.rotationY * 180) / Math.PI}
        scaleX={item.scale}
        scaleY={item.scale}
        opacity={symbol.above ? 0.7 : 1}
      >
        <Shape
          shape={symbol.body}
          stroke={color}
          strokeWidth={(pixel * (active ? 2 : 1.2)) / item.scale}
          fill={symbol.above ? undefined : COLORS.fill}
          dash={dash}
        />
        {symbol.detail.map((s, i) => (
          <Shape key={i} shape={s} stroke={color} strokeWidth={pixel / item.scale} dash={dash} />
        ))}
      </Group>
    );
  });
});
