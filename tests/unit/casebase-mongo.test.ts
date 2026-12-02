import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { caseBodySchema } from "@/features/course/schemas";
import { runMongo } from "@/features/mission/engine/mongo/run-mongo";
import { exampleQuery, fillTemplate } from "@/features/mission/fill";
import { judgeMongoWrite } from "@/features/mission/mongo-judge";

const dir = join(process.cwd(), "casebase", "mongo");
const tokens = (query: string) =>
  query.toLowerCase().match(/[a-z_0-9.$]+|"[^"]*"|[^\s\w;]/g) ?? [];

function tokenDistance(a: string, b: string) {
  const left = tokens(a);
  const right = tokens(b);
  let previous = right.map((_, j) => j + 1);
  previous.unshift(0);
  for (let i = 1; i <= left.length; i++) {
    const current = [i];
    for (let j = 1; j <= right.length; j++) {
      current[j] = Math.min(
        (previous[j] ?? 0) + 1,
        (current[j - 1] ?? 0) + 1,
        (previous[j - 1] ?? 0) + (left[i - 1] === right[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[right.length] ?? 0;
}

function combinations(size: number, length: number): number[][] {
  if (length === 0) return [[]];
  return combinations(size, length - 1).flatMap((rest) =>
    Array.from({ length: size }, (_, word) => [...rest, word]),
  );
}

const outcome = (seed: string, query: string) =>
  JSON.stringify(runMongo(seed, query));

describe("casebase mongo", () => {
  for (const file of readdirSync(dir)) {
    it(`${file}: skema valid dan kunci jawaban menghasilkan dokumen`, () => {
      const body = caseBodySchema.parse(
        JSON.parse(readFileSync(join(dir, file), "utf8")),
      );
      expect(body.course).toBe("mongo");
      expect(body.kesimpulan, "belum punya kesimpulan").toBeTruthy();
      for (const node of body.nodes) {
        if (node.type === "chest") continue;
        expect(node.bukti, `${node.key} belum punya bukti`).toBeTruthy();
        expect(node.cerita, `${node.key} belum punya cerita`).toBeTruthy();
        expect(
          node.pelajaran,
          `${node.key} belum punya pelajaran`,
        ).toBeTruthy();
        const questions = body.questions.filter((q) => q.node === node.key);
        if (node.type === "mission") {
          expect(questions.length).toBeGreaterThanOrEqual(3);
          expect(questions.length).toBeLessThanOrEqual(4);
          expect(questions[0]?.type).not.toBe("write");
          expect(questions.at(-1)?.type).toBe("write");
          expect(node.contoh, `${node.key} belum punya contoh`).toBeTruthy();
        }
        if (!node.contoh) continue;
        const query = exampleQuery(node.contoh.bagian);
        for (const question of questions) {
          if (question.type !== "write") continue;
          expect(
            tokenDistance(query, question.answer),
            `${node.key}: contoh terlalu mirip kunci`,
          ).toBeGreaterThanOrEqual(3);
        }
        const output = runMongo(body.seed, query);
        expect(output.ok, `${node.key}: contoh gagal`).toBe(true);
        if (node.contoh.hasil && output.ok) {
          expect(output.columns).toEqual(node.contoh.hasil.columns);
          expect(output.rows).toEqual(node.contoh.hasil.rows);
        }
      }
      for (const question of body.questions) {
        if (question.type === "susun") {
          expect(question.pieces).not.toEqual(question.answer);
        }
        if (question.type === "lengkapi") {
          const filled = fillTemplate(
            question.template,
            question.bank,
            question.answer,
          );
          expect(runMongo(body.seed, filled).ok, filled).toBe(true);
          const want = outcome(body.seed, filled);
          for (const fill of combinations(
            question.bank.length,
            question.answer.length,
          )) {
            if (fill.every((word, blank) => word === question.answer[blank]))
              continue;
            const other = fillTemplate(question.template, question.bank, fill);
            expect(
              outcome(body.seed, other),
              `${question.node}: isian lain juga benar: ${other}`,
            ).not.toBe(want);
          }
        }
        if (question.type !== "write") continue;
        const result = runMongo(body.seed, question.answer);
        expect(result.ok && result.rows.length > 0, question.answer).toBe(true);
        expect(
          judgeMongoWrite(question, body.seed, question.answer).correct,
        ).toBe(true);
      }
    });
  }
});
