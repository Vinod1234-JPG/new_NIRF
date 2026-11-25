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

  return (
    <div className="space-y-6">
      {/* Analytics KPI Overview */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Overall Institution Progress</CardDescription>
            <CardTitle className="text-2xl font-bold text-accent">81.8%</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-text-secondary">
            Across all 6 Engineering Depts
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Approved Institutional Faculty</CardDescription>
            <CardTitle className="text-2xl font-bold text-primary">182</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-text-secondary">
            Regular Full-time Faculty
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Verified Student Strength</CardDescription>
            <CardTitle className="text-2xl font-bold text-primary">2,700</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-text-secondary">
            UG, PG & Ph.D. Cohorts
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Institutional FSR Metric</CardDescription>
            <CardTitle className="text-2xl font-bold text-semantic-success">1:14.8</CardTitle>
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
            <CardTitle className="text-sm font-semibold">
              Department-Wise NIRF Collection Progress (%)
            </CardTitle>
            <CardDescription className="text-xs">
              Real-time submission and verification completion rates per academic department.
            </CardDescription>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-xs"
            onClick={() => setShowDataTable(!showDataTable)}
          >
            <Table className="mr-1.5 h-3.5 w-3.5" />
            {showDataTable ? "Hide Data Table" : "Accessible Data Table"}
          </Button>
        </CardHeader>
        <CardContent>
          <div className="h-64 w-full pt-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={departmentProgressData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E8EEF5" />
                <XAxis dataKey="department" stroke="#53677D" fontSize={11} tickLine={false} />
                <YAxis stroke="#53677D" fontSize={11} domain={[0, 100]} tickLine={false} />
                <Tooltip
                  formatter={(val: unknown) => [`${val}%`, "Completed"]}
                  contentStyle={{
                    backgroundColor: "#FFFFFF",
                    borderColor: "#D8E2EB",
                    borderRadius: "8px",
                    fontSize: "12px",
                  }}
                />
                <Bar dataKey="completed" fill="#087F82" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Accessible Data Table Alternative (WCAG 2.2 AA) */}
          {showDataTable && (
            <div className="mt-4 pt-3 border-t border-border">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-border bg-canvas font-semibold text-text-secondary">
                    <th className="p-2">Department</th>
                    <th className="p-2">Completion (%)</th>
                    <th className="p-2">Verified Faculty</th>
                    <th className="p-2">Verified Students</th>
                    <th className="p-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {departmentProgressData.map((d) => (
                    <tr key={d.department}>
                      <td className="p-2 font-bold text-primary">{d.department}</td>
                      <td className="p-2">{d.completed}%</td>
                      <td className="p-2">{d.faculty}</td>
                      <td className="p-2">{d.students}</td>
                      <td className="p-2">
                        <Badge variant="success" className="text-[10px]">Verified</Badge>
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
