import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // The dataset sits outside the app folder (../data/bridges). Ship it with
  // every server route on deploy; it is read-only.
  outputFileTracingRoot: new URL("..", import.meta.url).pathname,
  outputFileTracingIncludes: {
    "/*": [
      "../data/bridges/bridges.sqlite",
      "../data/bridges/docs/**/*.pdf",
      "./src/generated/model.json",
      "./src/generated/doc-index.json",
      "./src/generated/docs/*.json",
    ],
  },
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
