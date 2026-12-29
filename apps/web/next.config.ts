import type { NextConfig } from "next";

/** Every response is cross-origin isolated, which WebAssembly threads need in later phases. */
const securityHeaders = [
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  transpilePackages: ["@howlsai/engine", "@howlsai/presets"],
  // Merged modules can run twice if they import each other in circles, as those of mediabunny do.
  // It then no longer recognises its own objects, and no file can be read.
  experimental: { turbopackScopeHoisting: false },
  headers: () => Promise.resolve([{ source: "/:path*", headers: securityHeaders }]),
};

export default nextConfig;
