import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1"],
  cacheComponents: true,
  partialPrefetching: true,
  reactCompiler: true,
  typedRoutes: false,
  serverExternalPackages: ["pg"],
  experimental: { agentUpgrade: false },
};

export default nextConfig;
