import type { CaseWriteQuestion } from "@/features/course/schemas";
import { runRedis, seedKeys, seedSchema } from "./engine/redis";
import { type RunOutcome, runSql } from "./engine/run-sql";
import { highlight, type Token } from "./highlight";
import { type Runner, judgeWrite, type Verdict } from "./judge";
import {
  answerKeywords,
  keywordChips,
  parseTables,
  type Table,
} from "./keywords";
import {
  highlightRedis,
  judgeRedisWrite,
  redisChips,
  redisKeywords,
} from "./redis-judge";

/** Semua yang berbeda antar kursus di layar misi dan di penilaian. Kursus baru cukup menambah satu entri. */
export type MissionEngine = {
  run: (seed: string, code: string) => Promise<RunOutcome>;
  schema: (seed: string) => Table[];
  schemaHint: string;
  placeholder: string;
  chips: (keywords: string[], seed: string) => string[];
  highlight: (code: string) => Token[][];
  keywords: (answer: string) => string[];
  judge: (
    question: CaseWriteQuestion,
    seed: string,
    query: string,
    runSandbox: Runner,
  ) => Verdict | Promise<Verdict>;
};

const sql: MissionEngine = {
  run: runSql,
  schema: parseTables,
  schemaHint: "Tabel dan kolom yang bisa dipakai di kasus ini.",
  placeholder: "Tulis query di sini",
  chips: (keywords, seed) => keywordChips(keywords, parseTables(seed)),
  highlight,
  keywords: answerKeywords,
  judge: judgeWrite,
};

const redis: MissionEngine = {
  run: runRedis,
  schema: seedSchema,
  schemaHint:
    "Kunci yang tersimpan di kasus ini, dengan jenis dan sisa masa berlakunya.",
  placeholder: "Tulis perintah di sini",
  chips: (keywords, seed) => redisChips(keywords, seedKeys(seed)),
  highlight: highlightRedis,
  keywords: redisKeywords,
  judge: (question, seed, query) => judgeRedisWrite(question, seed, query),
};

const ENGINES: Record<string, MissionEngine> = { sql, redis };

export function engineFor(course: string): MissionEngine {
  return ENGINES[course] ?? sql;
}
