import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["tesseract.js", "node-llama-cpp"],
};

export default nextConfig;
