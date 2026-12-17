import React from "react";
import { PlatformShell } from "@/components/layout/platform-shell";
import { FacultyWorkspace } from "@/features/faculty/faculty-workspace";

export default function FacultyPage() {
  return (
    <PlatformShell>
      <FacultyWorkspace />
    </PlatformShell>
  );
}
