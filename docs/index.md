---
layout: home

hero:
  name: "ZenRBAC"
  text: "Universal Access Control Engine"
  tagline: "Isomorphic, zero-dependency RBAC & ABAC engine for Node.js, Next.js, React, Angular, and ORMs."
  actions:
    - theme: brand
      text: Get Started
      link: /getting-started
    - theme: alt
      text: Framework Guides
      link: /frameworks/express
    - theme: alt
      text: ORM Query Filtering
      link: /database/orm-filtering

features:
  - title: Express.js Guide
    details: Complete production guide with JWT auth, createZenGuard middleware, and ABAC route protection.
    link: /frameworks/express
    linkText: Read Express Guide →

  - title: Next.js Fullstack
    details: App Router, Server Actions, Route Handlers, and client components with zero hydration drift.
    link: /frameworks/nextjs
    linkText: Read Next.js Guide →

  - title: NestJS Enterprise
    details: Clean architecture with @Authorize decorator and ZenRBACGuard (CanActivate) implementation.
    link: /frameworks/nestjs
    linkText: Read NestJS Guide →

  - title: Fastify Integration
    details: High performance preHandler hooks via createFastifyZenGuard for ultra-low latency APIs.
    link: /frameworks/fastify
    linkText: Read Fastify Guide →

  - title: React Frontend SPA
    details: Declarative <Can /> wrapper, useZenRBAC hook, and custom fallback UI handling.
    link: /frameworks/react
    linkText: Read React Guide →

  - title: Angular Integration
    details: Standalone provideZenRBAC, ZenRBACService, *zenCan structural directive, and createZenRouteGuard.
    link: /frameworks/angular
    linkText: Read Angular Guide →

  - title: ORM & Database Filtering
    details: Translate permission rules directly into Prisma, Drizzle, TypeORM, Sequelize, Supabase & Mongo queries.
    link: /database/orm-filtering
    linkText: Read ORM Guide →
---
