import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  devIndicators: false,
  outputFileTracingExcludes: { '/*': ['./.studyhub/**/*', './.git/**/*'] },
  async headers() {
    return [
      {
        source: '/records/:token',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Cache-Control', value: 'private, no-store' },
        ],
      },
    ];
  },
  async redirects() {
    return [
      { source: '/studyhub/index.html', destination: '/', permanent: false },
      { source: '/studyhub', destination: '/', permanent: false },
    ];
  },
  turbopack: {
    root: process.cwd(),
  },
};

export default nextConfig;
