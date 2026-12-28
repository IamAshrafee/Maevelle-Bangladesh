import os from 'node:os';
import type { NextConfig } from 'next';

function getAllowedDevOrigins(): string[] {
  const origins = new Set<string>(['localhost', '127.0.0.1']);

  if (process.env.ALLOWED_DEV_ORIGINS) {
    for (const origin of process.env.ALLOWED_DEV_ORIGINS.split(',')) {
      const trimmed = origin.trim();
      if (trimmed) origins.add(trimmed);
    }
  }

  if (process.env.AUTH_TRUSTED_ORIGINS) {
    for (const item of process.env.AUTH_TRUSTED_ORIGINS.split(',')) {
      const trimmed = item.trim();
      if (!trimmed) continue;
      try {
        const url = new URL(trimmed);
        if (url.hostname) origins.add(url.hostname);
      } catch {
        const host = trimmed
          .replace(/^https?:\/\//, '')
          .split(':')[0]
          .split('/')[0];
        if (host) origins.add(host);
      }
    }
  }

  try {
    const interfaces = os.networkInterfaces();
    for (const iface of Object.values(interfaces)) {
      if (!iface) continue;
      for (const net of iface) {
        if (
          (net.family === 'IPv4' || (net as { family: string | number }).family === 4) &&
          !net.internal
        ) {
          origins.add(net.address);
        }
      }
    }
  } catch {
    // Ignore interface resolution errors
  }

  return Array.from(origins);
}

const nextConfig: NextConfig = {
  allowedDevOrigins: getAllowedDevOrigins(),
  basePath: '/admin',
  output: 'standalone',
  images: {
    unoptimized: true,
  },
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'Content-Security-Policy', value: "object-src 'none'; base-uri 'self'; frame-ancestors 'self'" },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
      ],
    }];
  },
  async redirects() {
    return [
      {
        source: '/',
        destination: '/admin',
        basePath: false,
        permanent: false,
      },
    ];
  },
  async rewrites() {
    const api =
      process.env.NODE_ENV === 'development'
        ? new URL(process.env.ADMIN_INTERNAL_API_URL ?? 'http://localhost:3002').origin
        : 'http://localhost:3002';
    return [
      {
        source: '/api/:path*',
        destination: `${api}/:path*`,
        basePath: false,
      },
    ];
  },
};

export default nextConfig;
