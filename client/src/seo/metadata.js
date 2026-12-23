export const SITE_NAME = 'Hidden WUBian';
export const SITE_URL = 'https://hiddenwubian.vercel.app';
export const OG_IMAGE_URL = `${SITE_URL}/og-image.png`;

export const WEBSITE_JSON_LD = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: SITE_NAME,
  alternateName: ['Hidden WUBian Chat', 'হিডেন উবিয়ান'],
  url: `${SITE_URL}/`,
  inLanguage: ['en', 'bn'],
  description:
    'Hidden WUBian is a free, anonymous 1-to-1 text chat platform built for university campus students. No accounts, no emails, and no stored chat logs.',
};

export const PAGE_META = {
  '/': {
    title: 'Hidden WUBian - Anonymous 1-to-1 Campus Text Chat',
    description:
      'Hidden WUBian is a free anonymous 1-to-1 text chat for campus students. No email, no account, optional interest matching, and zero stored chat logs.',
    canonical: `${SITE_URL}/`,
    robots: 'index, follow',
    prerender: true,
  },
  '/about': {
    title: 'About Hidden WUBian - Anonymous University Student Chat',
    description:
      'Learn what Hidden WUBian is, how our anonymous 1-to-1 campus text chat works without accounts or emails, and how we keep student conversations safe.',
    canonical: `${SITE_URL}/about`,
    robots: 'index, follow',
    prerender: true,
  },
  '/faq': {
    title: 'FAQ & Help - Hidden WUBian',
    description:
      'Frequently asked questions, community guidelines, moderation filtering, push-to-talk voice privacy, and help for Hidden WUBian anonymous campus chat.',
    canonical: `${SITE_URL}/faq`,
    robots: 'index, follow',
    prerender: true,
  },
  '/rules': {
    title: 'Help & Guidelines - Hidden WUBian',
    description:
      'Read the Hidden WUBian FAQ, help guide, and community guidelines for respectful anonymous campus chat.',
    canonical: `${SITE_URL}/faq`,
    robots: 'index, follow',
    prerender: false,
  },
  '/privacy': {
    title: 'Privacy Policy - Hidden WUBian',
    description:
      'Short, plain-language Privacy Policy for Hidden WUBian: anonymous HttpOnly browser cookies, zero stored chat history, and automatic 30-day report evidence deletion.',
    canonical: `${SITE_URL}/privacy`,
    robots: 'index, follow',
    prerender: true,
  },
  '/gate': {
    title: 'Campus Gate - Hidden WUBian',
    description: 'Verify campus access to enter Hidden WUBian.',
    canonical: `${SITE_URL}/gate`,
    robots: 'noindex, nofollow',
    prerender: false,
  },
  '/chat': {
    title: 'Live Chat - Hidden WUBian',
    description: 'Private anonymous 1-to-1 text chat on Hidden WUBian.',
    canonical: `${SITE_URL}/chat`,
    robots: 'noindex, nofollow',
    prerender: false,
  },
  '/friends': {
    title: 'Friends - Hidden WUBian',
    description: 'Reconnect with earned anonymous campus friends on Hidden WUBian.',
    canonical: `${SITE_URL}/friends`,
    robots: 'noindex, nofollow',
    prerender: false,
  },
  '/archive': {
    title: 'Archive Access - Hidden WUBian',
    description: 'Restricted administration login.',
    canonical: `${SITE_URL}/`,
    robots: 'noindex, nofollow',
    prerender: false,
  },
  '/archive/dashboard': {
    title: 'Archive Dashboard - Hidden WUBian',
    description: 'Restricted administration dashboard.',
    canonical: `${SITE_URL}/`,
    robots: 'noindex, nofollow',
    prerender: false,
  },
};

export function getMetaForPath(pathname) {
  const clean = pathname === '/' ? '/' : pathname.replace(/\/+$/, '');
  return (
    PAGE_META[clean] || {
      title: `${SITE_NAME} - Anonymous Campus Chat`,
      description: PAGE_META['/'].description,
      canonical: `${SITE_URL}/`,
      robots: 'noindex, nofollow',
      prerender: false,
    }
  );
}
