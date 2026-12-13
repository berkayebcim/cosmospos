import type { MetadataRoute } from 'next';

/** Marketing pages are indexable; panels, guest QR pages and auth flows are not. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: [
        '/app',
        '/admin',
        '/q/',
        '/garson',
        '/mutfak',
        '/login',
        '/account',
        '/accept-invite',
        '/reset-password',
        '/forgot-password',
      ],
    },
  };
}
