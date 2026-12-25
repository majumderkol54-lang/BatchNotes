import type { NextConfig } from "next";

const backendOrigin = (process.env.BACKEND_URL || "http://127.0.0.1:8000").replace(/\/$/, "");
const isStaticExport = process.env.NETLIFY === "true" || process.env.STATIC_EXPORT === "true";
const buildId =
  process.env.NEXT_PUBLIC_BUILD_ID ||
  process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ||
  String(Date.now());

const nextConfig: NextConfig = isStaticExport
  ? {
      output: "export",
      trailingSlash: true,
      env: {
        NEXT_PUBLIC_BUILD_ID: buildId,
      },
      images: {
        unoptimized: true,
      },
    }
  : {
      env: {
        NEXT_PUBLIC_BUILD_ID: buildId,
      },
      async rewrites() {
        return [
          {
            source: "/api/v1/:path*",
            destination: `${backendOrigin}/api/v1/:path*`,
          },
        ];
      },
    };

export default nextConfig;
