import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { caseBodySchema } from "@/features/course/schemas";
import {
  executeRedis,
  RedisDb,
  runCommands,
  seededDb,
} from "@/features/mission/engine/redis";
import { exampleQuery, fillTemplate } from "@/features/mission/fill";
import { judgeRedisWrite } from "@/features/mission/redis-judge";

const dir = join(process.cwd(), "casebase", "redis");

// Balasan terakhir plus isi semua kunci, supaya isian lengkapi yang lain bisa dibandingkan.
function stateAfter(seed: string, commands: string) {
  const db = seededDb(seed);
  const result = runCommands(db, commands);
  if (!result.ok) return null;
  const dump = db.keys().map((key) => [key, db.entry(key)]);
  return JSON.stringify({ last: result.steps.at(-1)?.output, dump });
}

function combinations(size: number, length: number): number[][] {
  if (length === 0) return [[]];
  return combinations(size, length - 1).flatMap((rest) =>
    Array.from({ length: size }, (_, word) => [...rest, word]),
  );
}

describe("casebase redis", () => {
  for (const file of readdirSync(dir)) {
    it(`${file}: skema, contoh, dan kunci jawaban jalan di peniru`, () => {
      const body = caseBodySchema.parse(
        JSON.parse(readFileSync(join(dir, file), "utf8")),
      );
      expect(body.course).toBe("redis");
      expect(body.kesimpulan).toBeTruthy();
      expect(() => seededDb(body.seed)).not.toThrow();
      expect(body.nodes.map((node) => node.type)).toEqual([
        "mission",
        "mission",
        "mission",
        "chest",
        "mission",
        "boss",
      ]);

      for (const node of body.nodes) {
        if (node.type === "chest") continue;
        expect(node.bukti, `${node.key} bukti`).toBeTruthy();
        expect(node.cerita, `${node.key} cerita`).toBeTruthy();
        expect(node.pelajaran, `${node.key} pelajaran`).toBeTruthy();
        const questions = body.questions.filter((q) => q.node === node.key);
        expect(questions.at(-1)?.type, `${node.key}: soal terakhir write`).toBe(
          "write",
        );
        if (node.type !== "mission") continue;
        expect(questions.length).toBeGreaterThanOrEqual(3);
        expect(questions.length).toBeLessThanOrEqual(4);
        expect(questions[0]?.type).not.toBe("write");
        expect(node.contoh, `${node.key} contoh`).toBeTruthy();
        if (!node.contoh) continue;
        const query = exampleQuery(node.contoh.bagian);
        for (const question of questions) {
          if (question.type === "write")
            expect(query, `${node.key}: contoh sama dengan kunci`).not.toBe(
              question.answer,
            );
        }
        const output = executeRedis(body.seed, query);
        expect(output.ok, `${node.key}: contoh jalan`).toBe(true);
        if (output.ok && node.contoh.hasil) {
          expect(output.columns).toEqual(node.contoh.hasil.columns);
          expect(output.rows).toEqual(node.contoh.hasil.rows);
        }
      }

      for (const question of body.questions) {
        if (question.type === "susun") {
          expect(question.pieces).not.toEqual(question.answer);
          const db = seededDb(body.seed);
          expect(runCommands(db, question.answer.join(" ")).ok).toBe(true);
        }
        if (question.type === "lengkapi") {
          const filled = fillTemplate(
            question.template,
            question.bank,
            question.answer,
          );
          const want = stateAfter(body.seed, filled);
          expect(want, filled).not.toBeNull();
          for (const fill of combinations(
            question.bank.length,
            question.answer.length,
          )) {
            if (fill.every((word, blank) => word === question.answer[blank]))
              continue;
            const other = fillTemplate(question.template, question.bank, fill);
            expect(
              stateAfter(body.seed, other),
              `${question.node}: isian lain juga benar: ${other}`,
            ).not.toBe(want);
          }
        }
        if (question.type !== "write") continue;
        expect(
          judgeRedisWrite(question, body.seed, question.answer),
          `${question.node}: kunci jawaban lolos penilaian`,
        ).toEqual({ correct: true, message: "Benar. Buktinya cocok." });
        const run = executeRedis(body.seed, question.answer);
        expect(run.ok && run.rows.length > 0).toBe(true);
      }
    });
  }

  it("kasus 01: jawaban yang keliru ditolak", () => {
    const body = caseBodySchema.parse(
      JSON.parse(
        readFileSync(join(dir, "01-pesan-yang-menghilang.json"), "utf8"),
      ),
    );
    const write = (node: string) => {
      const question = body.questions.find(
        (q) => q.node === node && q.type === "write",
      );
      if (question?.type !== "write") throw new Error(node);
      return (text: string) => judgeRedisWrite(question, body.seed, text);
    };
    expect(write("n1")("GET laporan:3").correct).toBe(false);
    expect(write("n2")("KEYS *").correct).toBe(false);
    expect(write("n2")("KEYS laporan:?").correct).toBe(true);
    expect(write("n3")("EXPIRE laporan:5 3600").correct).toBe(false);
    expect(write("n3")("EXPIRE laporan:5 86400\nTTL laporan:5").correct).toBe(
      true,
    );
    expect(write("n5")("INCR log:ubah:sari").correct).toBe(false);
    expect(
      write("n6")("MGET log:ubah:wulan log:ubah:sari log:ubah:dodi").correct,
    ).toBe(false);
    // Laporan 2 dan 4 sudah hilang sejak awal: itulah pesan yang menghilang.
    const db = new RedisDb();
    runCommands(db, body.seed);
    expect(db.keys().filter((key) => key.startsWith("laporan:"))).toEqual([
      "laporan:1",
      "laporan:3",
      "laporan:5",
      "laporan:6",
    ]);
  });
});
