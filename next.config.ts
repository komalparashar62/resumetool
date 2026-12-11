import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Lets a second instance (e.g. a design preview with test data) run beside the normal one without sharing build output.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Native / file-reading packages must run as plain Node modules, not bundled.
  serverExternalPackages: ["better-sqlite3", "pdfkit", "unpdf", "mammoth", "docx", "nodemailer", "dejavu-fonts-ttf"],
  poweredByHeader: false,
  // Read from disk by path at runtime, so hosted builds (e.g. Vercel) must be told to ship them:
  // database migrations and the fonts used for PDF exports.
  outputFileTracingIncludes: {
    "/**": ["./drizzle/**/*", "./node_modules/dejavu-fonts-ttf/ttf/DejaVuSans.ttf", "./node_modules/dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf", "./node_modules/dejavu-fonts-ttf/ttf/DejaVuSans-Oblique.ttf", "./node_modules/dejavu-fonts-ttf/ttf/DejaVuSans-BoldOblique.ttf"],
  },
  experimental: {
    serverActions: { bodySizeLimit: "12mb" },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ];
  },
};

export default nextConfig;
