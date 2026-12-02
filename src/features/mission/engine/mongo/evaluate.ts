// Penilai filter, proyeksi, urutan, dan pipeline agregasi untuk subset MongoDB yang dipakai kursus.
import { MongoError, MongoRegex, type Value } from "./parse";

export type Doc = { [key: string]: Value };

/** Batas dokumen antara, supaya $unwind atau $lookup tidak meledakkan memori. */
export const MAX_DOCS = 5000;

const isPlainObject = (value: unknown): value is Doc =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  !(value instanceof MongoRegex);

const isOperatorObject = (value: unknown): value is Doc =>
  isPlainObject(value) &&
  Object.keys(value).length > 0 &&
  Object.keys(value).every((key) => key.startsWith("$"));

// Regex dari pemain dibatasi supaya tidak bisa membuat backtracking yang sangat lambat.
function toRegExp(source: string, flags: string): RegExp {
  if (source.length > 60) throw new MongoError("Regex terlalu panjang.");
  if (/\)[*+?{]|\\\d/.test(source)) {
    throw new MongoError(
      "Regex dengan grup berulang belum didukung di mesin latihan ini.",
    );
  }
  if ((source.match(/[*+{]/g) ?? []).length > 4) {
    throw new MongoError(
      "Regex terlalu rumit. Pakai pola yang lebih sederhana.",
    );
  }
  if (/[^imsx]/.test(flags)) {
    throw new MongoError(
      `Opsi regex "${flags}" tidak dikenal. Pakai i untuk abaikan huruf besar.`,
    );
  }
  try {
    return new RegExp(source, flags.replace("x", ""));
  } catch {
    throw new MongoError(`Regex /${source}/ tidak valid.`);
  }
}

/* ---------- jalur field ---------- */

/** Semua nilai di jalur bertitik. Array dilewati seperti MongoDB: a.b mengambil b dari tiap elemen. */
function resolve(value: Value | undefined, parts: string[]): Value[] {
  if (value === undefined) return [];
  if (parts.length === 0) return [value];
  const [head, ...rest] = parts as [string, ...string[]];
  if (Array.isArray(value)) {
    if (/^\d+$/.test(head)) return resolve(value[Number(head)], rest);
    return value.flatMap((item) =>
      isPlainObject(item) ? resolve(item[head], rest) : [],
    );
  }
  if (isPlainObject(value)) return resolve(value[head], rest);
  return [];
}

export function getPath(doc: Doc, path: string): Value | undefined {
  let current: Value | undefined = doc;
  for (const part of path.split(".")) {
    if (Array.isArray(current) && /^\d+$/.test(part))
      current = current[Number(part)];
    else if (isPlainObject(current)) current = current[part];
    else return undefined;
  }
  return current;
}

function setPath(doc: Doc, path: string, value: Value) {
  const parts = path.split(".");
  let current = doc;
  for (const part of parts.slice(0, -1)) {
    const next = current[part];
    if (!isPlainObject(next)) current[part] = {};
    current = current[part] as Doc;
  }
  current[parts.at(-1) as string] = value;
}

function unsetPath(doc: Doc, path: string) {
  const parts = path.split(".");
  let current: Value | undefined = doc;
  for (const part of parts.slice(0, -1)) {
    current = isPlainObject(current) ? current[part] : undefined;
  }
  if (isPlainObject(current)) delete current[parts.at(-1) as string];
}

const clone = <T extends Value>(value: T): T => {
  if (Array.isArray(value)) return value.map(clone) as T;
  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, clone(v)]),
    ) as T;
  }
  return value;
};

/* ---------- perbandingan ---------- */

// Urutan tipe mengikuti BSON: null < angka < teks < objek < array < boolean.
function typeRank(value: Value | undefined) {
  if (value === undefined || value === null) return 0;
  if (typeof value === "number") return 1;
  if (typeof value === "string") return 2;
  if (Array.isArray(value)) return 4;
  if (isPlainObject(value)) return 3;
  if (typeof value === "boolean") return 5;
  return 6;
}

export function compareValues(
  a: Value | undefined,
  b: Value | undefined,
): number {
  const ra = typeRank(a);
  const rb = typeRank(b);
  if (ra !== rb) return ra - rb;
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "string" && typeof b === "string")
    return a < b ? -1 : a > b ? 1 : 0;
  if (typeof a === "boolean" && typeof b === "boolean")
    return Number(a) - Number(b);
  return JSON.stringify(a) < JSON.stringify(b)
    ? -1
    : JSON.stringify(a) > JSON.stringify(b)
      ? 1
      : 0;
}

function deepEqual(a: Value | undefined, b: Value | undefined): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => deepEqual(item, b[i]));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    return (
      ka.length === kb.length &&
      ka.every((k, i) => k === kb[i] && deepEqual(a[k], b[k]))
    );
  }
  return false;
}

/* ---------- filter ---------- */

// Nilai yang diuji: nilai di jalur, plus isi array bila nilainya array.
function candidates(doc: Doc, path: string): Value[] {
  const values = resolve(doc, path.split("."));
  return values.flatMap((value) =>
    Array.isArray(value) ? [value, ...value] : [value],
  );
}

function equalsCondition(values: Value[], cond: Value): boolean {
  if (cond instanceof MongoRegex) {
    const re = toRegExp(cond.source, cond.flags);
    return values.some((value) => typeof value === "string" && re.test(value));
  }
  if (cond === null && values.length === 0) return true;
  return values.some((value) => deepEqual(value, cond));
}

function sameKindCompare(
  values: Value[],
  cond: Value,
  test: (diff: number) => boolean,
) {
  return values.some(
    (value) =>
      typeRank(value) === typeRank(cond) &&
      !Array.isArray(value) &&
      test(compareValues(value, cond)),
  );
}

function matchOperators(doc: Doc, path: string, ops: Doc): boolean {
  const values = candidates(doc, path);
  const raw = resolve(doc, path.split("."));
  return Object.entries(ops).every(([op, arg]) => {
    switch (op) {
      case "$eq":
        return equalsCondition(values, arg);
      case "$ne":
        return !equalsCondition(values, arg);
      case "$gt":
        return sameKindCompare(values, arg, (d) => d > 0);
      case "$gte":
        return sameKindCompare(values, arg, (d) => d >= 0);
      case "$lt":
        return sameKindCompare(values, arg, (d) => d < 0);
      case "$lte":
        return sameKindCompare(values, arg, (d) => d <= 0);
      case "$in":
      case "$nin": {
        if (!Array.isArray(arg))
          throw new MongoError(
            `${op} butuh array, misalnya ${op}: ["Bandung", "Cimahi"].`,
          );
        const hit = arg.some((item) => equalsCondition(values, item));
        return op === "$in" ? hit : !hit;
      }
      case "$exists":
        return Boolean(arg) === raw.length > 0;
      case "$regex": {
        const options = typeof ops.$options === "string" ? ops.$options : "";
        const source = arg instanceof MongoRegex ? arg.source : arg;
        if (typeof source !== "string")
          throw new MongoError("$regex butuh pola teks.");
        return equalsCondition(
          values,
          new MongoRegex(
            source,
            options || (arg instanceof MongoRegex ? arg.flags : ""),
          ),
        );
      }
      case "$options":
        return true;
      case "$not":
        if (arg instanceof MongoRegex) return !equalsCondition(values, arg);
        if (!isOperatorObject(arg))
          throw new MongoError(
            "$not butuh operator, misalnya $not: { $gt: 5 }.",
          );
        return !matchOperators(doc, path, arg);
      case "$size":
        return raw.some(
          (value) => Array.isArray(value) && value.length === arg,
        );
      case "$all":
        if (!Array.isArray(arg)) throw new MongoError("$all butuh array.");
        return arg.every((item) => equalsCondition(values, item));
      case "$elemMatch":
        if (!isPlainObject(arg))
          throw new MongoError("$elemMatch butuh objek syarat.");
        return raw.some(
          (value) =>
            Array.isArray(value) &&
            value.some((item) =>
              isOperatorObject(arg)
                ? matchOperators({ v: item }, "v", arg)
                : isPlainObject(item) && matches(item, arg),
            ),
        );
      default:
        throw new MongoError(
          `Operator ${op} belum dikenal di mesin latihan ini.`,
        );
    }
  });
}

export function matches(doc: Doc, filter: Value): boolean {
  if (!isPlainObject(filter))
    throw new MongoError(
      'Filter harus berupa objek, misalnya { kota: "Bandung" }.',
    );
  return Object.entries(filter).every(([key, cond]) => {
    if (key === "$and" || key === "$or" || key === "$nor") {
      if (!Array.isArray(cond) || cond.length === 0) {
        throw new MongoError(
          `${key} butuh array berisi syarat, misalnya ${key}: [{ a: 1 }, { b: 2 }].`,
        );
      }
      const results = cond.map((sub) => matches(doc, sub));
      if (key === "$and") return results.every(Boolean);
      if (key === "$or") return results.some(Boolean);
      return !results.some(Boolean);
    }
    if (key.startsWith("$"))
      throw new MongoError(`Operator ${key} belum dikenal di posisi ini.`);
    if (isOperatorObject(cond)) return matchOperators(doc, key, cond);
    return equalsCondition(candidates(doc, key), cond);
  });
}

/* ---------- ekspresi agregasi ---------- */

function numberArg(value: Value | undefined, op: string): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "number")
    throw new MongoError(`${op} hanya bisa untuk angka.`);
  return value;
}

export function evalExpr(doc: Doc, expr: Value): Value {
  if (typeof expr === "string" && expr.startsWith("$")) {
    return getPath(doc, expr.slice(1)) ?? null;
  }
  if (Array.isArray(expr)) return expr.map((item) => evalExpr(doc, item));
  if (!isPlainObject(expr)) return expr;
  const keys = Object.keys(expr);
  if (keys.length === 1 && (keys[0] as string).startsWith("$")) {
    const op = keys[0] as string;
    const arg = expr[op] as Value;
    const list = () =>
      (Array.isArray(arg) ? arg : [arg]).map((item) => evalExpr(doc, item));
    switch (op) {
      case "$literal":
        return arg;
      case "$add":
      case "$sum": {
        const nums = list().map((v) => numberArg(v, op));
        return nums.some((n) => n === null)
          ? op === "$sum"
            ? nums.reduce<number>((s, n) => s + (n ?? 0), 0)
            : null
          : nums.reduce<number>((s, n) => s + (n as number), 0);
      }
      case "$multiply": {
        const nums = list().map((v) => numberArg(v, op));
        return nums.some((n) => n === null)
          ? null
          : nums.reduce<number>((s, n) => s * (n as number), 1);
      }
      case "$subtract":
      case "$divide": {
        const [a, b] = list().map((v) => numberArg(v, op));
        if (a === null || a === undefined || b === null || b === undefined)
          return null;
        if (op === "$divide" && b === 0)
          throw new MongoError("Tidak bisa membagi dengan nol.");
        return op === "$subtract" ? a - b : a / b;
      }
      case "$concat": {
        const parts = list();
        if (parts.some((p) => p === null)) return null;
        if (parts.some((p) => typeof p !== "string"))
          throw new MongoError("$concat hanya bisa menggabung teks.");
        return parts.join("");
      }
      case "$toUpper":
      case "$toLower": {
        const [text] = list();
        if (text === null || text === undefined) return "";
        return op === "$toUpper"
          ? String(text).toUpperCase()
          : String(text).toLowerCase();
      }
      case "$size": {
        const [items] = list();
        if (!Array.isArray(items)) throw new MongoError("$size butuh array.");
        return items.length;
      }
      default:
        throw new MongoError(
          `Operator ${op} belum dikenal di mesin latihan ini.`,
        );
    }
  }
  return Object.fromEntries(
    keys.map((key) => [key, evalExpr(doc, expr[key] as Value)]),
  );
}

/* ---------- proyeksi, urutan ---------- */

export function project(docs: Doc[], spec: Value | undefined): Doc[] {
  if (spec === undefined || spec === null) return docs;
  if (!isPlainObject(spec))
    throw new MongoError("Proyeksi harus berupa objek, misalnya { nama: 1 }.");
  const entries = Object.entries(spec);
  if (entries.length === 0) return docs;
  const flag = (v: Value) => v === 1 || v === true;
  const off = (v: Value) => v === 0 || v === false;
  const others = entries.filter(([key]) => key !== "_id");
  const including =
    others.some(([, v]) => !off(v)) ||
    (others.length === 0 && spec._id !== undefined && !off(spec._id));
  if (including && others.some(([, v]) => off(v))) {
    throw new MongoError(
      "Proyeksi tidak boleh mencampur 1 dan 0, kecuali untuk _id. Pilih: sebut kolom yang ditampilkan, atau yang disembunyikan.",
    );
  }
  const hideId = spec._id !== undefined && off(spec._id);
  return docs.map((doc) => {
    if (!including) {
      const out = clone(doc);
      for (const [key] of entries) unsetPath(out, key);
      return out;
    }
    const out: Doc = {};
    if (!hideId && doc._id !== undefined) out._id = doc._id;
    for (const [key, v] of others) {
      if (flag(v)) {
        const value = getPath(doc, key);
        if (value !== undefined) setPath(out, key, clone(value));
      } else setPath(out, key, evalExpr(doc, v));
    }
    if (!hideId && spec._id !== undefined && !flag(spec._id) && !off(spec._id))
      out._id = evalExpr(doc, spec._id);
    return out;
  });
}

export function sortDocs(docs: Doc[], spec: Value | undefined): Doc[] {
  if (!isPlainObject(spec) || Object.keys(spec).length === 0) {
    throw new MongoError(
      "sort butuh objek, misalnya sort({ waktu: 1 }). 1 naik, -1 turun.",
    );
  }
  const keys = Object.entries(spec).map(([key, dir]) => {
    if (dir !== 1 && dir !== -1)
      throw new MongoError(
        `Arah urutan untuk ${key} harus 1 (naik) atau -1 (turun).`,
      );
    return [key, dir] as const;
  });
  return docs
    .map((doc, index) => ({ doc, index }))
    .sort((a, b) => {
      for (const [key, dir] of keys) {
        const diff = compareValues(getPath(a.doc, key), getPath(b.doc, key));
        if (diff !== 0) return diff * dir;
      }
      return a.index - b.index;
    })
    .map(({ doc }) => doc);
}

export function count(value: Value | undefined, method: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new MongoError(
      `${method}() butuh angka bulat, misalnya ${method}(3).`,
    );
  }
  return value;
}

/* ---------- pipeline ---------- */

type Collections = Map<string, Doc[]>;

function accumulate(op: string, arg: Value, group: Doc[]): Value {
  const values = group.map((doc) => evalExpr(doc, arg));
  const present = values.filter((v) => v !== null && v !== undefined);
  switch (op) {
    case "$sum":
      return values.reduce<number>(
        (s, v) => s + (typeof v === "number" ? v : 0),
        0,
      );
    case "$avg": {
      const nums = values.filter((v): v is number => typeof v === "number");
      return nums.length ? nums.reduce((s, v) => s + v, 0) / nums.length : null;
    }
    case "$min":
    case "$max":
      if (!present.length) return null;
      return present.reduce((best, v) =>
        (
          op === "$min"
            ? compareValues(v, best) < 0
            : compareValues(v, best) > 0
        )
          ? v
          : best,
      );
    case "$first":
      return values[0] ?? null;
    case "$last":
      return values.at(-1) ?? null;
    case "$push":
      return values;
    case "$addToSet":
      return values.filter(
        (v, i) => values.findIndex((w) => deepEqual(v, w)) === i,
      );
    case "$count":
      return group.length;
    default:
      throw new MongoError(`Akumulator ${op} belum dikenal di $group.`);
  }
}

function groupStage(docs: Doc[], spec: Value): Doc[] {
  if (!isPlainObject(spec) || !("_id" in spec)) {
    throw new MongoError(
      '$group wajib punya _id, misalnya { _id: "$kota", total: { $sum: 1 } }.',
    );
  }
  const groups = new Map<string, { id: Value; docs: Doc[] }>();
  for (const doc of docs) {
    const id = evalExpr(doc, spec._id as Value);
    const key = JSON.stringify(id);
    const entry = groups.get(key) ?? { id, docs: [] };
    entry.docs.push(doc);
    groups.set(key, entry);
  }
  return [...groups.values()].map(({ id, docs: group }) => {
    const out: Doc = { _id: id };
    for (const [field, acc] of Object.entries(spec)) {
      if (field === "_id") continue;
      if (!isOperatorObject(acc) || Object.keys(acc).length !== 1) {
        throw new MongoError(
          `Field ${field} di $group butuh akumulator, misalnya { $sum: 1 }.`,
        );
      }
      const [op, arg] = Object.entries(acc)[0] as [string, Value];
      out[field] = accumulate(op, arg, group);
    }
    return out;
  });
}

function guard(docs: Doc[]) {
  if (docs.length > MAX_DOCS)
    throw new MongoError(
      "Hasil antaranya terlalu besar untuk mesin latihan ini.",
    );
  return docs;
}

export function aggregate(
  input: Doc[],
  pipeline: Value,
  collections: Collections,
): Doc[] {
  if (!Array.isArray(pipeline)) {
    throw new MongoError(
      "aggregate butuh array tahap, misalnya aggregate([{ $match: { ... } }]).",
    );
  }
  let docs = input;
  for (const stage of pipeline) {
    if (!isPlainObject(stage) || Object.keys(stage).length !== 1) {
      throw new MongoError(
        "Setiap tahap pipeline berisi satu operator, misalnya { $match: { ... } }.",
      );
    }
    const [name, spec] = Object.entries(stage)[0] as [string, Value];
    switch (name) {
      case "$match":
        docs = docs.filter((doc) => matches(doc, spec));
        break;
      case "$project":
        docs = project(docs, spec);
        break;
      case "$addFields":
      case "$set":
        if (!isPlainObject(spec)) throw new MongoError(`${name} butuh objek.`);
        docs = docs.map((doc) => {
          const out = clone(doc);
          for (const [key, expr] of Object.entries(spec))
            setPath(out, key, evalExpr(doc, expr));
          return out;
        });
        break;
      case "$group":
        docs = groupStage(docs, spec);
        break;
      case "$sort":
        docs = sortDocs(docs, spec);
        break;
      case "$limit":
        docs = docs.slice(0, count(spec, "$limit"));
        break;
      case "$skip":
        docs = docs.slice(count(spec, "$skip"));
        break;
      case "$count":
        if (typeof spec !== "string" || !spec)
          throw new MongoError(
            '$count butuh nama field, misalnya { $count: "total" }.',
          );
        docs = [{ [spec]: docs.length }];
        break;
      case "$unwind": {
        const path =
          typeof spec === "string"
            ? spec
            : isPlainObject(spec)
              ? spec.path
              : null;
        const keep =
          isPlainObject(spec) && spec.preserveNullAndEmptyArrays === true;
        if (typeof path !== "string" || !path.startsWith("$")) {
          throw new MongoError(
            '$unwind butuh jalur field berawalan $, misalnya { $unwind: "$label" }.',
          );
        }
        const field = path.slice(1);
        docs = guard(
          docs.flatMap((doc) => {
            const value = getPath(doc, field);
            if (!Array.isArray(value) || value.length === 0) {
              if (keep) return [doc];
              return Array.isArray(value) ||
                value === undefined ||
                value === null
                ? []
                : [doc];
            }
            return value.map((item) => {
              const out = clone(doc);
              setPath(out, field, clone(item));
              return out;
            });
          }),
        );
        break;
      }
      case "$lookup": {
        if (!isPlainObject(spec)) throw new MongoError("$lookup butuh objek.");
        const { from, localField, foreignField, as } = spec;
        if (
          typeof from !== "string" ||
          typeof localField !== "string" ||
          typeof foreignField !== "string" ||
          typeof as !== "string"
        ) {
          throw new MongoError(
            "$lookup butuh from, localField, foreignField, dan as.",
          );
        }
        const other = collections.get(from);
        if (!other)
          throw new MongoError(`Koleksi ${from} tidak ada di kasus ini.`);
        docs = docs.map((doc) => {
          const local = candidates(doc, localField);
          const joined = other.filter((item) => {
            const foreign = candidates(item, foreignField);
            return local.some((l) => foreign.some((f) => deepEqual(l, f)));
          });
          const out = clone(doc);
          setPath(out, as, clone(joined));
          return out;
        });
        break;
      }
      default:
        throw new MongoError(
          `Tahap ${name} belum dikenal di mesin latihan ini.`,
        );
    }
  }
  return docs;
}
