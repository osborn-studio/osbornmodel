import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./"),
      // `server-only` 在非 RSC 环境会抛错；测试里替换为空模块，便于对服务端模块做 hermetic 单测。
      "server-only": path.resolve(__dirname, "./tests/stubs/empty-module.ts"),
    },
  },
  test: {
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    environment: "node",
  },
});
