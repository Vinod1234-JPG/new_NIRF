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
}: {
  data: Array<Record<string, string | number>>;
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
            return fullName && fullName !== String(label)
              ? `${label} — ${fullName}`
              : String(label ?? "");
          }}
        />
        <Bar
          dataKey={yKey}
          fill={tokens.colors[0]}
          radius={radius}
          barSize={barSize}
          maxBarSize={56}
          name={seriesName}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}
