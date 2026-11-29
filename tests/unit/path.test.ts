import { describe, expect, it } from "vitest";
import {
  computeNodeStatuses,
  countDoneNodes,
  isCaseComplete,
  pickCaseIndex,
  unlockedClues,
} from "@/features/course/path";
import type { CaseNode } from "@/features/course/schemas";

const mission = (key: string): CaseNode => ({ key, type: "mission" });
const chest = (key: string): CaseNode => ({ key, type: "chest" });
const boss = (key: string): CaseNode => ({ key, type: "boss" });

describe("computeNodeStatuses", () => {
  it("node pertama menjadi current jika belum ada yang selesai", () => {
    const nodes = [mission("a"), mission("b")];
    const statuses = computeNodeStatuses(nodes, new Set(), new Set());
    expect(statuses.get("a")).toBe("current");
    expect(statuses.get("b")).toBe("locked");
  });

  it("node yang sudah selesai berstatus done dan node berikutnya menjadi current", () => {
    const nodes = [mission("a"), mission("b"), mission("c")];
    const statuses = computeNodeStatuses(nodes, new Set(["a"]), new Set());
    expect(statuses.get("a")).toBe("done");
    expect(statuses.get("b")).toBe("current");
    expect(statuses.get("c")).toBe("locked");
  });

  it("node aktif yang pernah gagal berstatus retry", () => {
    const nodes = [mission("a"), mission("b")];
    const statuses = computeNodeStatuses(nodes, new Set(["a"]), new Set(["b"]));
    expect(statuses.get("b")).toBe("retry");
  });

  it("kotak bukti (chest) ikut selesai ketika node sebelumnya selesai", () => {
    const nodes = [mission("a"), chest("box"), mission("b")];
    const statuses = computeNodeStatuses(nodes, new Set(["a"]), new Set());
    expect(statuses.get("box")).toBe("done");
    expect(statuses.get("b")).toBe("current");
  });

  it("kotak bukti di awal tetap selesai karena tidak ada node sebelumnya", () => {
    const nodes = [chest("box"), mission("a")];
    const statuses = computeNodeStatuses(nodes, new Set(), new Set());
    expect(statuses.get("box")).toBe("done");
    expect(statuses.get("a")).toBe("current");
  });

  it("kotak bukti tidak selesai jika node sebelumnya belum selesai", () => {
    const nodes = [mission("a"), chest("box")];
    const statuses = computeNodeStatuses(nodes, new Set(), new Set());
    expect(statuses.get("box")).toBe("locked");
  });

  it("hanya satu node yang bisa aktif pada satu waktu", () => {
    const nodes = [mission("a"), mission("b"), mission("c")];
    const statuses = computeNodeStatuses(nodes, new Set(), new Set(["a", "b"]));
    const active = [...statuses.values()].filter(
      (s) => s === "current" || s === "retry",
    );
    expect(active).toHaveLength(1);
    expect(statuses.get("a")).toBe("retry");
    expect(statuses.get("b")).toBe("locked");
  });

  it("boss ikut alur seperti misi biasa", () => {
    const nodes = [mission("a"), boss("final")];
    const statuses = computeNodeStatuses(nodes, new Set(["a"]), new Set());
    expect(statuses.get("final")).toBe("current");
  });

  it("daftar kosong menghasilkan map kosong", () => {
    expect(computeNodeStatuses([], new Set(), new Set()).size).toBe(0);
  });

  it("semua node selesai berstatus done", () => {
    const nodes = [mission("a"), mission("b")];
    const statuses = computeNodeStatuses(nodes, new Set(["a", "b"]), new Set());
    expect([...statuses.values()]).toEqual(["done", "done"]);
  });
});

describe("isCaseComplete", () => {
  const nodes = [mission("a"), chest("box"), mission("b"), boss("final")];

  it("kasus belum tuntas selama masih ada misi atau interogasi yang belum selesai", () => {
    expect(isCaseComplete(nodes, new Set(["a", "b"]))).toBe(false);
  });

  it("kotak bukti yang belum diklaim tidak menahan kasus", () => {
    expect(isCaseComplete(nodes, new Set(["a", "b", "final"]))).toBe(true);
  });

  it("kasus tanpa node tidak dianggap tuntas", () => {
    expect(isCaseComplete([], new Set())).toBe(false);
  });
});

describe("countDoneNodes", () => {
  it("menghitung kotak bukti selesai bersama node sebelumnya, seperti peta", () => {
    const nodes = [mission("a"), chest("box"), mission("b")];
    expect(countDoneNodes(nodes, new Set(["a"]))).toBe(2);
    expect(countDoneNodes(nodes, new Set(["a", "b"]))).toBe(3);
  });
});

describe("pickCaseIndex", () => {
  const ids = ["k1", "k2", "k3"];

  it("tanpa permintaan memilih kasus pertama yang belum tuntas", () => {
    expect(pickCaseIndex(ids, [true, false, false])).toEqual({ index: 1 });
  });

  it("memilih kasus terakhir jika semua tuntas", () => {
    expect(pickCaseIndex(ids, [true, true, true])).toEqual({ index: 2 });
  });

  it("kasus yang baru dituntaskan tetap bisa dimuat lewat id-nya", () => {
    expect(pickCaseIndex(ids, [true, false, false], "k1")).toEqual({
      index: 0,
    });
  });

  it("kasus yang sedang dikerjakan bisa diminta langsung", () => {
    expect(pickCaseIndex(ids, [true, false, false], "k2")).toEqual({
      index: 1,
    });
  });

  it("menolak kasus yang belum terbuka", () => {
    expect(pickCaseIndex(ids, [true, false, false], "k3")).toEqual({
      error: "locked",
    });
  });

  it("menolak id yang tidak ada", () => {
    expect(pickCaseIndex(ids, [false, false, false], "x")).toEqual({
      error: "not-found",
    });
  });
});

describe("unlockedClues", () => {
  const nodes = [mission("a"), mission("b"), chest("box"), mission("c")];
  const bukti = ["b1", "b2", "b3"];
  const tersangka = ["t1", "t2"];

  it("belum ada bukti dan tersangka sebelum misi pertama selesai", () => {
    expect(unlockedClues(nodes, new Set(), bukti, tersangka)).toEqual({
      bukti: [],
      tersangka: [],
    });
  });

  it("membuka satu bukti per misi selesai dan menahan tersangka", () => {
    expect(unlockedClues(nodes, new Set(["a", "b"]), bukti, tersangka)).toEqual(
      {
        bukti: ["b1", "b2"],
        tersangka: [],
      },
    );
  });

  it("kotak bukti tidak membuka petunjuk", () => {
    expect(
      unlockedClues(nodes, new Set(["box"]), bukti, tersangka).bukti,
    ).toEqual([]);
  });

  it("tersangka tampil setelah semua bukti terkumpul", () => {
    expect(
      unlockedClues(nodes, new Set(["a", "b", "c"]), bukti, tersangka),
    ).toEqual({ bukti, tersangka });
  });
});
