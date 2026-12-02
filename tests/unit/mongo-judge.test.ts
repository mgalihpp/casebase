import { describe, expect, it } from "vitest";
import type { CaseWriteQuestion } from "@/features/course/schemas";
import {
  containsMongoKeyword,
  isOrdered,
  judgeMongoWrite,
  mongoKeywords,
} from "@/features/mission/mongo-judge";

const seed = `db.paket.insertMany([
  { _id: "A", nilai: 5, penerima: { kota: "Bandung" }, label: ["x"] },
  { _id: "B", nilai: 20, penerima: { kota: "Garut" }, label: ["y"] },
  { _id: "C", nilai: 12, penerima: { kota: "Bandung" }, label: ["y"] },
]);`;

const question = (
  overrides: Partial<CaseWriteQuestion> = {},
): CaseWriteQuestion => ({
  node: "n1",
  type: "write",
  prompt: "Tampilkan paket bernilai lebih dari 10.",
  boleh: ["find"],
  wajib: ["$gt"],
  aturanKolom: "minimal",
  answer: "db.paket.find({ nilai: { $gt: 10 } })",
  pemeriksa: null,
  hints: [],
  explanation: "",
  ...overrides,
});

describe("judgeMongoWrite", () => {
  it("menerima penulisan lain yang hasilnya sama", () => {
    for (const query of [
      "db.paket.find({ nilai: { $gt: 10 } })",
      "db.paket.find({nilai:{$gt:10}});",
      "db.paket.find({ 'nilai': { '$gt': 10 } })",
      "db.paket.find({ nilai: { $gt: 10 } }).sort({ _id: -1 })",
    ]) {
      expect(judgeMongoWrite(question(), seed, query), query).toMatchObject({
        correct: true,
      });
    }
  });

  it("menolak hasil yang berbeda", () => {
    expect(
      judgeMongoWrite(question(), seed, "db.paket.find({ nilai: { $gt: 1 } })"),
    ).toEqual({ correct: false, message: "Hasilnya belum sesuai pertanyaan." });
  });

  it("memeriksa metode yang diizinkan dan kata wajib lebih dulu", () => {
    expect(
      judgeMongoWrite(question(), seed, "db.paket.countDocuments({})"),
    ).toEqual({
      correct: false,
      message: "Metode countDocuments() belum dipakai di misi ini.",
    });
    expect(
      judgeMongoWrite(
        question(),
        seed,
        "db.paket.find({ nilai: { $gte: 11 } })",
      ),
    ).toEqual({ correct: false, message: "Query belum memakai $gt." });
  });

  it("meneruskan pesan galat dari mesin", () => {
    expect(judgeMongoWrite(question(), seed, "db.paket.find({")).toMatchObject({
      correct: false,
    });
    expect(judgeMongoWrite(question(), seed, "   ")).toEqual({
      correct: false,
      message: "Tulis query dulu, detektif.",
    });
  });

  it("aturan kolom tepat menolak kolom tambahan", () => {
    const strict = question({
      aturanKolom: "tepat",
      wajib: [],
      answer: "db.paket.find({}, { nilai: 1, _id: 0 })",
    });
    expect(
      judgeMongoWrite(strict, seed, "db.paket.find({}, { nilai: 1 })"),
    ).toMatchObject({ correct: false });
    expect(
      judgeMongoWrite(strict, seed, "db.paket.find({}, { _id: 0, nilai: 1 })"),
    ).toMatchObject({ correct: true });
  });

  it("urutan dinilai hanya jika kunci memakai sort", () => {
    const sorted = question({
      wajib: [],
      answer: "db.paket.find().sort({ nilai: -1 })",
    });
    expect(
      judgeMongoWrite(sorted, seed, "db.paket.find().sort({ nilai: 1 })"),
    ).toMatchObject({ correct: false });
    expect(
      judgeMongoWrite(sorted, seed, "db.paket.find().sort({ nilai: -1 })"),
    ).toMatchObject({ correct: true });
  });
});

describe("containsMongoKeyword", () => {
  it("mencocokkan operator dan jalur field, bukan isi teks", () => {
    expect(containsMongoKeyword("db.a.find({ x: { $gt: 1 } })", "$gt")).toBe(
      true,
    );
    expect(containsMongoKeyword("db.a.find({ x: { $gte: 1 } })", "$gt")).toBe(
      false,
    );
    expect(containsMongoKeyword('db.a.find({ x: "$gt" })', "$gt")).toBe(false);
    expect(
      containsMongoKeyword(
        'db.a.find({ "penerima.kota": "A" })',
        "penerima.kota",
      ),
    ).toBe(true);
    expect(containsMongoKeyword("db.a.find().sort({ x: 1 })", "sort")).toBe(
      true,
    );
  });
});

describe("isOrdered dan mongoKeywords", () => {
  it("mengenali sort() dan $sort", () => {
    expect(isOrdered("db.a.find().sort({ x: 1 })")).toBe(true);
    expect(isOrdered("db.a.aggregate([{ $sort: { x: 1 } }])")).toBe(true);
    expect(isOrdered("db.a.find()")).toBe(false);
  });

  it("mengambil kata kunci tanpa nilai teks dan angka filter", () => {
    expect(
      mongoKeywords(
        'db.scan.find({ gudang: "Cimahi", berat_kg: { $lt: 1 } }, { _id: 0 }).sort({ waktu: 1 })',
      ),
    ).toEqual([
      "db",
      "find",
      "sort",
      "$lt",
      "_id",
      "{",
      "}",
      "(",
      ")",
      ":",
      ".",
      "1",
      "0",
    ]);
    expect(
      mongoKeywords("db.paket.find({ nilai: { $gt: 10000000 } })"),
    ).not.toContain("0");
  });
});
