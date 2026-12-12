/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ['@sparticuz/chromium', 'puppeteer-core'],
  // the Chromium binary is loaded by path at runtime, so tell Vercel to ship it with the PDF route
  outputFileTracingIncludes: { '/api/invoices/[id]/pdf': ['./node_modules/@sparticuz/chromium/bin/**'] },
  eslint: { ignoreDuringBuilds: true },
};
export default nextConfig;
