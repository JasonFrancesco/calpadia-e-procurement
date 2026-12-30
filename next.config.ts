import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  ...(process.env.VERCEL ? {} : { output: "standalone" }),
  compress: true,
  poweredByHeader: false,
  serverExternalPackages: ["argon2", "pg"],
  experimental: {
    optimizePackageImports: ["@phosphor-icons/react", "@tanstack/react-table"],
    serverActions: {
      bodySizeLimit: "6mb",
    },
  },
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
