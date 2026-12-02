import { describe, expect, it } from "vitest";
import { engineFor } from "@/features/mission/engines";

describe("engineFor", () => {
  it("memakai mesin SQL untuk kursus yang tidak dikenal", () => {
    expect(engineFor("tidak-ada")).toBe(engineFor("sql"));
  });

  it("memilih mesin Redis untuk kursus redis", () => {
    const engine = engineFor("redis");
    expect(engine).not.toBe(engineFor("sql"));
    expect(engine.keywords("SET kunci rahasia EX 60")).toEqual(["SET", "EX"]);
  });
});
