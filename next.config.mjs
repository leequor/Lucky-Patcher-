const nextConfig = {
  outputFileTracingRoot: process.cwd(),
  experimental: {
    cpus: 1,
    webpackMemoryOptimizations: true,
  },
};

export default nextConfig;
