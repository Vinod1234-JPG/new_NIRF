"use client";

import { useState } from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useChartTokens } from "@/components/ui/nirf-ui";
import { Table } from "lucide-react";

const departmentProgressData = [
  { department: "CSE", completed: 88, pending: 12, faculty: 42, students: 680 },
  { department: "ECE", completed: 76, pending: 24, faculty: 36, students: 540 },
  { department: "ME", completed: 82, pending: 18, faculty: 30, students: 420 },
  { department: "CIVIL", completed: 90, pending: 10, faculty: 28, students: 380 },
  { department: "AI_DS", completed: 70, pending: 30, faculty: 22, students: 320 },
  { department: "IS", completed: 85, pending: 15, faculty: 24, students: 360 },
];

export function AnalyticsDashboard() {
  const [showDataTable, setShowDataTable] = useState(false);
  const chart = useChartTokens();

  return (
    <div className="space-y-6">
      {/* Analytics KPI Overview */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Overall Institution Progress</CardDescription>
            <CardTitle className="font-display text-2xl font-semibold text-accent-text">81.8%</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-text-secondary">
            Across all 6 Engineering Depts
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Approved Institutional Faculty</CardDescription>
            <CardTitle className="font-display text-2xl font-semibold text-text-primary">182</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-text-secondary">
            Regular Full-time Faculty
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Verified Student Strength</CardDescription>
            <CardTitle className="font-display text-2xl font-semibold text-text-primary">2,700</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-text-secondary">
            UG, PG &amp; Ph.D. Cohorts
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Institutional FSR Metric</CardDescription>
            <CardTitle className="font-display text-2xl font-semibold text-semantic-success">1:14.8</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-text-secondary">
            Optimal Accreditation Target (&lt; 1:15)
          </CardContent>
        </Card>
      </div>

      {/* Department Progress Chart Card */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <div>
            <CardTitle className="font-display text-base font-semibold">
              Department-Wise NIRF Collection Progress (%)
            </CardTitle>
            <CardDescription className="text-xs">
              Real-time submission and verification completion rates per academic department.
            </CardDescription>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="text-xs"
            onClick={() => setShowDataTable(!showDataTable)}
          >
            <Table className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            {showDataTable ? "Hide Data Table" : "Accessible Data Table"}
          </Button>
        </CardHeader>
        <CardContent>
          <div className="h-64 w-full pt-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={departmentProgressData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chart.grid} />
                <XAxis dataKey="department" stroke={chart.axis} fontSize={11} tickLine={false} />
                <YAxis stroke={chart.axis} fontSize={11} domain={[0, 100]} tickLine={false} />
                <Tooltip
                  formatter={(val: unknown) => [`${val}%`, "Completed"]}
                  contentStyle={{
                    backgroundColor: chart.tooltipBg,
                    borderColor: chart.tooltipBorder,
                    borderRadius: "10px",
                    color: chart.text,
                    fontSize: "12px",
                  }}
                />
                <Bar dataKey="completed" fill={chart.colors[0]} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Accessible Data Table Alternative (WCAG 2.2 AA) */}
          {showDataTable && (
            <div className="table-scroll mt-4 pt-3 border-t border-border">
              <table className="nirf-table">
                <thead>
                  <tr>
                    <th>Department</th>
                    <th>Completion (%)</th>
                    <th>Verified Faculty</th>
                    <th>Verified Students</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {departmentProgressData.map((d) => (
                    <tr key={d.department}>
                      <td className="font-bold text-accent-text">{d.department}</td>
                      <td className="tabular-nums">{d.completed}%</td>
                      <td className="tabular-nums">{d.faculty}</td>
                      <td className="tabular-nums">{d.students}</td>
                      <td>
                        <Badge variant="success">Verified</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
