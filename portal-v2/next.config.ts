import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  turbopack: {
    // 根设为上级目录，使 node_modules 软链（→ ../portal/node_modules，复用 v1 依赖以省磁盘）位于根内
    root: path.join(__dirname, ".."),
  },
};

export default nextConfig;
