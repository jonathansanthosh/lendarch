import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["tesseract.js", "node-llama-cpp", "mupdf", "sharp", "heic-convert", "mammoth"],
};

export default nextConfig;
