// Mesin query MongoDB latihan: seed berupa insertMany, query dijalankan di memori, hasilnya
// diratakan jadi tabel supaya bisa dibandingkan dan ditampilkan seperti hasil SQL.
import {
  aggregate,
  count,
  type Doc,
  getPath,
  matches,
  project,
  sortDocs,
} from "./evaluate";
import {
  type Call,
  MongoError,
  MongoRegex,
  parseStatements,
  type Statement,
  type Value,
} from "./parse";

export type RunOutcome =
  | { ok: true; columns: string[]; rows: unknown[][] }
  | { ok: false; message: string };

export const READ_METHODS = [
  "find",
  "findOne",
  "countDocuments",
  "distinct",
  "aggregate",
];
const WRITE_METHODS = ["insertOne", "insertMany"];
const CURSOR_METHODS = ["sort", "limit", "skip", "count", "pretty", "toArray"];
const MAX_ROWS = 500;

type Collections = Map<string, Doc[]>;

const isDoc = (value: Value): value is Doc =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  !(value instanceof MongoRegex);

function collectionOf(collections: Collections, name: string) {
  const docs = collections.get(name);
  if (!docs) {
    const names = [...collections.keys()].join(", ");
    throw new MongoError(
      `Koleksi ${name} tidak ada di kasus ini. Koleksi yang ada: ${names}.`,
    );
  }
  return docs;
}

function insert(collections: Collections, statement: Statement) {
  const [call] = statement.calls as [Call];
  const arg = call.args[0];
  const docs =
    call.method === "insertMany"
      ? Array.isArray(arg)
        ? arg
        : null
      : arg === undefined
        ? null
        : [arg];
  if (!docs || !docs.every(isDoc)) {
    throw new MongoError(
      call.method === "insertMany"
        ? 'insertMany butuh array dokumen, misalnya insertMany([{ nama: "A" }]).'
        : 'insertOne butuh satu dokumen, misalnya insertOne({ nama: "A" }).',
    );
  }
  const target = collections.get(statement.collection) ?? [];
  target.push(...docs);
  collections.set(statement.collection, target);
}

type Output = { docs: Doc[] } | { scalar: Value; column: string };

function read(collections: Collections, statement: Statement): Output {
  const [first, ...rest] = statement.calls as [Call, ...Call[]];
  const source = collectionOf(collections, statement.collection);
  const [a, b] = first.args;

  if (first.method === "countDocuments") {
    if (rest.length)
      throw new MongoError(
        "countDocuments() tidak bisa disambung metode lain.",
      );
    return {
      scalar: source.filter((doc) => matches(doc, a ?? {})).length,
      column: "hasil",
    };
  }
  if (first.method === "distinct") {
    if (typeof a !== "string") {
      throw new MongoError(
        'distinct butuh nama field, misalnya distinct("kota").',
      );
    }
    if (rest.length)
      throw new MongoError("distinct() tidak bisa disambung metode lain.");
    const seen: Value[] = [];
    for (const doc of source.filter((d) => matches(d, b ?? {}))) {
      const value = getPath(doc, a);
      for (const item of Array.isArray(value) ? value : [value]) {
        if (item === undefined) continue;
        if (!seen.some((s) => JSON.stringify(s) === JSON.stringify(item)))
          seen.push(item);
      }
    }
    return { docs: seen.map((value) => ({ [a]: value })) };
  }
  if (first.method === "aggregate") {
    if (rest.length)
      throw new MongoError(
        "aggregate() tidak bisa disambung metode lain. Pakai tahap $sort atau $limit di dalam pipeline.",
      );
    return { docs: aggregate(source, a ?? [], collections) };
  }

  // find dan findOne
  let docs = source.filter((doc) => matches(doc, a ?? {}));
  if (first.method === "findOne") {
    if (rest.length)
      throw new MongoError("findOne() tidak bisa disambung metode lain.");
    return { docs: project(docs.slice(0, 1), b) };
  }
  let sortSpec: Value | undefined;
  let skip = 0;
  let limit = 0;
  for (const call of rest) {
    if (!CURSOR_METHODS.includes(call.method)) {
      throw new MongoError(
        `Metode ${call.method}() tidak bisa disambung setelah find().`,
      );
    }
    if (call.method === "sort") sortSpec = call.args[0];
    if (call.method === "skip") skip = count(call.args[0], "skip");
    if (call.method === "limit") limit = count(call.args[0], "limit");
    if (call.method === "count")
      return { scalar: docs.length, column: "hasil" };
  }
  if (sortSpec !== undefined) docs = sortDocs(docs, sortSpec);
  docs = docs.slice(skip, limit ? skip + limit : undefined);
  return { docs: project(docs, b) };
}

function execute(
  collections: Collections,
  statement: Statement,
): Output | null {
  const [first] = statement.calls as [Call];
  if (WRITE_METHODS.includes(first.method)) {
    if (statement.calls.length > 1)
      throw new MongoError(
        `${first.method}() tidak bisa disambung metode lain.`,
      );
    insert(collections, statement);
    return null;
  }
  if (READ_METHODS.includes(first.method)) return read(collections, statement);
  if (CURSOR_METHODS.includes(first.method)) {
    throw new MongoError(
      `${first.method}() disambung setelah find(), misalnya db.${statement.collection}.find().${first.method}(...).`,
    );
  }
  throw new MongoError(
    `Metode ${first.method}() belum didukung di mesin latihan ini.`,
  );
}

function buildSeed(seed: string): Collections {
  const collections: Collections = new Map();
  for (const statement of parseStatements(seed)) {
    if (!WRITE_METHODS.includes(statement.calls[0]?.method ?? "")) {
      throw new MongoError(
        "Seed hanya boleh berisi insertOne atau insertMany.",
      );
    }
    execute(collections, statement);
  }
  return collections;
}

/* ---------- dokumen ke tabel ---------- */

// Array dan objek ditulis seperti di mongosh: ["asuransi", "rapuh"], { kota: "Bandung" }.
function literal(value: Value): string {
  if (value instanceof MongoRegex) return `/${value.source}/${value.flags}`;
  if (Array.isArray(value)) return `[${value.map(literal).join(", ")}]`;
  if (isDoc(value)) {
    const parts = Object.entries(value).map(([k, v]) => `${k}: ${literal(v)}`);
    return parts.length ? `{ ${parts.join(", ")} }` : "{}";
  }
  return JSON.stringify(value);
}

function show(value: Value): unknown {
  if (value === null || typeof value === "number" || typeof value === "string")
    return value;
  if (typeof value === "boolean") return String(value);
  return literal(value);
}

// Objek bersarang diratakan jadi kolom bertitik (penerima.kota). Array ditampilkan sebagai teks.
function flatten(doc: Doc, prefix = "", out: [string, Value][] = []) {
  for (const [key, value] of Object.entries(doc)) {
    const name = prefix ? `${prefix}.${key}` : key;
    if (isDoc(value) && Object.keys(value).length > 0)
      flatten(value, name, out);
    else out.push([name, value]);
  }
  return out;
}

export function toTable(docs: Doc[]) {
  const columns: string[] = [];
  const flat = docs.map((doc) => new Map(flatten(doc)));
  for (const row of flat)
    for (const key of row.keys()) if (!columns.includes(key)) columns.push(key);
  return {
    columns,
    rows: flat.map((row) =>
      columns.map((col) => (row.has(col) ? show(row.get(col) as Value) : null)),
    ),
  };
}

/** Menjalankan seed lalu query di koleksi baru. Hasil statement terakhir yang dikembalikan. */
export function runMongo(seed: string, query: string): RunOutcome {
  try {
    const collections = buildSeed(seed);
    let last: Output | null = null;
    for (const statement of parseStatements(query))
      last = execute(collections, statement);
    if (!last) return { ok: true, columns: [], rows: [] };
    if ("scalar" in last)
      return { ok: true, columns: [last.column], rows: [[show(last.scalar)]] };
    const table = toTable(last.docs);
    return {
      ok: true,
      columns: table.columns,
      rows: table.rows.slice(0, MAX_ROWS),
    };
  } catch (error) {
    if (error instanceof MongoError)
      return { ok: false, message: error.message };
    if (error instanceof RangeError)
      return { ok: false, message: "Query terlalu dalam atau terlalu besar." };
    return { ok: false, message: "Query gagal. Cek tulisanmu." };
  }
}

/** Metode utama tiap statement, untuk dicocokkan dengan daftar `boleh` di soal. */
export function mongoCommands(query: string): string[] {
  return parseStatements(query).map((s) => (s.calls[0] as Call).method);
}

export type Collection = {
  name: string;
  columns: { name: string; type: string }[];
};

function typeName(value: Value): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (typeof value === "number") return "angka";
  if (typeof value === "string") return "teks";
  if (typeof value === "boolean") return "boolean";
  return "objek";
}

/** Koleksi dan field di seed, dengan field bersarang ditulis bertitik. Bentuknya sama dengan parseTables. */
export function parseCollections(seed: string): Collection[] {
  try {
    return [...buildSeed(seed)].map(([name, docs]) => {
      const columns = new Map<string, string>();
      for (const doc of docs) {
        for (const [key, value] of flatten(doc)) {
          if (!columns.has(key)) columns.set(key, typeName(value));
        }
      }
      return {
        name,
        columns: [...columns].map(([column, type]) => ({ name: column, type })),
      };
    });
  } catch {
    return [];
  }
}
