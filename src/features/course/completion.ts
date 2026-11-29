import "server-only";

import { eq } from "drizzle-orm";
import type { Executor } from "@/features/mission/league";
import { nodeProgress } from "@/features/mission/schema";

// Kunci node yang sudah selesai per kasus. Kotak bukti yang sudah diklaim ikut tercatat.
export async function completedKeysByCase(executor: Executor, userId: string) {
  const rows = await executor
    .select({ caseId: nodeProgress.caseId, nodeKey: nodeProgress.nodeKey })
    .from(nodeProgress)
    .where(eq(nodeProgress.userId, userId));
  const byCase = new Map<string, Set<string>>();
  for (const row of rows) {
    const keys = byCase.get(row.caseId) ?? new Set<string>();
    keys.add(row.nodeKey);
    byCase.set(row.caseId, keys);
  }
  return byCase;
}
