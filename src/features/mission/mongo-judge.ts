import type { CaseWriteQuestion } from "@/features/course/schemas";
import { MongoError } from "./engine/mongo/parse";
import { mongoCommands, runMongo } from "./engine/mongo/run-mongo";
import { compareTables, type Verdict } from "./judge";

const CORRECT = "Benar. Buktinya cocok.";

function pattern(word: string) {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return /^[\w$]/.test(word)
    ? new RegExp(`(?<![\\w$])${escaped}(?![\\w$])`)
    : new RegExp(escaped);
}

/** Kata wajib seperti $gt, sort, atau penerima.kota, tanpa ikut mencocokkan isi teks. */
export function containsMongoKeyword(query: string, keyword: string) {
  // Teks di posisi kunci ("penerima.kota": ...) tetap dihitung, teks nilai tidak.
  const code = query.replace(
    /("[^"]*"|'[^']*')(\s*:)?/g,
    (_, text: string, colon?: string) =>
      colon ? `${text.slice(1, -1)}${colon}` : '""',
  );
  return pattern(keyword).test(code);
}

/** Urutan hasil hanya dinilai jika kunci jawaban memakai sort() atau $sort. */
export function isOrdered(answer: string) {
  return /\.sort\s*\(|\$sort\b/.test(answer);
}

/**
 * Menilai soal tulis query MongoDB. Urutan pemeriksaan sama dengan judgeWrite:
 * metode yang diizinkan, kata wajib, galat, lalu hasil.
 */
export function judgeMongoWrite(
  question: CaseWriteQuestion,
  seed: string,
  userQuery: string,
): Verdict {
  const query = userQuery.trim();
  if (!query) return { correct: false, message: "Tulis query dulu, detektif." };

  let commands: string[];
  try {
    commands = mongoCommands(query);
  } catch (error) {
    return {
      correct: false,
      message:
        error instanceof MongoError ? error.message : "Query gagal dibaca.",
    };
  }
  const allowed = question.boleh.map((b) => b.toLowerCase());
  const blocked = commands.find((c) => !allowed.includes(c.toLowerCase()));
  if (blocked) {
    return {
      correct: false,
      message: `Metode ${blocked}() belum dipakai di misi ini.`,
    };
  }

  for (const required of question.wajib) {
    if (!containsMongoKeyword(query, required)) {
      return { correct: false, message: `Query belum memakai ${required}.` };
    }
  }

  const user = runMongo(seed, query);
  if (!user.ok) return { correct: false, message: user.message };
  const expected = runMongo(seed, question.answer);
  if (!expected.ok) return { correct: false, message: expected.message };

  return compareTables(
    user,
    expected,
    question.aturanKolom,
    isOrdered(question.answer),
  )
    ? { correct: true, message: CORRECT }
    : { correct: false, message: "Hasilnya belum sesuai pertanyaan." };
}

// Urutan di sini adalah urutan tombol di editor.
const KOSAKATA = [
  "db",
  "find",
  "findOne",
  "countDocuments",
  "distinct",
  "aggregate",
  "sort",
  "skip",
  "limit",
  "$match",
  "$group",
  "$project",
  "$unwind",
  "$lookup",
  "$sort",
  "$limit",
  "$count",
  "$sum",
  "$avg",
  "$min",
  "$max",
  "$push",
  "$eq",
  "$ne",
  "$gt",
  "$gte",
  "$lt",
  "$lte",
  "$in",
  "$nin",
  "$and",
  "$or",
  "$exists",
  "$regex",
  "$size",
  "$elemMatch",
  "_id",
  "{",
  "}",
  "[",
  "]",
  "(",
  ")",
  ":",
  ".",
  "1",
  "-1",
  "0",
];

/**
 * Kata kunci yang dipakai kunci jawaban MongoDB, tanpa nilai teks dan urutannya.
 * Pengganti answerKeywords untuk kursus mongo. Angka hanya 1, -1, dan 0 (arah urutan dan proyeksi).
 */
export function mongoKeywords(answer: string) {
  const code = answer.replace(/"[^"]*"|'[^']*'/g, " ");
  const found = new Set<string>();
  for (const word of KOSAKATA) {
    if (/^-?\d$/.test(word)) {
      if (new RegExp(`(?<![\\w.-])${word}(?![\\w.])`).test(code))
        found.add(word);
    } else if (pattern(word).test(code)) found.add(word);
  }
  return KOSAKATA.filter((word) => found.has(word));
}
