/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ['@pdh/protocol'],
  async redirects() {
    return [
      {
        source: '/main',
        destination: '/play',
        permanent: false,
      },
      {
        source: '/online',
        destination: '/play',
        permanent: false,
      },
    ];
  },
};

module.exports = nextConfig;
