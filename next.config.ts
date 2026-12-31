import type { NextConfig } from "next";

function getEnvStorageHostname(): string | null {
  const endpoint =
    process.env.AWS_ENDPOINT_URL_S3 || process.env.NEXT_PUBLIC_AWS_ENDPOINT_URL_S3;
  if (!endpoint) return null;
  try {
    return new URL(endpoint).hostname;
  } catch {
    return null;
  }
}

const baseImageHosts = [
  "br-orange-grass-b3v7tt3o.storage.c-4.ap-southeast-1.aws.neon.tech",
  "*.storage.c-4.ap-southeast-1.aws.neon.tech",
];

const envStorageHost = getEnvStorageHostname();
const imageHosts = envStorageHost
  ? Array.from(new Set([...baseImageHosts, envStorageHost]))
  : baseImageHosts;

const nextConfig: NextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ["@prisma/client", "@xenova/transformers", "js-tiktoken"],
  images: {
    remotePatterns: imageHosts.map((hostname) => ({
      protocol: "https" as const,
      hostname,
    })),
  },
  async headers() {
    return [
      {
        source: "/widget.js",
        headers: [
          { key: "Content-Type", value: "text/javascript; charset=utf-8" },
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Access-Control-Allow-Methods", value: "GET, OPTIONS, HEAD" },
          {
            key: "Cache-Control",
            value: "public, max-age=300, stale-while-revalidate=86400",
          },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Timing-Allow-Origin", value: "*" },
        ],
      },
    ];
  },
};

export default nextConfig;
