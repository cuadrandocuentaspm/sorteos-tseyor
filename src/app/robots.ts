import type { MetadataRoute } from 'next';
import { getSiteUrl } from '@/lib/env';

export default function robots(): MetadataRoute.Robots {
  const siteUrl = getSiteUrl();
  // Never expose ADMIN_ROUTE_SLUG here so the private panel remains unmapped.
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/estadisticas'],
        disallow: ['/admin', '/_private-panel', '/internal-panel', '/api/'],
      },
    ],
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
