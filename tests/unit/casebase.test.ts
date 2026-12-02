import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { describe, expect, it } from "vitest";
import { caseBodySchema } from "@/features/course/schemas";
import { exampleQuery, fillTemplate } from "@/features/mission/fill";

const root = join(process.cwd(), "casebase");
// Satu folder per kursus. Kursus dengan mesin sendiri punya tes kasusnya sendiri.
const OWN_ENGINE = ["redis", "mongo"];
const files = readdirSync(root, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && !OWN_ENGINE.includes(entry.name))
  .flatMap((entry) =>
    readdirSync(join(root, entry.name)).map((file) => join(entry.name, file)),
  );
const SQL = await initSqlJs();
const tokens = (query: string) =>
  query.toLowerCase().match(/[a-z_0-9.]+|'[^']*'|[^\s\w;]/g) ?? [];

// Jarak edit per token. Contoh yang hanya beda satu dua token dari kunci sama saja membocorkan jawaban.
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

// Hasil akhir plus isi semua tabel, supaya query yang mengubah data juga bisa dibandingkan.
function stateAfter(seed: string, query: string) {
  const db = new SQL.Database();
  try {
    db.exec(seed);
    const output = db.exec(query).at(-1) ?? null;
    const tables =
      db.exec("SELECT name, sql FROM sqlite_master ORDER BY name")[0]?.values ??
      [];
    const dump = tables.map(([name, sql]) => [
      sql,
      db.exec(`SELECT * FROM "${name}"`)[0]?.values ?? [],
    ]);
    return JSON.stringify({ output, dump });
  } catch {
    return null;
  } finally {
    db.close();
  }
}

function combinations(size: number, length: number): number[][] {
  if (length === 0) return [[]];
  return combinations(size, length - 1).flatMap((rest) =>
    Array.from({ length: size }, (_, word) => [...rest, word]),
  );
}

function runOnSeed(seed: string, query: string) {
  const db = new SQL.Database();
  try {
    db.exec(seed);
    return db.exec(query).at(-1);
  } finally {
    db.close();
  }
}

describe("casebase", () => {
  for (const file of files) {
    it(`${file}: skema valid dan kunci jawaban menghasilkan baris`, () => {
      const body = caseBodySchema.parse(
        JSON.parse(readFileSync(join(root, file), "utf8")),
      );
      expect(body.kesimpulan, "belum punya kesimpulan").toBeTruthy();
      for (const node of body.nodes) {
        if (node.type === "chest") continue;
        expect(node.bukti, `${node.key} belum punya bukti`).toBeTruthy();
        expect(node.cerita, `${node.key} belum punya cerita`).toBeTruthy();
        expect(
          node.pelajaran,
          `${node.key} belum punya pelajaran`,
        ).toBeTruthy();
      }
      for (const node of body.nodes) {
        if (node.type === "chest") continue;
        const questions = body.questions.filter((q) => q.node === node.key);
        if (node.type === "mission") {
          expect(
            questions.length,
            `${node.key}: 3-4 soal`,
          ).toBeGreaterThanOrEqual(3);
          expect(questions.length, `${node.key}: 3-4 soal`).toBeLessThanOrEqual(
            4,
          );
          expect(
            questions[0]?.type,
            `${node.key}: soal pertama bukan write`,
          ).not.toBe("write");
          expect(
            questions.at(-1)?.type,
            `${node.key}: soal terakhir write`,
          ).toBe("write");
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
        const output = runOnSeed(body.seed, query);
        if (node.contoh.hasil) {
          expect(output?.columns, `${node.key}: kolom contoh`).toEqual(
            node.contoh.hasil.columns,
          );
          expect(output?.values, `${node.key}: baris contoh`).toEqual(
            node.contoh.hasil.rows,
          );
        }
      }
      for (const question of body.questions) {
        if (question.type === "susun") {
          expect(
            question.pieces,
            `${question.node}: potongan susun sudah urut`,
          ).not.toEqual(question.answer);
        }
        if (question.type === "lengkapi") {
          const filled = fillTemplate(
            question.template,
            question.bank,
            question.answer,
          );
          expect(() => runOnSeed(body.seed, filled), filled).not.toThrow();
          const want = stateAfter(body.seed, filled);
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
        const db = new SQL.Database();
        db.exec(body.seed);
        const probe = question.pemeriksa ?? question.answer;
        if (question.pemeriksa) db.exec(question.answer);
        expect(db.exec(probe)[0]?.values.length).toBeGreaterThan(0);
        db.close();
      }
    });
  }
});
