import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { expect, it } from "vitest";

it("keeps admin account creation, password overrides and automatic owner grants out of app/ and lib/", () => {
  const root = resolve(__dirname, "../..");
  const forbidden = ["auth.admin.createUser", "admin.createUser(", "updateUserById(", "auto_owner"];
  const hits: string[] = [];
  for (const dir of ["app", "lib"]) {
    const entries = readdirSync(join(root, dir), { recursive: true, withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const path = join(entry.parentPath, entry.name);
      const source = readFileSync(path, "utf8");
      for (const token of forbidden) {
        if (source.includes(token)) hits.push(`${relative(root, path)}: ${token}`);
      }
    }
  }
  expect(hits).toEqual([]);
});
