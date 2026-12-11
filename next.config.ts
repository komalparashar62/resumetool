import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Lets a second instance (e.g. a design preview with test data) run beside the normal one without sharing build output.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Native / file-reading packages must run as plain Node modules, not bundled.
  serverExternalPackages: ["better-sqlite3", "pdfkit", "unpdf", "mammoth", "docx", "nodemailer", "dejavu-fonts-ttf"],
  poweredByHeader: false,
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
