import { describe, expect, it } from "vitest";
import { assertRuntime, checkAbi, EX_CONFIG } from "../src/abi-check";

const spec = { node: "22.22.1", abi: "127" };

describe("checkAbi (pure)", () => {
  it("returns null when ABI matches the pinned spec", () => {
    expect(checkAbi(spec, { node: "22.22.1", abi: "127" })).toBeNull();
  });

  it("returns a clear error when ABI differs (the 5.6-day crash-loop scenario)", () => {
    const err = checkAbi(spec, { node: "26.5.0", abi: "147" });
    expect(err).toMatch(/ABI/);
    expect(err).toContain("147");
    expect(err).toContain("127");
    expect(err).toContain("26.5.0");
  });

  it("flags a node version drift even if ABI string matches", () => {
    const err = checkAbi(spec, { node: "22.99.0", abi: "127" });
    expect(err).toMatch(/node/i);
    expect(err).toContain("22.99.0");
  });
});

describe("assertRuntime (startup gate)", () => {
  it("exits 78 via injected exit fn on ABI mismatch, without loading sqlite", () => {
    const codes: number[] = [];
    const logs: string[] = [];
    let sqliteLoaded = false;
    expect(() =>
      assertRuntime({
        expected: spec,
        actual: { node: "26.5.0", abi: "147" },
        loadSqlite: () => {
          sqliteLoaded = true;
        },
        exit: (code) => {
          codes.push(code);
          throw new Error("exit called");
        },
        log: (m) => logs.push(m),
      }),
    ).toThrow("exit called");
    expect(codes).toEqual([EX_CONFIG]);
    expect(sqliteLoaded).toBe(false);
    expect(logs.join("\n")).toMatch(/ABI/);
  });

  it("exits 78 when better-sqlite3 fails to load even if ABI matches", () => {
    const codes: number[] = [];
    const logs: string[] = [];
    expect(() =>
      assertRuntime({
        expected: spec,
        actual: { node: "22.22.1", abi: "127" },
        loadSqlite: () => {
          throw new Error("ERR_DLOPEN_FAILED simulation");
        },
        exit: (code) => {
          codes.push(code);
          throw new Error("exit called");
        },
        log: (m) => logs.push(m),
      }),
    ).toThrow("exit called");
    expect(codes).toEqual([EX_CONFIG]);
    expect(logs.join("\n")).toContain("ERR_DLOPEN_FAILED simulation");
  });

  it("passes silently when ABI matches and sqlite loads", () => {
    const codes: number[] = [];
    assertRuntime({
      expected: spec,
      actual: { node: "22.22.1", abi: "127" },
      loadSqlite: () => {},
      exit: (code) => {
        codes.push(code);
        throw new Error("exit called");
      },
      log: () => {},
    });
    expect(codes).toEqual([]);
  });

  it("default loader path is consistent with whether better-sqlite3 actually loads here", async () => {
    // Property test, independent of which node runs the suite: if the installed
    // native module loads under this runtime, assertRuntime must pass; if it
    // does not (ABI-mismatched node_modules), assertRuntime must exit 78.
    const { createRequire } = await import("node:module");
    const req = createRequire(import.meta.url);
    let loadable = true;
    try {
      const Database = req("better-sqlite3");
      new Database(":memory:").close();
    } catch {
      loadable = false;
    }
    const codes: number[] = [];
    const run = () =>
      assertRuntime({
        expected: { node: process.versions.node, abi: process.versions.modules },
        exit: (code) => {
          codes.push(code);
          throw new Error("exit called");
        },
        log: () => {},
      });
    if (loadable) {
      run();
      expect(codes).toEqual([]);
    } else {
      expect(run).toThrow("exit called");
      expect(codes).toEqual([EX_CONFIG]);
    }
  });
});
