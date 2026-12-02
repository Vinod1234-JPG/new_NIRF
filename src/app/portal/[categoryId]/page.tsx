import { Suspense } from "react";
import { notFound } from "next/navigation";
import { CategoryModuleWorkspace } from "@/components/category/category-module-workspace";

export default async function PortalCategoryPage({
  params,
}: {
  params: Promise<{ categoryId: string }>;
}) {
  const { categoryId } = await params;
  const decodedId = decodeURIComponent(categoryId).trim();
  if (!decodedId) {
    notFound();
  }

  return (
    <Suspense fallback={<div className="p-8 text-xs text-text-muted">Loading source category...</div>}>
      <CategoryModuleWorkspace
        moduleCode=""
        initialCategoryId={decodedId}
      />
    </Suspense>
  );
}
