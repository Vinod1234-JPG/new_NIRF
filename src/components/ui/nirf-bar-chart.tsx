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
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} layout={layout} margin={margin}>
        <CartesianGrid
          strokeDasharray="3 3"
          stroke={tokens.grid}
          horizontal={layout === "horizontal"}
          vertical={layout === "vertical"}
        />
        {layout === "vertical" ? (
          <>
            <XAxis
              type="number"
              allowDecimals={false}
              tick={{ fill: tokens.axis, fontSize: xFontSize }}
              axisLine={{ stroke: tokens.grid }}
              tickLine={false}
            />
            <YAxis
              type="category"
              dataKey={xKey}
              width={yAxisWidth || 120}
              tick={{ fill: tokens.axis, fontSize: yFontSize }}
              axisLine={{ stroke: tokens.grid }}
              tickLine={false}
            />
          </>
        ) : (
          <>
            <XAxis
              dataKey={xKey}
              tick={{ fill: tokens.axis, fontSize: xFontSize }}
              axisLine={{ stroke: tokens.grid }}
              tickLine={false}
            />
            <YAxis
              allowDecimals={false}
              tick={{ fill: tokens.axis, fontSize: yFontSize }}
              axisLine={{ stroke: tokens.grid }}
              tickLine={false}
            />
          </>
        )}
        <Tooltip
          contentStyle={{
            backgroundColor: tokens.tooltipBg,
            borderColor: tokens.tooltipBorder,
            color: tokens.text,
            borderRadius: "var(--r-sm)",
            fontSize: "12px",
          }}
        />
        <Bar
          dataKey={yKey}
          fill={tokens.colors[0]}
          radius={radius}
          barSize={barSize}
          name={seriesName}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}
