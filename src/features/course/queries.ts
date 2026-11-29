import { TRPCError } from "@trpc/server";
import { and, asc, count, eq, inArray } from "drizzle-orm";
import { nodeFailure, nodeProgress } from "@/features/mission/schema";
import { db } from "@/server/db";
import { COURSES } from "./data";
import {
  computeNodeStatuses,
  isCaseComplete,
  type NodeStatus,
  pickCaseIndex,
} from "./path";
import { caseContent, course } from "./schema";
import { type CaseNode, caseBodySchema } from "./schemas";

export async function listCourses() {
  const rows = await db
    .select({ id: course.id, total: count(caseContent.id) })
    .from(course)
    .leftJoin(caseContent, eq(caseContent.courseId, course.id))
    .groupBy(course.id);
  const totals = new Map(rows.map((row) => [row.id, row.total]));

  return COURSES.map((item) => ({
    id: item.id,
    name: item.name,
    abbr: item.abbr,
    color: item.color,
    caseCount: totals.get(item.id) ?? 0,
  }));
}

export type CaseListItem = {
  id: string;
  number: string;
  title: string;
  status: "done" | "current" | "locked";
};

// Kasus yang sedang dikerjakan: kasus pertama yang belum tuntas, atau kasus terakhir jika semua tuntas.
// Jika caseId diberikan, kasus itu yang dimuat, selama sudah terbuka (kasus yang sedang dikerjakan atau yang lebih awal).
// Dengan begitu menyelesaikan kasus tidak mengalihkan misi yang masih berjalan ke kasus berikutnya.
// Mengembalikan caseRow null jika kursus belum punya kasus (keadaan "kasus sedang ditulis").
export async function loadCaseBundle(
  userId: string,
  courseId: string,
  caseId?: string,
) {
  const [courseRow] = await db
    .select()
    .from(course)
    .where(eq(course.id, courseId))
    .limit(1);
  if (!courseRow) return null;

  const caseRows = await db
    .select()
    .from(caseContent)
    .where(eq(caseContent.courseId, courseId))
    .orderBy(asc(caseContent.number));
  if (caseRows.length === 0)
    return {
      course: courseRow,
      caseRow: null,
      body: null,
      statuses: null,
      completed: null,
      previous: [] as PreviousCase[],
      cases: [] as CaseListItem[],
    };

  const progress = await db
    .select({ caseId: nodeProgress.caseId, nodeKey: nodeProgress.nodeKey })
    .from(nodeProgress)
    .where(
      and(
        eq(nodeProgress.userId, userId),
        inArray(
          nodeProgress.caseId,
          caseRows.map((row) => row.id),
        ),
      ),
    );
  const completedByCase = new Map<string, Set<string>>();
  for (const row of progress) {
    const keys = completedByCase.get(row.caseId) ?? new Set<string>();
    keys.add(row.nodeKey);
    completedByCase.set(row.caseId, keys);
  }
  const isComplete = (row: (typeof caseRows)[number]) =>
    isCaseComplete(row.body.nodes, completedByCase.get(row.id) ?? new Set());

  const ids = caseRows.map((row) => row.id);
  const complete = caseRows.map(isComplete);
  const picked = pickCaseIndex(ids, complete, caseId);
  if ("error" in picked) {
    throw new TRPCError(
      picked.error === "not-found"
        ? { code: "NOT_FOUND", message: "Kasus tidak ditemukan." }
        : {
            code: "FORBIDDEN",
            message: "Tuntaskan kasus sebelumnya untuk membuka kasus ini.",
          },
    );
  }
  const requestedIndex = picked.index;
  const currentIndex = (pickCaseIndex(ids, complete) as { index: number })
    .index;
  const caseRow = caseRows[requestedIndex];
  const cases = caseRows.map(
    (row, index): CaseListItem => ({
      id: row.id,
      number: row.number,
      title: row.title,
      status: isComplete(row)
        ? "done"
        : index === currentIndex
          ? "current"
          : "locked",
    }),
  );

  const body = caseBodySchema.parse(caseRow.body);
  const failed = await db
    .select({ nodeKey: nodeFailure.nodeKey })
    .from(nodeFailure)
    .where(
      and(eq(nodeFailure.userId, userId), eq(nodeFailure.caseId, caseRow.id)),
    );
  const completed = completedByCase.get(caseRow.id) ?? new Set<string>();
  const statuses = computeNodeStatuses(
    body.nodes,
    completed,
    new Set(failed.map((row) => row.nodeKey)),
  );

  // Kasus yang sudah dilewati tetap tampil di peta supaya bisa digulir dan diulang.
  const previous = caseRows
    .slice(0, requestedIndex)
    .map((row): PreviousCase => {
      const keys = completedByCase.get(row.id) ?? new Set<string>();
      return {
        id: row.id,
        number: row.number,
        title: row.title,
        nodes: row.body.nodes,
        completed: keys,
        statuses: computeNodeStatuses(row.body.nodes, keys, new Set()),
      };
    });

  return {
    course: courseRow,
    caseRow,
    body,
    statuses,
    completed,
    previous,
    cases,
  };
}

export type PreviousCase = {
  id: string;
  number: string;
  title: string;
  nodes: CaseNode[];
  completed: Set<string>;
  statuses: Map<string, NodeStatus>;
};

export type LoadedCase = NonNullable<
  Awaited<ReturnType<typeof loadCaseBundle>>
>;

export function statusOf(statuses: Map<string, NodeStatus>, key: string) {
  return statuses.get(key) ?? "locked";
}
