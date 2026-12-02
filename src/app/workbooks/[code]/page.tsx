import { Suspense } from "react";
import { notFound } from "next/navigation";
import { CategoryModuleWorkspace } from "@/components/category/category-module-workspace";

export default async function WorkbookPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const upperCode = decodeURIComponent(code).trim().toUpperCase();

  if (!upperCode) {
    notFound();
  }

  return (
    <Suspense fallback={<div className="p-8 text-xs text-text-muted">Loading module categories...</div>}>
      <CategoryModuleWorkspace moduleCode={upperCode} />
    </Suspense>
  );
}
