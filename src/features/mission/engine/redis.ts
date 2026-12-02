// Peniru Redis untuk kursus Redis (SDD 3.8). Berjalan di browser dan server tanpa WebAssembly.
// Jam dibekukan supaya TTL selalu sama di layar dan saat dinilai (SDD 3.7.1 langkah 7).

export const REDIS_CLOCK_MS = Date.UTC(2026, 2, 14, 14, 0, 0);
export const MAX_COMMANDS = 100;
export const MAX_INPUT_CHARS = 2000;
const MAX_PATTERN_CHARS = 64;
const MAX_ROWS = 200;

type Value =
  | { kind: "string"; value: string }
  | { kind: "list"; value: string[] };
type Entry = Value & { expiresAt: number | null };

export type Reply =
  | { t: "status"; v: string }
  | { t: "int"; v: number }
  | { t: "bulk"; v: string | null }
  | { t: "array"; v: Reply[] };

export class RedisError extends Error {}

const ok: Reply = { t: "status", v: "OK" };
const int = (v: number): Reply => ({ t: "int", v });
const bulk = (v: string | null): Reply => ({ t: "bulk", v });

/** Memecah satu baris perintah seperti redis-cli: spasi memisah argumen, kutip mengelompokkan. */
export function tokenize(line: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < line.length) {
    const ch = line[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    let word = "";
    while (i < line.length && !/\s/.test(line[i])) {
      const c = line[i];
      if (c === '"' || c === "'") {
        const end = line.indexOf(c, i + 1);
        if (end === -1) throw new RedisError("Tanda kutip belum ditutup.");
        let inner = line.slice(i + 1, end);
        if (c === '"')
          inner = inner.replace(/\\(.)/g, (_, x: string) =>
            x === "n" ? "\n" : x,
          );
        word += inner;
        i = end + 1;
      } else {
        word += c;
        i++;
      }
    }
    out.push(word);
  }
  return out;
}

/** Satu perintah per baris. Baris kosong dilewati. */
export function parseCommands(
  text: string,
): { line: string; args: string[] }[] {
  if (text.length > MAX_INPUT_CHARS)
    throw new RedisError(
      `Perintah terlalu panjang. Batasnya ${MAX_INPUT_CHARS} karakter.`,
    );
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => ({ line, args: tokenize(line) }))
    .filter((command) => command.args.length > 0);
}

function globToRegExp(raw: string) {
  if (raw.length > MAX_PATTERN_CHARS)
    throw new RedisError(
      `Pola terlalu panjang. Batasnya ${MAX_PATTERN_CHARS} karakter.`,
    );
  const pattern = raw.replace(/\*+/g, "*");
  let source = "";
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === "*") source += ".*";
    else if (ch === "?") source += ".";
    else if (ch === "\\" && i + 1 < pattern.length) {
      i++;
      source += pattern[i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    } else if (ch === "[") {
      const end = pattern.indexOf("]", i + 1);
      if (end === -1) source += "\\[";
      else {
        const body = pattern.slice(i + 1, end).replace(/\\/g, "\\\\");
        source += body.startsWith("^") ? `[^${body.slice(1)}]` : `[${body}]`;
        i = end;
      }
    } else source += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${source}$`, "s");
}

function toInt(text: string, what = "Nilai"): number {
  if (!/^-?\d+$/.test(text) || !Number.isSafeInteger(Number(text)))
    throw new RedisError(
      `${what} ${JSON.stringify(text)} bukan bilangan bulat.`,
    );
  return Number(text);
}

const WRONG_TYPE =
  "Kunci itu berisi jenis data lain, jadi perintah ini tidak bisa dipakai di sana.";

type Handler = (db: RedisDb, args: string[]) => Reply;

// Batas jumlah argumen setelah nama perintah. Tanpa max berarti tidak dibatasi.
const COMMANDS: Record<string, { min: number; max?: number; run: Handler }> = {
  PING: {
    min: 0,
    max: 1,
    run: (_, a) => (a[0] ? bulk(a[0]) : { t: "status", v: "PONG" }),
  },
  SET: { min: 2, run: (db, a) => db.set(a) },
  SETEX: {
    min: 3,
    max: 3,
    run: (db, [key, seconds, value]) => db.set([key, value, "EX", seconds]),
  },
  SETNX: {
    min: 2,
    max: 2,
    run: (db, [key, value]) =>
      int(db.set([key, value, "NX"]).t === "status" ? 1 : 0),
  },
  GET: { min: 1, max: 1, run: (db, [key]) => bulk(db.getString(key)) },
  GETDEL: {
    min: 1,
    max: 1,
    run: (db, [key]) => {
      const value = db.getString(key);
      db.data.delete(key);
      return bulk(value);
    },
  },
  MGET: {
    min: 1,
    run: (db, keys) =>
      ({
        t: "array",
        v: keys.map((key) => {
          const entry = db.entry(key);
          return bulk(entry?.kind === "string" ? entry.value : null);
        }),
      }) as Reply,
  },
  MSET: {
    min: 2,
    run: (db, a) => {
      if (a.length % 2 !== 0)
        throw new RedisError("MSET butuh pasangan kunci dan nilai.");
      for (let i = 0; i < a.length; i += 2)
        db.data.set(a[i], { kind: "string", value: a[i + 1], expiresAt: null });
      return ok;
    },
  },
  APPEND: {
    min: 2,
    max: 2,
    run: (db, [key, value]) => {
      const current = db.getString(key) ?? "";
      const entry = db.entry(key);
      db.data.set(key, {
        kind: "string",
        value: current + value,
        expiresAt: entry?.expiresAt ?? null,
      });
      return int(current.length + value.length);
    },
  },
  STRLEN: {
    min: 1,
    max: 1,
    run: (db, [key]) => int((db.getString(key) ?? "").length),
  },
  INCR: { min: 1, max: 1, run: (db, [key]) => db.incrBy(key, 1) },
  DECR: { min: 1, max: 1, run: (db, [key]) => db.incrBy(key, -1) },
  INCRBY: {
    min: 2,
    max: 2,
    run: (db, [key, n]) => db.incrBy(key, toInt(n, "Penambah")),
  },
  DECRBY: {
    min: 2,
    max: 2,
    run: (db, [key, n]) => db.incrBy(key, -toInt(n, "Pengurang")),
  },
  DEL: {
    min: 1,
    run: (db, keys) =>
      int(keys.filter((key) => db.entry(key) && db.data.delete(key)).length),
  },
  EXISTS: {
    min: 1,
    run: (db, keys) => int(keys.filter((key) => db.entry(key)).length),
  },
  TYPE: {
    min: 1,
    max: 1,
    run: (db, [key]) => ({ t: "status", v: db.entry(key)?.kind ?? "none" }),
  },
  KEYS: {
    min: 1,
    max: 1,
    run: (db, [pattern]) => {
      const re = globToRegExp(pattern);
      return {
        t: "array",
        v: db
          .keys()
          .filter((key) => re.test(key))
          .sort()
          .map((key) => bulk(key)),
      };
    },
  },
  DBSIZE: { min: 0, max: 0, run: (db) => int(db.keys().length) },
  RENAME: {
    min: 2,
    max: 2,
    run: (db, [key, next]) => {
      const entry = db.entry(key);
      if (!entry) throw new RedisError(`Kunci ${key} tidak ada.`);
      db.data.delete(key);
      db.data.set(next, entry);
      return ok;
    },
  },
  EXPIRE: {
    min: 2,
    max: 3,
    run: (db, [key, s, flag]) => db.expire(key, toInt(s, "Detik") * 1000, flag),
  },
  PEXPIRE: {
    min: 2,
    max: 3,
    run: (db, [key, ms, flag]) => db.expire(key, toInt(ms, "Milidetik"), flag),
  },
  TTL: { min: 1, max: 1, run: (db, [key]) => db.ttl(key, 1000) },
  PTTL: { min: 1, max: 1, run: (db, [key]) => db.ttl(key, 1) },
  PERSIST: {
    min: 1,
    max: 1,
    run: (db, [key]) => {
      const entry = db.entry(key);
      if (!entry || entry.expiresAt === null) return int(0);
      entry.expiresAt = null;
      return int(1);
    },
  },
  LPUSH: { min: 2, run: (db, [key, ...v]) => db.push(key, v, true) },
  RPUSH: { min: 2, run: (db, [key, ...v]) => db.push(key, v, false) },
  LPOP: { min: 1, max: 1, run: (db, [key]) => db.pop(key, true) },
  RPOP: { min: 1, max: 1, run: (db, [key]) => db.pop(key, false) },
  LLEN: { min: 1, max: 1, run: (db, [key]) => int(db.list(key)?.length ?? 0) },
  LRANGE: {
    min: 3,
    max: 3,
    run: (db, [key, start, stop]) => {
      const list = db.list(key) ?? [];
      const norm = (n: number) => (n < 0 ? list.length + n : n);
      const from = Math.max(0, norm(toInt(start, "Indeks")));
      const to = Math.min(list.length - 1, norm(toInt(stop, "Indeks")));
      return {
        t: "array",
        v: list.slice(from, to + 1).map((item) => bulk(item)),
      };
    },
  },
};

export const REDIS_COMMANDS = Object.keys(COMMANDS);

export class RedisDb {
  data = new Map<string, Entry>();
  constructor(public now = REDIS_CLOCK_MS) {}

  entry(key: string): Entry | undefined {
    const found = this.data.get(key);
    if (found && found.expiresAt !== null && found.expiresAt <= this.now) {
      this.data.delete(key);
      return undefined;
    }
    return found;
  }

  keys() {
    return [...this.data.keys()].filter((key) => this.entry(key));
  }

  getString(key: string): string | null {
    const entry = this.entry(key);
    if (!entry) return null;
    if (entry.kind !== "string") throw new RedisError(WRONG_TYPE);
    return entry.value;
  }

  list(key: string): string[] | null {
    const entry = this.entry(key);
    if (!entry) return null;
    if (entry.kind !== "list") throw new RedisError(WRONG_TYPE);
    return entry.value;
  }

  set(args: string[]): Reply {
    const [key, value, ...options] = args;
    let expiresAt: number | null = null;
    let keepTtl = false;
    let mode: "NX" | "XX" | null = null;
    for (let i = 0; i < options.length; i++) {
      const option = options[i].toUpperCase();
      if (option === "NX" || option === "XX") mode = option;
      else if (option === "KEEPTTL") keepTtl = true;
      else if (option === "EX" || option === "PX") {
        const raw = options[++i];
        if (raw === undefined)
          throw new RedisError(`${option} butuh angka setelahnya.`);
        const amount = toInt(raw, "Masa berlaku");
        if (amount <= 0)
          throw new RedisError("Masa berlaku harus lebih dari 0.");
        expiresAt = this.now + (option === "EX" ? amount * 1000 : amount);
      } else
        throw new RedisError(`Pilihan ${options[i]} tidak dikenal untuk SET.`);
    }
    const existing = this.entry(key);
    if ((mode === "NX" && existing) || (mode === "XX" && !existing))
      return bulk(null);
    this.data.set(key, {
      kind: "string",
      value,
      expiresAt: keepTtl ? (existing?.expiresAt ?? null) : expiresAt,
    });
    return ok;
  }

  incrBy(key: string, by: number): Reply {
    const entry = this.entry(key);
    const current = toInt(this.getString(key) ?? "0");
    const next = current + by;
    if (!Number.isSafeInteger(next))
      throw new RedisError("Angkanya terlalu besar.");
    this.data.set(key, {
      kind: "string",
      value: String(next),
      expiresAt: entry?.expiresAt ?? null,
    });
    return int(next);
  }

  expire(key: string, ms: number, flag?: string): Reply {
    const entry = this.entry(key);
    if (!entry) return int(0);
    const target = this.now + ms;
    const option = flag?.toUpperCase();
    if (option && !["NX", "XX", "GT", "LT"].includes(option))
      throw new RedisError(`Pilihan ${flag} tidak dikenal untuk EXPIRE.`);
    const current = entry.expiresAt;
    const allowed =
      !option ||
      (option === "NX" && current === null) ||
      (option === "XX" && current !== null) ||
      (option === "GT" && current !== null && target > current) ||
      (option === "LT" && (current === null || target < current));
    if (!allowed) return int(0);
    if (ms <= 0) this.data.delete(key);
    else entry.expiresAt = target;
    return int(1);
  }

  ttl(key: string, unit: number): Reply {
    const entry = this.entry(key);
    if (!entry) return int(-2);
    if (entry.expiresAt === null) return int(-1);
    return int(Math.round((entry.expiresAt - this.now) / unit));
  }

  push(key: string, values: string[], left: boolean): Reply {
    const list = this.list(key) ?? [];
    for (const value of values) {
      if (left) list.unshift(value);
      else list.push(value);
    }
    const entry = this.entry(key);
    this.data.set(key, {
      kind: "list",
      value: list,
      expiresAt: entry?.expiresAt ?? null,
    });
    return int(list.length);
  }

  pop(key: string, left: boolean): Reply {
    const list = this.list(key);
    if (!list || list.length === 0) return bulk(null);
    const value = (left ? list.shift() : list.pop()) ?? null;
    if (list.length === 0) this.data.delete(key);
    return bulk(value);
  }

  exec(args: string[]): Reply {
    const [rawName, ...rest] = args;
    const name = rawName.toUpperCase();
    const command = COMMANDS[name];
    if (!command) throw new RedisError(`Perintah ${rawName} tidak dikenal.`);
    if (rest.length < command.min || rest.length > (command.max ?? Infinity))
      throw new RedisError(`Jumlah argumen ${name} belum tepat.`);
    return command.run(this, rest);
  }
}

/** Mengubah balasan menjadi baris seperti tampilan redis-cli. Array jadi satu baris per isi. */
export function formatReply(reply: Reply): string[] {
  switch (reply.t) {
    case "status":
      return [reply.v];
    case "int":
      return [`(integer) ${reply.v}`];
    case "bulk":
      return [reply.v === null ? "(nil)" : JSON.stringify(reply.v)];
    case "array":
      if (reply.v.length === 0) return ["(empty array)"];
      return reply.v.map(
        (item, i) => `${i + 1}) ${formatReply(item).join(" ")}`,
      );
  }
}

export type RedisStep = { line: string; output: string[] };
export type RedisRun =
  | { ok: true; steps: RedisStep[] }
  | { ok: false; message: string };

/** Menjalankan teks perintah di atas database yang sudah ada. Berhenti di galat pertama. */
export function runCommands(
  db: RedisDb,
  text: string,
  label = "Baris",
): RedisRun {
  let commands: ReturnType<typeof parseCommands>;
  try {
    commands = parseCommands(text);
  } catch (error) {
    return { ok: false, message: (error as Error).message };
  }
  if (commands.length > MAX_COMMANDS)
    return {
      ok: false,
      message: `Paling banyak ${MAX_COMMANDS} perintah sekali jalan.`,
    };
  const steps: RedisStep[] = [];
  for (const [i, { line, args }] of commands.entries()) {
    try {
      steps.push({ line, output: formatReply(db.exec(args)) });
    } catch (error) {
      const message =
        error instanceof RedisError ? error.message : String(error);
      return { ok: false, message: `${label} ${i + 1}: ${message}` };
    }
  }
  return { ok: true, steps };
}

export function seededDb(seed: string): RedisDb {
  const db = new RedisDb();
  const result = runCommands(db, seed, "Seed baris");
  if (!result.ok) throw new Error(result.message);
  return db;
}

export type RedisOutcome =
  | { ok: true; columns: string[]; rows: unknown[][] }
  | { ok: false; message: string };

/** Tombol Jalankan: tiap perintah tampil dengan balasannya, seperti redis-cli. */
export function executeRedis(seed: string, query: string): RedisOutcome {
  if (!query.trim())
    return { ok: false, message: "Tulis perintah dulu, detektif." };
  const db = seededDb(seed);
  const result = runCommands(db, query);
  if (!result.ok) return result;
  const rows = result.steps.flatMap((step) =>
    step.output.map((text, i) => [i === 0 ? step.line : "", text]),
  );
  return {
    ok: true,
    columns: ["perintah", "hasil"],
    rows: rows.slice(0, MAX_ROWS),
  };
}

/** Sama dengan runSql tetapi untuk kursus Redis. Peniru ini kecil dan selesai seketika. */
export async function runRedis(
  seed: string,
  query: string,
): Promise<RedisOutcome> {
  return executeRedis(seed, query);
}

/** Kunci yang ada setelah seed, untuk tombol kata kunci di editor. */
export function seedKeys(seed: string): string[] {
  return seededDb(seed).keys().sort();
}

/** Isi sheet Skema untuk kursus Redis: satu daftar kunci dengan jenis dan sisa masa berlakunya. */
export function seedSchema(seed: string) {
  const db = seededDb(seed);
  return [
    {
      name: "kunci",
      columns: db
        .keys()
        .sort()
        .map((key) => {
          const entry = db.entry(key);
          const ttl = entry?.expiresAt
            ? `, TTL ${(entry.expiresAt - db.now) / 1000}`
            : "";
          return { name: key, type: `${entry?.kind ?? ""}${ttl}` };
        }),
    },
  ];
}
