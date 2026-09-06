// 工作包 1（RM-4 dependency + CI hygiene）：ESLint 9 flat config，直接组合
// Next 16 官方发布的 flat 子出口（eslint-config-next/core-web-vitals + eslint-config-next/typescript）。
// 参考：
//   https://nextjs.org/docs/app/api-reference/config/eslint
//   https://nextjs.org/docs/app/guides/upgrading/version-16
//
// 设计原则：
//   - 不引入 FlatCompat 兼容层（Next 16 的 eslint-config-next 已直接发布为 flat）；
//   - 不在这里做整段规则关闭 —— 若单文件确实需要关闭，只在最小作用域下声明；
//   - ignores 只加真正会污染报告的构建产物 / 依赖 / 快照目录 / 生成的 SQL。
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

/** @type {import('eslint').Linter.Config[]} */
const config = [
  {
    // 只忽略构建产物、依赖、快照 —— 不要在这里 ignore src/tests，
    // 否则等于把 lint gate 悄悄改成 no-op。
    ignores: [
      ".next/**",
      "node_modules/**",
      "coverage/**",
      "tests/**/__snapshots__/**",
      // Supabase 生成的迁移目录：declarative SQL，不是 JS/TS 源码。
      "supabase/**",
    ],
  },
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    // Existing code predates the lint gate. Keep the two broad legacy classes
    // visible without turning the initial CI restore into an unrelated product
    // rewrite. They remain warnings (never disabled); every other Next/React/TS
    // rule is still a blocking error. Follow-up cleanup can burn this warning
    // baseline down file by file.
    rules: {
      "@typescript-eslint/no-explicit-any": "warn",
    },
  },
  {
    // Match Next's React plugin scope; CommonJS build helpers do not register it.
    files: ["**/*.{js,jsx,mjs,ts,tsx,mts,cts}"],
    rules: {
      "react-hooks/set-state-in-effect": "warn",
    },
  },
];

export default config;
