import type { CaseWriteQuestion } from "@/features/course/schemas";
import {
  parseCommands,
  REDIS_COMMANDS,
  runCommands,
  seededDb,
} from "./engine/redis";
import type { Token } from "./highlight";
import { containsKeyword } from "./judge";

export type Verdict = { correct: boolean; message: string };

const CORRECT = "Benar. Buktinya cocok.";

function commandNames(text: string) {
  return parseCommands(text).map(({ args }) => args[0].toUpperCase());
}

/**
 * Menjalankan seed, perintah, lalu pemeriksa (bila ada). Yang dibandingkan adalah
 * balasan pemeriksa, atau balasan perintah terakhir jika soal tidak punya pemeriksa.
 */
function checkedOutput(
  seed: string,
  commands: string,
  pemeriksa: string | null,
): { ok: true; lines: string[] } | { ok: false; message: string } {
  const db = seededDb(seed);
  const run = runCommands(db, commands);
  if (!run.ok) return run;
  if (!pemeriksa) return { ok: true, lines: run.steps.at(-1)?.output ?? [] };
  const check = runCommands(db, pemeriksa, "Pemeriksa baris");
  if (!check.ok) return check;
  return { ok: true, lines: check.steps.flatMap((step) => step.output) };
}

/** Menilai soal tulis untuk kursus Redis. Urutannya sama dengan judgeWrite: perintah, kata wajib, galat, hasil. */
export function judgeRedisWrite(
  question: CaseWriteQuestion,
  seed: string,
  userText: string,
): Verdict {
  const text = userText.trim();
  if (!text)
    return { correct: false, message: "Tulis perintah dulu, detektif." };

  let names: string[];
  try {
    names = commandNames(text);
  } catch (error) {
    return { correct: false, message: (error as Error).message };
  }
  const allowed = question.boleh.map((b) => b.toUpperCase());
  for (const name of names) {
    if (!REDIS_COMMANDS.includes(name))
      return {
        correct: false,
        message: `Perintah ${name} tidak dikenal. Cek penulisannya.`,
      };
    if (!allowed.includes(name))
      return {
        correct: false,
        message: `Perintah ${name} belum dipakai di misi ini.`,
      };
  }

  for (const required of question.wajib) {
    if (!containsKeyword(text, required))
      return { correct: false, message: `Perintah belum memakai ${required}.` };
  }

  const user = checkedOutput(seed, text, question.pemeriksa);
  if (!user.ok) return { correct: false, message: user.message };
  const expected = checkedOutput(seed, question.answer, question.pemeriksa);
  if (!expected.ok) return { correct: false, message: expected.message };

  const same =
    user.lines.length === expected.lines.length &&
    user.lines.every((line, i) => line === expected.lines[i]);
  return same
    ? { correct: true, message: CORRECT }
    : { correct: false, message: "Hasilnya belum sesuai pertanyaan." };
}

const OPTIONS = ["EX", "PX", "NX", "XX", "KEEPTTL", "GT", "LT"];

/** Nama perintah dan pilihan yang dipakai kunci jawaban, tanpa kunci dan nilainya. Dijalankan di server. */
export function redisKeywords(answer: string): string[] {
  const found: string[] = [];
  for (const { args } of parseCommands(answer)) {
    const [name, ...rest] = args.map((arg) => arg.toUpperCase());
    if (!found.includes(name)) found.push(name);
    for (const arg of rest)
      if (OPTIONS.includes(arg) && !found.includes(arg)) found.push(arg);
  }
  return found;
}

/** Tombol kata kunci di editor Redis: perintah soal, lalu nama kunci yang ada di seed. */
export function redisChips(keywords: string[], keys: string[]): string[] {
  return [...new Set([...keywords, ...keys])];
}

const COMMAND_SET = new Set([...REDIS_COMMANDS, ...OPTIONS]);

/** Penyorot untuk perintah Redis: nama perintah tebal, teks berkutip dan angka diberi warna. */
export function highlightRedis(code: string): Token[][] {
  return code.split("\n").map((line) => {
    const tokens: Token[] = [];
    const pattern = /("[^"]*"?|'[^']*'?|\b-?\d+\b|[A-Za-z_][\w:*?.-]*|\s+|.)/g;
    let first = true;
    for (const [text] of line.matchAll(pattern)) {
      let color = "#1E1B3A";
      let weight = "500";
      if (/^["']/.test(text)) color = "#0E7490";
      else if (/^-?\d+$/.test(text)) color = "#7C3AED";
      else if (/^\s+$/.test(text)) {
        // spasi tidak mengubah status kata pertama
      } else if (
        COMMAND_SET.has(text.toUpperCase()) &&
        (first || OPTIONS.includes(text.toUpperCase()))
      ) {
        color = "#4F46E5";
        weight = "700";
      }
      if (!/^\s+$/.test(text)) first = false;
      const last = tokens[tokens.length - 1];
      if (last && last.c === color && last.w === weight) last.t += text;
      else tokens.push({ t: text, c: color, w: weight });
    }
    return tokens;
  });
}
