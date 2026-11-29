import { TRPCError } from "@trpc/server";
import { z } from "zod";
import type { NodeStatus } from "@/features/course/path";
import {
  listCourses,
  loadCaseBundle,
  statusOf,
} from "@/features/course/queries";
import type { CaseNode } from "@/features/course/schemas";
import { authedProcedure, createTRPCRouter } from "../trpc";

// claimed hanya bermakna untuk kotak bukti: hadiahnya sudah diambil atau belum.
function toPathNodes(
  nodes: CaseNode[],
  statuses: Map<string, NodeStatus>,
  completed: Set<string>,
) {
  return nodes.map((node) => {
    const status = statusOf(statuses, node.key);
    return {
      key: node.key,
      type: node.type,
      title: node.title ?? null,
      topic: node.topic ?? null,
      coins: node.coins ?? null,
      status,
      claimed: node.type === "chest" && completed.has(node.key),
      bukti: status === "done" ? (node.bukti ?? null) : null,
    };
  });
}

export const courseRouter = createTRPCRouter({
  list: authedProcedure.query(() => listCourses()),

  path: authedProcedure
    .input(z.object({ courseId: z.string().min(1).max(32) }))
    .query(async ({ input, ctx }) => {
      const bundle = await loadCaseBundle(ctx.user.id, input.courseId);
      if (!bundle) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Kursus tidak ditemukan.",
        });
      }
      if (
        !bundle.body ||
        !bundle.caseRow ||
        !bundle.statuses ||
        !bundle.completed
      ) {
        return {
          course: bundle.course,
          case: null,
          cases: [],
          previous: [],
          nodes: [],
          done: 0,
          total: 0,
        };
      }

      const nodes = toPathNodes(
        bundle.body.nodes,
        bundle.statuses,
        bundle.completed,
      );

      return {
        course: bundle.course,
        case: {
          id: bundle.caseRow.id,
          number: bundle.body.number,
          title: bundle.body.title,
          story: bundle.body.story,
        },
        cases: bundle.cases,
        previous: bundle.previous.map((item) => ({
          id: item.id,
          number: item.number,
          title: item.title,
          nodes: toPathNodes(item.nodes, item.statuses, item.completed),
        })),
        nodes,
        done: nodes.filter((node) => node.status === "done").length,
        total: nodes.length,
      };
    }),
});
