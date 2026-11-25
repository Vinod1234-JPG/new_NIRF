import { Suspense } from "react";
import { notFound } from "next/navigation";
import { CategoryModuleWorkspace } from "@/components/category/category-module-workspace";
import { categoryById } from "@/features/portal/model";
import { WorkbookCode } from "@/types/workbook";

export default async function PortalCategoryPage({
  params,
}: {
  params: Promise<{ categoryId: string }>;
}) {
  const { categoryId } = await params;
  const cat = categoryById(categoryId);
  if (!cat) {
    notFound();
  }

  return (
    <Suspense fallback={<div className="p-8 text-xs text-text-muted">Loading source category...</div>}>
      <CategoryModuleWorkspace
        moduleCode={cat.module as WorkbookCode}
        initialCategoryId={cat.id}
      />
    </Suspense>
  );
}
