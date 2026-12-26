import { defineConfig } from 'vitepress';

export default defineConfig({
  base: '/zenrbac/',
  title: 'ZenRBAC',
  description: 'Universal Isomorphic RBAC and Context-Aware Access Control Engine',
  lang: 'en-US',
  cleanUrls: true,
  lastUpdated: true,

  themeConfig: {
    siteTitle: 'ZenRBAC',

    nav: [
      { text: 'Guide', link: '/getting-started' },
      {
        text: 'Frameworks',
        items: [
          { text: 'Express.js', link: '/frameworks/express' },
          { text: 'Next.js', link: '/frameworks/nextjs' },
          { text: 'NestJS', link: '/frameworks/nestjs' },
          { text: 'Fastify', link: '/frameworks/fastify' },
          { text: 'React SPA', link: '/frameworks/react' },
          { text: 'Angular', link: '/frameworks/angular' },
        ],
      },
      {
        text: 'Database',
        items: [
          { text: 'ORM Query Filtering', link: '/database/orm-filtering' },
          { text: 'Storage & Role Management', link: '/database/storage-management' },
        ],
      },
      { text: 'Recipes', link: '/recipes' },
      { text: 'Playground', link: '/playground' },
      { text: 'FAQ', link: '/faq' },
    ],

    sidebar: [
      {
        text: 'Getting Started',
        items: [
          { text: 'Introduction', link: '/getting-started' },
          { text: 'Architecture & Security', link: '/ARCHITECTURE' },
          { text: 'Interactive Playground', link: '/playground' },
        ],
      },
      {
        text: 'Framework Guides',
        items: [
          { text: 'Express.js API', link: '/frameworks/express' },
          { text: 'Next.js (App Router & Actions)', link: '/frameworks/nextjs' },
          { text: 'NestJS Enterprise Guard', link: '/frameworks/nestjs' },
          { text: 'Fastify PreHandler Hook', link: '/frameworks/fastify' },
          { text: 'React Frontend SPA', link: '/frameworks/react' },
          { text: 'Angular (Service, Directive, Guard)', link: '/frameworks/angular' },
        ],
      },
      {
        text: 'Database & Storage',
        items: [
          { text: 'ORM Query Filtering', link: '/database/orm-filtering' },
          { text: 'Storage & Role Management', link: '/database/storage-management' },
        ],
      },
      {
        text: 'Resources & Reference',
        items: [
          { text: 'Real-World Recipes', link: '/recipes' },
          { text: 'Comparison Matrix', link: '/comparison' },
          { text: 'Frequently Asked Questions', link: '/faq' },
          { text: 'Full Scale Overview', link: '/FULL_SCALE_GUIDE' },
        ],
      },
    ],

    search: {
      provider: 'local',
    },

    footer: {
      message: 'Released under the MIT License.',
      copyright: 'Copyright (c) 2026 Aarambh Joshi (World\'s Okeyest Developer)',
    },
  },
});
