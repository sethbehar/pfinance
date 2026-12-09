import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Local single-user app: no telemetry-style features, no image optimisation service.
  poweredByHeader: false,
  images: { unoptimized: true },
  serverExternalPackages: ["@neondatabase/serverless", "yahoo-finance2"],
};

export default nextConfig;
