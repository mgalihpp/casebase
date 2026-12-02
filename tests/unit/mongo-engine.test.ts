import { describe, expect, it } from "vitest";
import {
  parseCollections,
  runMongo,
} from "@/features/mission/engine/mongo/run-mongo";

const seed = `db.paket.insertMany([
  { _id: "A", nilai: 5, penerima: { kota: "Bandung" }, label: ["x", "y"] },
  { _id: "B", nilai: 20, penerima: { kota: "Garut" }, label: ["y"] },
  { _id: "C", nilai: 12, penerima: { kota: "Bandung" }, label: [] },
]);
db.scan.insertOne({ _id: 1, paket: "A" });`;

const run = (query: string) => runMongo(seed, query);
const rows = (query: string) => {
  const result = run(query);
  if (!result.ok) throw new Error(result.message);
  return result.rows;
};

describe("runMongo", () => {
  it("find() meratakan objek bersarang jadi kolom bertitik", () => {
    const result = run("db.paket.find()");
    expect(result).toMatchObject({
      ok: true,
      columns: ["_id", "nilai", "penerima.kota", "label"],
    });
    expect(rows("db.paket.find()")[0]).toEqual([
      "A",
      5,
      "Bandung",
      '["x", "y"]',
    ]);
  });

  it("menyaring dengan operator perbandingan, $in, dan $or", () => {
    expect(rows("db.paket.find({ nilai: { $gt: 10 } })").length).toBe(2);
    expect(rows("db.paket.find({ nilai: { $gte: 5, $lt: 12 } })").length).toBe(
      1,
    );
    expect(rows('db.paket.find({ _id: { $in: ["A", "C"] } })').length).toBe(2);
    expect(
      rows('db.paket.find({ $or: [{ nilai: 20 }, { _id: "A" }] })').length,
    ).toBe(2);
  });

  it("membaca field bersarang dan isi array", () => {
    expect(rows('db.paket.find({ "penerima.kota": "Bandung" })').length).toBe(
      2,
    );
    expect(rows('db.paket.find({ label: "y" })').length).toBe(2);
    expect(rows('db.paket.find({ label: ["y"] })').length).toBe(1);
    expect(rows("db.paket.find({ label: { $size: 0 } })")).toEqual([
      ["C", 12, "Bandung", "[]"],
    ]);
  });

  it("menerima kutip tunggal, regex, dan kunci bertitik tanpa kutip", () => {
    expect(rows("db.paket.find({ penerima.kota: 'Garut' })").length).toBe(1);
    expect(rows("db.paket.find({ 'penerima.kota': /^band/i })").length).toBe(2);
  });

  it("proyeksi, sort, skip, dan limit", () => {
    const result = run(
      "db.paket.find({}, { nilai: 1, _id: 0 }).sort({ nilai: -1 }).skip(1).limit(1)",
    );
    expect(result).toEqual({ ok: true, columns: ["nilai"], rows: [[12]] });
  });

  it("countDocuments, distinct, dan findOne", () => {
    expect(run('db.paket.countDocuments({ label: "y" })')).toEqual({
      ok: true,
      columns: ["hasil"],
      rows: [[2]],
    });
    expect(rows('db.paket.distinct("label")')).toEqual([["x"], ["y"]]);
    expect(rows("db.paket.findOne({ nilai: { $gt: 1 } }, { _id: 1 })")).toEqual(
      [["A"]],
    );
  });

  it("aggregate dengan $unwind, $group, $sort, dan $lookup", () => {
    expect(
      rows(
        'db.paket.aggregate([{ $unwind: "$label" }, { $group: { _id: "$label", n: { $sum: 1 }, total: { $sum: "$nilai" } } }, { $sort: { _id: 1 } }])',
      ),
    ).toEqual([
      ["x", 1, 5],
      ["y", 2, 25],
    ]);
    expect(
      rows(
        'db.paket.aggregate([{ $match: { _id: "A" } }, { $lookup: { from: "scan", localField: "_id", foreignField: "paket", as: "s" } }, { $project: { jumlahScan: { $size: "$s" } } }])',
      ),
    ).toEqual([["A", 1]]);
  });

  it("query tidak mengubah seed untuk percobaan berikutnya", () => {
    rows('db.paket.insertOne({ _id: "D", nilai: 1 })');
    expect(rows("db.paket.find()").length).toBe(3);
  });

  it("memberi pesan ramah untuk kesalahan umum", () => {
    const message = (query: string) => {
      const result = run(query);
      return result.ok ? "" : result.message;
    };
    expect(message("SELECT * FROM paket")).toMatch(/bukan SQL/);
    expect(message("paket.find()")).toMatch(/diawali db/);
    expect(message("db.orang.find()")).toMatch(/Koleksi orang tidak ada/);
    expect(message("db.paket.find({ kota: Bandung })")).toMatch(/kutip/);
    expect(message("db.paket.find({ kota: 'Bandung })")).toMatch(/kutip/);
    expect(message("db.paket.find({ nilai: { $gt: 1 }")).toMatch(/ditutup/);
    expect(message("db.paket.find({ nilai: { $besar: 1 } })")).toMatch(
      /\$besar/,
    );
    expect(message("db.paket.find().sort({ nilai: 2 })")).toMatch(/1 \(naik\)/);
    expect(message("db.paket.updateOne({}, {})")).toMatch(/belum didukung/);
    expect(message("db.paket.find({ _id: /(a+)+b/ })")).toMatch(
      /grup berulang/,
    );
    expect(message("db.paket.find({}, { nilai: 1, label: 0 })")).toMatch(
      /mencampur/,
    );
  });
});

describe("parseCollections", () => {
  it("mendaftar koleksi dan field seperti parseTables", () => {
    expect(parseCollections(seed)).toEqual([
      {
        name: "paket",
        columns: [
          { name: "_id", type: "teks" },
          { name: "nilai", type: "angka" },
          { name: "penerima.kota", type: "teks" },
          { name: "label", type: "array" },
        ],
      },
      {
        name: "scan",
        columns: [
          { name: "_id", type: "angka" },
          { name: "paket", type: "teks" },
        ],
      },
    ]);
  });
});
