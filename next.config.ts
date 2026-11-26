import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  outputFileTracingIncludes: {
    "/api/portal/workbook": ["./src/templates/excels/**/*"],
  },
};

export default nextConfig;
