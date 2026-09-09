import type { NextConfig } from "next";
import path from "path";
import { researchBackendOrigin } from "./lib/backend-origin";

// Fail the cloud build before an accidental tunnel configuration reaches users.
if (process.env.NODE_ENV === "production" || process.env.VERCEL_ENV) researchBackendOrigin();

const nextConfig: NextConfig = {
  // Vercel uploads the portal alone. Cross-repository test fixtures are checked
  // by the full tsconfig in CI; the cloud app build checks production sources.
  typescript: {
    tsconfigPath: process.env.VERCEL === "1" ? "tsconfig.build.json" : "tsconfig.json",
  },
  // Playwright and local operator checks use 127.0.0.1 while Next may advertise
  // localhost. Allow only this loopback origin for development HMR; production is unaffected.
  allowedDevOrigins: ["127.0.0.1"],
  turbopack: {
    // 根设为上级目录，使 node_modules 软链（→ ../portal/node_modules，复用 v1 依赖以省磁盘）位于根内
    root: path.join(__dirname, ".."),
  },
};

export default nextConfig;
