// Pengurai query gaya mongosh tanpa eval: `db.koleksi.metode(arg).sort(...)`.
// Nilai ditulis seperti objek JavaScript: kunci tanpa kutip, kutip tunggal atau ganda, dan /regex/.

export class MongoError extends Error {}

export class MongoRegex {
  constructor(
    readonly source: string,
    readonly flags: string,
  ) {}
}

export type Value =
  | string
  | number
  | boolean
  | null
  | MongoRegex
  | Value[]
  | { [key: string]: Value };

export type Call = { method: string; args: Value[] };
export type Statement = { collection: string; calls: Call[] };

type Token =
  | { kind: "ident"; text: string; pos: number }
  | { kind: "string"; text: string; pos: number }
  | { kind: "number"; value: number; pos: number }
  | { kind: "regex"; source: string; flags: string; pos: number }
  | { kind: "punct"; text: string; pos: number };

const PUNCT = "{}[]():,.;";

function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i] as string;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === "/" && src[i + 1] === "/") {
      while (i < src.length && src[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && src[i + 1] === "*") {
      const end = src.indexOf("*/", i + 2);
      i = end === -1 ? src.length : end + 2;
      continue;
    }
    const pos = i;
    if (ch === "'" || ch === '"') {
      let text = "";
      i++;
      while (i < src.length && src[i] !== ch) {
        if (src[i] === "\\" && i + 1 < src.length) {
          const next = src[i + 1] as string;
          text += next === "n" ? "\n" : next === "t" ? "\t" : next;
          i += 2;
          continue;
        }
        if (src[i] === "\n") break;
        text += src[i];
        i++;
      }
      if (src[i] !== ch) {
        throw new MongoError(
          `Ada tanda kutip yang belum ditutup. Teks seperti ${ch}Bandung${ch} butuh kutip pembuka dan penutup.`,
        );
      }
      i++;
      tokens.push({ kind: "string", text, pos });
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === "-" && /[0-9.]/.test(src[i + 1] ?? ""))) {
      const match = src.slice(i).match(/^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i);
      if (match) {
        tokens.push({ kind: "number", value: Number(match[0]), pos });
        i += match[0].length;
        continue;
      }
    }
    if (/[A-Za-z_$]/.test(ch)) {
      const match = src.slice(i).match(/^[A-Za-z_$][\w$]*/);
      const text = match?.[0] ?? ch;
      tokens.push({ kind: "ident", text, pos });
      i += text.length;
      continue;
    }
    if (ch === "/") {
      let source = "";
      let inClass = false;
      i++;
      while (i < src.length && (src[i] !== "/" || inClass)) {
        if (src[i] === "\n") break;
        if (src[i] === "\\") {
          source += src.slice(i, i + 2);
          i += 2;
          continue;
        }
        if (src[i] === "[") inClass = true;
        if (src[i] === "]") inClass = false;
        source += src[i];
        i++;
      }
      if (src[i] !== "/") {
        throw new MongoError("Regex belum ditutup. Tulis seperti /zamrud/i.");
      }
      i++;
      const flags = src.slice(i).match(/^[a-z]*/)?.[0] ?? "";
      i += flags.length;
      tokens.push({ kind: "regex", source, flags, pos });
      continue;
    }
    if (PUNCT.includes(ch)) {
      tokens.push({ kind: "punct", text: ch, pos });
      i++;
      continue;
    }
    throw new MongoError(`Tanda "${ch}" tidak dikenal di query.`);
  }
  return tokens;
}

function describe(token: Token | undefined) {
  if (!token) return "akhir query";
  switch (token.kind) {
    case "ident":
    case "punct":
      return `"${token.text}"`;
    case "string":
      return `teks "${token.text}"`;
    case "number":
      return `angka ${token.value}`;
    case "regex":
      return `/${token.source}/`;
  }
}

class Parser {
  private index = 0;
  constructor(private readonly tokens: Token[]) {}

  private peek() {
    return this.tokens[this.index];
  }

  private isPunct(text: string) {
    const token = this.peek();
    return token?.kind === "punct" && token.text === text;
  }

  private expectPunct(text: string, hint?: string): void {
    if (this.isPunct(text)) {
      this.index++;
      return;
    }
    throw new MongoError(
      hint ??
        `Di dekat ${describe(this.peek())} seharusnya ada "${text}". Cek tanda kurung dan komanya.`,
    );
  }

  private ident(hint: string) {
    const token = this.peek();
    if (token?.kind !== "ident") throw new MongoError(hint);
    this.index++;
    return token.text;
  }

  done() {
    return this.index >= this.tokens.length;
  }

  statement(): Statement {
    const first = this.peek();
    if (first?.kind !== "ident" || first.text !== "db") {
      throw new MongoError(
        "Query MongoDB diawali db, lalu nama koleksi dan metodenya. Contoh: db.paket.find()",
      );
    }
    this.index++;
    this.expectPunct(".", "Setelah db tulis titik dan nama koleksi.");
    const collection = this.ident(
      "Setelah db. tulis nama koleksinya, misalnya db.paket.",
    );
    const calls: Call[] = [];
    while (this.isPunct(".")) {
      this.index++;
      const method = this.ident(
        "Setelah titik tulis nama metode, misalnya find.",
      );
      this.expectPunct(
        "(",
        `Metode ${method} perlu tanda kurung, misalnya ${method}().`,
      );
      const args: Value[] = [];
      while (!this.isPunct(")")) {
        args.push(this.value());
        if (this.isPunct(",")) this.index++;
        else if (!this.isPunct(")")) {
          throw new MongoError(
            `Argumen ${method}() dipisah koma dan ditutup ")". Cek di dekat ${describe(this.peek())}.`,
          );
        }
      }
      this.index++;
      calls.push({ method, args });
    }
    if (calls.length === 0) {
      throw new MongoError(
        `Koleksi ${collection} belum diberi metode. Contoh: db.${collection}.find()`,
      );
    }
    if (this.isPunct(";")) this.index++;
    return { collection, calls };
  }

  private value(): Value {
    const token = this.peek();
    if (!token) throw new MongoError("Query-nya belum selesai.");
    if (token.kind === "punct" && token.text === "{") return this.object();
    if (token.kind === "punct" && token.text === "[") return this.array();
    this.index++;
    if (token.kind === "string") return token.text;
    if (token.kind === "number") return token.value;
    if (token.kind === "regex")
      return new MongoRegex(token.source, token.flags);
    if (token.kind === "ident") {
      if (token.text === "true") return true;
      if (token.text === "false") return false;
      if (token.text === "null") return null;
      throw new MongoError(
        `${token.text} tidak dikenal. Kalau maksudnya teks, apit dengan kutip, misalnya "${token.text}".`,
      );
    }
    throw new MongoError(`Ada yang belum pas di dekat ${describe(token)}.`);
  }

  private object(): Value {
    this.index++;
    const out: { [key: string]: Value } = {};
    while (!this.isPunct("}")) {
      const token = this.peek();
      let key: string;
      if (token?.kind === "ident" || token?.kind === "string") key = token.text;
      else if (token?.kind === "number") key = String(token.value);
      else
        throw new MongoError(
          `Kunci objek tidak terbaca di dekat ${describe(token)}. Tulis seperti { kota: "Bandung" }.`,
        );
      this.index++;
      // Kunci bertitik seperti penerima.kota tanpa kutip ikut dibaca utuh.
      while (
        this.isPunct(".") &&
        this.tokens[this.index + 1]?.kind === "ident"
      ) {
        key += `.${(this.tokens[this.index + 1] as { text: string }).text}`;
        this.index += 2;
      }
      this.expectPunct(
        ":",
        `Setelah kunci ${key} tulis titik dua lalu nilainya, misalnya ${key}: "Bandung".`,
      );
      out[key] = this.value();
      if (this.isPunct(",")) this.index++;
      else if (!this.isPunct("}")) {
        throw new MongoError(
          `Pasangan kunci di objek dipisah koma dan objek ditutup "}". Cek di dekat ${describe(this.peek())}.`,
        );
      }
    }
    this.index++;
    return out;
  }

  private array(): Value {
    this.index++;
    const out: Value[] = [];
    while (!this.isPunct("]")) {
      out.push(this.value());
      if (this.isPunct(",")) this.index++;
      else if (!this.isPunct("]")) {
        throw new MongoError(
          `Isi array dipisah koma dan ditutup "]". Cek di dekat ${describe(this.peek())}.`,
        );
      }
    }
    this.index++;
    return out;
  }
}

/** Mengurai satu atau beberapa statement. Titik koma di antaranya boleh ada atau tidak. */
export function parseStatements(src: string): Statement[] {
  const code = src.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, "").trim();
  if (/^(select|insert|update|delete|with)\b/i.test(code)) {
    throw new MongoError(
      "Ini kursus MongoDB, jadi query ditulis seperti db.paket.find(), bukan SQL.",
    );
  }
  if (code && !/^db\b/.test(code)) {
    throw new MongoError(
      "Query MongoDB diawali db, lalu nama koleksi dan metodenya. Contoh: db.paket.find()",
    );
  }
  const parser = new Parser(tokenize(src));
  const out: Statement[] = [];
  while (!parser.done()) out.push(parser.statement());
  if (out.length === 0) {
    throw new MongoError("Tulis query dulu, misalnya db.paket.find().");
  }
  return out;
}
