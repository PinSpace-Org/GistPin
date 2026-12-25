import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  // Required for infrastructure/docker/frontend.Dockerfile static export (COPY /app/out).
  images: { unoptimized: true },
  output: "export",
  outputFileTracingRoot: path.join(__dirname),
};

export default nextConfig;
