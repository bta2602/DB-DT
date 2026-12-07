import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  devIndicators: false,
  images: {
    remotePatterns: [new URL('https://aiu.kz/media/photos/2022/03/04/1H7A7990_1-min.jpg')],
  },
  outputFileTracingExcludes: { '/*': ['./.studyhub/**/*', './.git/**/*'] },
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
