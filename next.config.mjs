/** @type {import('next').NextConfig} */

const nextConfig = {
  // basePath: '/api',
  reactCompiler: true,
  async rewrites() {
    return [
      // FIXED: Provide plural API aliases required by exam spec without adding new backend route files.
      { source: "/api/books", destination: "/api/book" },
      { source: "/api/books/:id", destination: "/api/book/:id" },
    ];
  },
};

export default nextConfig;
