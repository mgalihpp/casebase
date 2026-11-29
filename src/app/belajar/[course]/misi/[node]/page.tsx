import { redirect } from "next/navigation";
import { Suspense } from "react";
import { MissionScreen } from "@/features/mission/components/mission-screen";

export default function MisiPage({
  params,
  searchParams,
}: PageProps<"/belajar/[course]/misi/[node]">) {
  return (
    <Suspense fallback={null}>
      <MissionRoute params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function MissionRoute({
  params,
  searchParams,
}: {
  params: Promise<{ course: string; node: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { course, node } = await params;
  const { kasus } = await searchParams;
  // Tanpa kasus yang jelas, misi bisa jatuh ke kasus lain. Kembali ke peta yang selalu membawa kasusnya.
  if (typeof kasus !== "string" || kasus === "") {
    redirect(`/belajar/${course}`);
  }
  return <MissionScreen courseId={course} caseId={kasus} nodeKey={node} />;
}
