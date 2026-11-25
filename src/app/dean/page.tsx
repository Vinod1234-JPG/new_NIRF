import { DeanHub } from "@/features/dean/dean-hub";

export const metadata = {
  title: "Dean Institutional Monitoring Portal | MIT Mysore NIRF",
  description:
    "Read-only institution-wide quality monitoring sharing identical metrics and drill-downs with Super Admin.",
};

export default function DeanPortalPage() {
  return <DeanHub />;
}
