import type { NextConfig } from "next";

// The create-next-app TypeScript + Tailwind scaffold, trimmed: the
// scaffold's `cacheComponents` / `partialPrefetching` flags are removed
// because they reject the `dynamic` / `runtime` segment config the BFF
// route needs (ARCH: `dynamic = "force-dynamic"`, Node runtime, no
// Suspense). Tailwind runs through Turbopack's built-in pipeline, so
// there is no PostCSS config file.
const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
