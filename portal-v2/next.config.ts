import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  // Playwright and local operator checks use 127.0.0.1 while Next may advertise
  // localhost. Allow only this loopback origin for development HMR; production is unaffected.
  allowedDevOrigins: ["127.0.0.1"],
  turbopack: {
    // 根设为上级目录，使 node_modules 软链（→ ../portal/node_modules，复用 v1 依赖以省磁盘）位于根内
    root: path.join(__dirname, ".."),
  },
};

export default nextConfig;
