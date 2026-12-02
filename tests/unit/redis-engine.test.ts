import { describe, expect, it } from "vitest";
import {
  executeRedis,
  MAX_INPUT_CHARS,
  RedisDb,
  runCommands,
  tokenize,
} from "@/features/mission/engine/redis";
import {
  highlightRedis,
  judgeRedisWrite,
  redisKeywords,
} from "@/features/mission/redis-judge";

function run(commands: string, seed = "") {
  const db = new RedisDb();
  if (seed) runCommands(db, seed);
  const result = runCommands(db, commands);
  if (!result.ok) throw new Error(result.message);
  return result.steps.map((step) => step.output.join("\n"));
}

describe("peniru Redis", () => {
  it("memecah argumen dengan kutip", () => {
    expect(tokenize(`SET a "dua kata" 'x y'`)).toEqual([
      "SET",
      "a",
      "dua kata",
      "x y",
    ]);
    expect(() => tokenize(`SET a "belum`)).toThrow();
  });

  it("SET, GET, DEL, EXISTS", () => {
    expect(
      run(`SET kota "Bandung"\nGET kota\nEXISTS kota\nDEL kota\nGET kota`),
    ).toEqual(["OK", '"Bandung"', "(integer) 1", "(integer) 1", "(nil)"]);
  });

  it("SET NX dan XX", () => {
    expect(run("SET a 1 NX\nSET a 2 NX\nSET b 1 XX\nGET a")).toEqual([
      "OK",
      "(nil)",
      "(nil)",
      '"1"',
    ]);
  });

  it("EXPIRE, TTL, PERSIST dengan jam beku", () => {
    expect(
      run(
        "SET a x\nTTL a\nEXPIRE a 30\nTTL a\nPERSIST a\nTTL a\nTTL tidakada\nSET b y EX 10\nPTTL b",
      ),
    ).toEqual([
      "OK",
      "(integer) -1",
      "(integer) 1",
      "(integer) 30",
      "(integer) 1",
      "(integer) -1",
      "(integer) -2",
      "OK",
      "(integer) 10000",
    ]);
  });

  it("kunci kedaluwarsa hilang saat jam maju", () => {
    const db = new RedisDb();
    runCommands(db, "SET a x EX 5");
    db.now += 5000;
    expect(runCommands(db, "GET a\nEXISTS a")).toEqual({
      ok: true,
      steps: [
        { line: "GET a", output: ["(nil)"] },
        { line: "EXISTS a", output: ["(integer) 0"] },
      ],
    });
  });

  it("INCR mulai dari 0 dan menjaga TTL", () => {
    expect(
      run("INCR n\nINCRBY n 4\nDECR n\nEXPIRE n 9\nINCR n\nTTL n"),
    ).toEqual([
      "(integer) 1",
      "(integer) 5",
      "(integer) 4",
      "(integer) 1",
      "(integer) 5",
      "(integer) 9",
    ]);
  });

  it("KEYS memakai pola glob dan urut", () => {
    expect(run("MSET b:2 x a:1 y b:1 z\nKEYS b:*\nKEYS ?:1")).toEqual([
      "OK",
      '1) "b:1"\n2) "b:2"',
      '1) "a:1"\n2) "b:1"',
    ]);
  });

  it("list untuk antrean", () => {
    expect(run("RPUSH q a b c\nLPOP q\nLLEN q\nLRANGE q 0 -1\nTYPE q")).toEqual(
      ["(integer) 3", '"a"', "(integer) 2", '1) "b"\n2) "c"', "list"],
    );
    expect(() => run("GET q", "RPUSH q a")).toThrow(/jenis data lain/);
  });

  it("galat berbahasa Indonesia dan berhenti di baris itu", () => {
    const db = new RedisDb();
    expect(runCommands(db, "SET a x\nINCR a")).toEqual({
      ok: false,
      message: 'Baris 2: Nilai "x" bukan bilangan bulat.',
    });
    expect(runCommands(db, "FOO")).toEqual({
      ok: false,
      message: "Baris 1: Perintah FOO tidak dikenal.",
    });
    expect(runCommands(db, "GET")).toEqual({
      ok: false,
      message: "Baris 1: Jumlah argumen GET belum tepat.",
    });
  });

  it("tampilan Jalankan: satu baris per balasan", () => {
    expect(executeRedis("MSET a 1 b 2", "MGET a b c")).toEqual({
      ok: true,
      columns: ["perintah", "hasil"],
      rows: [
        ["MGET a b c", '1) "1"'],
        ["", '2) "2"'],
        ["", "3) (nil)"],
      ],
    });
  });
});

describe("penilaian Redis", () => {
  const base = {
    node: "n1",
    type: "write" as const,
    prompt: "",
    aturanKolom: "tepat" as const,
    hints: [],
    explanation: "",
  };
  const seed = "SET hitung 6\nSET pesan halo\nEXPIRE pesan 30";

  it("menerima jawaban yang sama hasilnya", () => {
    const question = {
      ...base,
      boleh: ["EXPIRE", "TTL"],
      wajib: ["EXPIRE"],
      answer: "EXPIRE pesan 100",
      pemeriksa: "TTL pesan",
    };
    expect(judgeRedisWrite(question, seed, "expire pesan 100").correct).toBe(
      true,
    );
    expect(judgeRedisWrite(question, seed, "EXPIRE pesan 99")).toEqual({
      correct: false,
      message: "Hasilnya belum sesuai pertanyaan.",
    });
  });

  it("menolak perintah di luar boleh dan kata wajib yang hilang", () => {
    const question = {
      ...base,
      boleh: ["INCR", "GET"],
      wajib: ["INCR"],
      answer: "INCR hitung",
      pemeriksa: "GET hitung",
    };
    expect(judgeRedisWrite(question, seed, "SET hitung 7").message).toBe(
      "Perintah SET belum dipakai di misi ini.",
    );
    expect(judgeRedisWrite(question, seed, "GET hitung").message).toBe(
      "Perintah belum memakai INCR.",
    );
    expect(judgeRedisWrite(question, seed, "HAPUS hitung").message).toBe(
      "Perintah HAPUS tidak dikenal. Cek penulisannya.",
    );
    expect(judgeRedisWrite(question, seed, "INCR hitung").correct).toBe(true);
  });

  it("tanpa pemeriksa, membandingkan balasan perintah terakhir", () => {
    const question = {
      ...base,
      boleh: ["GET"],
      wajib: ["GET"],
      answer: "GET pesan",
      pemeriksa: null,
    };
    expect(
      judgeRedisWrite(question, seed, "GET hitung\nGET pesan").correct,
    ).toBe(true);
    expect(judgeRedisWrite(question, seed, "GET hitung").correct).toBe(false);
  });

  it("kata kunci soal tidak membocorkan nama kunci", () => {
    expect(redisKeywords("SET a b EX 5\nGET a")).toEqual(["SET", "EX", "GET"]);
  });

  it("penyorot menebalkan nama perintah", () => {
    const [line] = highlightRedis('GET laporan:1 "x"');
    expect(line?.[0]).toMatchObject({ t: "GET", w: "700" });
    expect(line?.some((t) => t.t.includes("laporan:1") && t.w === "500")).toBe(
      true,
    );
  });
});

describe("batas masukan", () => {
  it("menolak teks perintah yang terlalu panjang", () => {
    const run = runCommands(
      new RedisDb(),
      `SET k ${"a".repeat(MAX_INPUT_CHARS)}`,
    );
    expect(run.ok).toBe(false);
  });

  it("menolak pola KEYS yang terlalu panjang", () => {
    const run = runCommands(new RedisDb(), `KEYS ${"a*".repeat(40)}`);
    expect(run.ok).toBe(false);
  });

  it("menganggap bintang berurutan sebagai satu bintang", () => {
    const db = new RedisDb();
    runCommands(db, "SET abc 1");
    const run = runCommands(db, "KEYS a***c");
    expect(run.ok && run.steps[0].output).toEqual(['1) "abc"']);
  });
});
