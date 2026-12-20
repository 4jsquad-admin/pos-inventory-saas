/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ["@pos/domain"],
  webpack: (config) => {
    // @pos/domain uses ESM-style ".js" imports that point at ".ts" sources.
    config.resolve.extensionAlias = { ".js": [".ts", ".tsx", ".js"] };
    return config;
  },
};
export default nextConfig;
