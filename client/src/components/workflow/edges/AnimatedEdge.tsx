import { BaseEdge, getSmoothStepPath, type EdgeProps } from "@xyflow/react";
import { NODE_COLORS } from "../workflowStyles";

export interface AnimatedEdgeData extends Record<string, unknown> {
  label?: string;
  completed?: boolean;
}

export function AnimatedEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  markerEnd,
  style,
}: EdgeProps) {
  const completed = (data as AnimatedEdgeData | undefined)?.completed ?? false;
  const label = (data as AnimatedEdgeData | undefined)?.label;

  const [edgePath, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  const strokeColor = completed ? NODE_COLORS.green : NODE_COLORS.cyan;
  const strokeDasharray = completed ? undefined : "4 3";

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke: strokeColor,
          strokeWidth: 1.5,
          strokeDasharray,
          ...style,
        }}
      />

      {label && (
        <foreignObject
          x={labelX - 30}
          y={labelY - 10}
          width={60}
          height={20}
          style={{ overflow: "visible", pointerEvents: "none" }}
        >
          <div
            style={{
              background: NODE_COLORS.bg,
              border: `1px solid ${NODE_COLORS.border}`,
              borderRadius: 3,
              padding: "1px 4px",
              fontSize: "var(--font-size-xs)",
              fontFamily: "monospace",
              color: NODE_COLORS.textSecondary,
              whiteSpace: "nowrap",
              textAlign: "center",
              backdropFilter: "blur(2px)",
            }}
          >
            {label}
          </div>
        </foreignObject>
      )}
    </>
  );
}
