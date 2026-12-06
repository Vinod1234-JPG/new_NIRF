"use client";

import React from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Cell,
} from "recharts";
import type { ChartTokens } from "@/components/ui/nirf-ui";

export function NirfBarChart({
  data,
  xKey,
  yKey,
  labelKey,
  seriesName,
  tokens,
  radius = [6, 6, 0, 0],
  layout = "horizontal",
  margin,
  yAxisWidth,
  barSize,
  xFontSize = 12,
  yFontSize = 12,
  colorKey,
  yDomain,
  valueSuffix = "",
  detailKey,
  onBarClick,
}: {
  data: Array<Record<string, unknown>>;
  xKey: string;
  yKey: string;
  labelKey?: string;
  seriesName: string;
  tokens: ChartTokens;
  radius?: [number, number, number, number];
  layout?: "horizontal" | "vertical";
  margin?: { top?: number; right?: number; left?: number; bottom?: number };
  yAxisWidth?: number;
  barSize?: number;
  xFontSize?: number;
  yFontSize?: number;
  /** Optional per-row field holding a bar colour (e.g. by progress band). */
  colorKey?: string;
  /** Optional fixed value axis, e.g. [0, 100] for percentages. */
  yDomain?: [number, number];
  /** Appended to values in the tooltip and axis, e.g. "%". */
  valueSuffix?: string;
  /** Optional per-row field with an extra tooltip line. */
  detailKey?: string;
  onBarClick?: (row: Record<string, unknown>) => void;
}) {
  const isVertical = layout === "vertical";
  const rotateXLabels = !isVertical && data.length > 5;
  const effectiveMargin = margin || {
    top: 8,
    right: 12,
    left: 4,
    bottom: rotateXLabels ? 24 : 8,
  };

  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} layout={layout} margin={effectiveMargin}>
        <CartesianGrid
          strokeDasharray="3 3"
          stroke={tokens.grid}
          horizontal={!isVertical}
          vertical={isVertical}
        />
        <XAxis
          type={isVertical ? "number" : "category"}
          dataKey={isVertical ? undefined : xKey}
          allowDecimals={false}
          interval={isVertical ? "preserveEnd" : 0}
          height={isVertical ? undefined : rotateXLabels ? 52 : 32}
          angle={rotateXLabels ? -20 : 0}
          textAnchor={rotateXLabels ? "end" : "middle"}
          tickMargin={8}
          tick={{ fill: tokens.axis, fontSize: xFontSize }}
          axisLine={{ stroke: tokens.grid }}
          tickLine={false}
        />
        <YAxis
          type={isVertical ? "category" : "number"}
          dataKey={isVertical ? xKey : undefined}
          width={isVertical ? yAxisWidth || 120 : 48}
          allowDecimals={false}
          domain={!isVertical && yDomain ? yDomain : undefined}
          tickFormatter={valueSuffix ? (v) => `${v}${valueSuffix}` : undefined}
          tick={{ fill: tokens.axis, fontSize: yFontSize }}
          axisLine={{ stroke: tokens.grid }}
          tickLine={false}
        />
        <Tooltip
          cursor={{ fill: "rgba(168, 240, 0, 0.08)" }}
          contentStyle={{
            backgroundColor: tokens.tooltipBg,
            borderColor: tokens.tooltipBorder,
            color: tokens.text,
            borderRadius: "var(--r-sm)",
            fontSize: "12px",
          }}
          labelFormatter={(label, payload) => {
            const row = payload?.[0]?.payload as Record<string, string | number> | undefined;
            const fullName = labelKey && row?.[labelKey] ? String(row[labelKey]) : "";
            const title =
              fullName && fullName !== String(label) ? `${label} — ${fullName}` : String(label ?? "");
            const detail = detailKey && row?.[detailKey] ? String(row[detailKey]) : "";
            return detail ? `${title} · ${detail}` : title;
          }}
          formatter={valueSuffix ? (value, name) => [`${value}${valueSuffix}`, name] : undefined}
        />
        <Bar
          dataKey={yKey}
          fill={tokens.colors[0]}
          radius={radius}
          barSize={barSize}
          maxBarSize={56}
          name={seriesName}
          cursor={onBarClick ? "pointer" : undefined}
          onClick={
            onBarClick
              ? (entry: { payload?: Record<string, unknown> }) => {
                  if (entry?.payload) onBarClick(entry.payload);
                }
              : undefined
          }
        >
          {colorKey &&
            data.map((row, i) => (
              <Cell key={i} fill={String(row[colorKey] || tokens.colors[0])} />
            ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
