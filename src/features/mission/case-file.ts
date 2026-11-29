import "server-only";

import { TRPCError } from "@trpc/server";
import { and, asc, eq, max } from "drizzle-orm";
import { completedKeysByCase } from "@/features/course/completion";
import {
  countDoneNodes,
  isCaseComplete,
  pickCaseIndex,
  unlockedClues,
} from "@/features/course/path";
import { caseContent, course } from "@/features/course/schema";
import type { CaseBody } from "@/features/course/schemas";
import { db } from "@/server/db";
import { caseFile, missionAttempt } from "./schema";

export type FileStatus = "aktif" | "arsip" | "selesai" | "terkunci";

type Patch = { pinned?: boolean; archived?: boolean; deleted?: boolean };

async function stateMap(userId: string) {
  const rows = await db
    .select()
    .from(caseFile)
    .where(eq(caseFile.userId, userId));
  return new Map(rows.map((row) => [row.caseId, row]));
}

// Waktu terbaru antara perubahan berkas dan aktivitas misi, supaya berkas yang
// baru dikerjakan tidak tampil "belum pernah diperbarui".
async function lastActivity(userId: string) {
  const rows = await db
    .select({
      caseId: missionAttempt.caseId,
      at: max(missionAttempt.lastEventAt),
    })
    .from(missionAttempt)
    .where(eq(missionAttempt.userId, userId))
    .groupBy(missionAttempt.caseId);
  return new Map(rows.map((row) => [row.caseId, row.at]));
}

function latest(a: Date | null | undefined, b: Date | null | undefined) {
  if (!a) return b ?? null;
  if (!b) return a;
  return a > b ? a : b;
}

async function allCases() {
  return db
    .select({
      id: caseContent.id,
      courseId: caseContent.courseId,
      courseName: course.name,
      number: caseContent.number,
      title: caseContent.title,
      body: caseContent.body,
    })
    .from(caseContent)
    .innerJoin(course, eq(course.id, caseContent.courseId))
    .orderBy(asc(caseContent.number));
}

// Kasus yang urutannya melewati kasus yang sedang dikerjakan di kursusnya masih terkunci.
function lockedCaseIds(
  cases: { id: string; courseId: string; body: CaseBody }[],
  progress: Map<string, Set<string>>,
) {
  const byCourse = new Map<string, typeof cases>();
  for (const content of cases) {
    byCourse.set(content.courseId, [
      ...(byCourse.get(content.courseId) ?? []),
      content,
    ]);
  }
  const locked = new Set<string>();
  for (const list of byCourse.values()) {
    const picked = pickCaseIndex(
      list.map((item) => item.id),
      list.map((item) =>
        isCaseComplete(item.body.nodes, progress.get(item.id) ?? new Set()),
      ),
    );
    if ("index" in picked) {
      for (const item of list.slice(picked.index + 1)) locked.add(item.id);
    }
  }
  return locked;
}

export async function listFiles(
  userId: string,
  filter: { status: "semua" | FileStatus; course: string | null; q: string },
) {
  const [states, progress, cases, activity] = await Promise.all([
    stateMap(userId),
    completedKeysByCase(db, userId),
    allCases(),
    lastActivity(userId),
  ]);
  const query = filter.q.trim().toLowerCase();

  const lockedIds = lockedCaseIds(cases, progress);

  const items = [];
  for (const content of cases) {
    const state = states.get(content.id);
    if (state?.deleted) continue;

    const totalNodes = content.body.nodes.length;
    const completed = progress.get(content.id) ?? new Set<string>();
    const doneCount = countDoneNodes(content.body.nodes, completed);
    const finished = isCaseComplete(content.body.nodes, completed);
    const status: FileStatus = state?.archived
      ? "arsip"
      : finished
        ? "selesai"
        : lockedIds.has(content.id)
          ? "terkunci"
          : "aktif";

    if (filter.status !== "semua" && filter.status !== status) continue;
    if (filter.course && filter.course !== content.courseId) continue;
    if (
      query &&
      !`${content.title} ${content.courseName}`.toLowerCase().includes(query)
    )
      continue;

    items.push({
      caseId: content.id,
      course: content.courseId,
      courseLabel: content.courseName,
      number: content.number,
      title: content.title,
      pinned: state?.pinned ?? false,
      status,
      doneCount,
      totalNodes,
      lastQuery: state?.lastQuery ?? null,
      updatedAt: latest(state?.updatedAt, activity.get(content.id)),
    });
  }

  // Berkas yang disematkan selalu di atas, lalu urut kursus dan nomor kasus.
  return items.sort(
    (a, b) =>
      Number(b.pinned) - Number(a.pinned) ||
      a.course.localeCompare(b.course) ||
      a.number.localeCompare(b.number),
  );
}

export async function getFile(userId: string, caseId: string) {
  const [content] = await db
    .select({
      id: caseContent.id,
      courseId: caseContent.courseId,
      courseName: course.name,
      title: caseContent.title,
      body: caseContent.body,
    })
    .from(caseContent)
    .innerJoin(course, eq(course.id, caseContent.courseId))
    .where(eq(caseContent.id, caseId))
    .limit(1);
  if (!content)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Berkas tidak ditemukan.",
    });

  const [state] = await db
    .select()
    .from(caseFile)
    .where(and(eq(caseFile.userId, userId), eq(caseFile.caseId, caseId)))
    .limit(1);
  const progress = await completedKeysByCase(db, userId);
  const completed = progress.get(caseId);
  const locked = lockedCaseIds(await allCases(), progress).has(caseId);

  // Petunjuk dibuka seiring misi selesai, supaya berkas tidak membocorkan jalan cerita.
  const clues = unlockedClues(
    content.body.nodes,
    completed ?? new Set(),
    content.body.bukti ?? [],
    content.body.tersangka ?? [],
  );

  return {
    caseId,
    course: content.courseId,
    courseLabel: content.courseName,
    title: content.title,
    story: content.body.story,
    ...clues,
    // Kesimpulan membuka siapa pelakunya, jadi baru dikirim setelah kasus tuntas.
    kesimpulan: isCaseComplete(content.body.nodes, completed ?? new Set())
      ? (content.body.kesimpulan ?? null)
      : null,
    pinned: state?.pinned ?? false,
    archived: state?.archived ?? false,
    locked,
    lastQuery: state?.lastQuery ?? null,
    doneCount: countDoneNodes(content.body.nodes, completed ?? new Set()),
    totalNodes: content.body.nodes.length,
    updatedAt: latest(
      state?.updatedAt,
      (await lastActivity(userId)).get(caseId),
    ),
  };
}

export async function updateFile(userId: string, caseId: string, patch: Patch) {
  const [exists] = await db
    .select({ id: caseContent.id })
    .from(caseContent)
    .where(eq(caseContent.id, caseId))
    .limit(1);
  if (!exists)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Berkas tidak ditemukan.",
    });

  await db
    .insert(caseFile)
    .values({ userId, caseId, ...patch, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: [caseFile.userId, caseFile.caseId],
      set: { ...patch, updatedAt: new Date() },
    });
  return { ok: true as const };
}

export async function restoreFile(userId: string, caseId: string) {
  return updateFile(userId, caseId, { deleted: false });
}
