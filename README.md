# ZenRBAC

[![npm version](https://img.shields.io/npm/v/zenrbac.svg)](https://www.npmjs.com/package/zenrbac)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](https://opensource.org/license/mit)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-blue.svg)](https://www.typescriptlang.org)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](https://www.npmjs.com/package/zenrbac)

> Universal, Isomorphic RBAC and Context-Aware (ABAC) Access Control Engine for Modern JavaScript and TypeScript.
> Zero runtime dependencies. Runs identically in Node.js Backends (Express, Fastify, NestJS), Next.js (App Router and Server Actions), React & Angular Frontend SPAs, and ORM Query Builders.

---

## Table of Contents

1. [Features](#features)
2. [Installation](#installation)
3. [Universal Factory (`createZenRBAC`)](#universal-factory-createzenrbac)
4. [Decision Pipeline](#decision-pipeline)
5. [Core Concepts](#core-concepts)
   - [Rule Definition](#1-rule-definition)
   - [Strict DENY Priority](#2-strict-deny-priority)
   - [Pattern and Wildcard Matching](#3-pattern-and-wildcard-matching)
   - [Multi-Tenancy Isolation](#4-multi-tenancy-isolation)
6. [ABAC Guide and Suffix Operators](#abac-guide-and-suffix-operators)
7. [Database and ORM Query Adapters](#database-and-orm-query-adapters)
8. [Database Storage and Role Management](#database-storage-and-role-management)
9. [Framework Integration Guides](#framework-integration-guides)
10. [Audit and Explainability](#audit-and-explainability)
11. [Author and License](#author-and-license)

---

## Features

- Zero Drift: Write permission logic once; share rule sets between backend and frontend.
- Zero Runtime Dependencies: Core evaluation uses no third-party runtime packages.
- Native ORM Query Adapters: Direct query generation for Prisma, Drizzle, TypeORM, Sequelize, Supabase, and MongoDB.
- Pluggable Database Storage: Built-in role creation, permission assignment, and user override management with Prisma support.
- Tenant-Scoped Rules: Permission rules can be scoped to a tenant; business queries must also apply your validated tenant predicate.
- Dynamic Function Conditions: Supports custom runtime JavaScript function conditions alongside declarative JSON operators.
- Strict DENY Enforcement: Explicit DENY rules always override ALLOW rules.
- Optional TTL Caching: Built-in in-memory cache with a pluggable CacheStore interface for Redis or other stores.

---

## Security defaults (read this)

- **Superadmin**: never inferred from `user.isSuperAdmin`. Pass an explicit `isSuperAdmin(user, req)` callback that verifies the claim server-side.
- **Tenant ID**: never read from `x-tenant-id` or other request headers. Provide `resolveTenantId` from authenticated state, or rely on `user.tenantId` only.
- **DENY wins**: explicit DENY always overrides ALLOW. Tenant-scoped DENY rules also apply when the context has no tenant (fail closed).
- **ORM filters**: fail closed when a matching DENY exists, when conditions are functions, or when a reference cannot be resolved. Always combine with your own tenant column predicate.

See the [FAQ](./docs/faq.md) for examples.

---

## Installation

```bash
# npm
npm install zenrbac

# pnpm
pnpm add zenrbac

# yarn
yarn add zenrbac

# bun
bun add zenrbac
```

If using React components:
```bash
npm install zenrbac react
```

---

## Universal Factory (`createZenRBAC`)

Configure your application stack once. TypeScript automatically restricts autocomplete suggestions strictly to your selected framework and ORM:

```typescript
import { createZenRBAC } from 'zenrbac';

export const auth = createZenRBAC({
  framework: 'express', // Autocompletes auth.guard as Express middleware
  orm: 'prisma',        // Autocompletes auth.toWhere as Prisma query
  defaultRules: [
    'invoice:read',
    {
      action: 'edit',
      resource: 'invoice',
      effect: 'ALLOW',
      condition: { amount_lte: 50000 },
    },
    {
      action: 'delete',
      resource: 'invoice',
      effect: 'DENY',
    },
  ],
});

// Immediate evaluation
auth.can('read', 'invoice'); // true
auth.can('edit', 'invoice', { amount: 30000 }); // true
auth.can('delete', 'invoice'); // false
```

---

## Decision Pipeline

```mermaid
flowchart TD
    Req([Evaluation Request: action, resource, context]) --> Super{isSuperAdmin?}
    Super -- Yes --> Allow[ALLOW: Superadmin Bypass]
    Super -- No --> DenyCheck{Matches any DENY rule?}
    DenyCheck -- Yes --> Deny[DENY: Explicit Deny]
    DenyCheck -- No --> AllowCheck{Matches any ALLOW rule?}
    AllowCheck -- Yes --> TenantCheck{Tenant Match?}
    TenantCheck -- No --> NextRule[Check Next Rule]
    TenantCheck -- Yes --> CondCheck{Has Condition?}
    CondCheck -- No --> Allow
    CondCheck -- Yes --> EvalCond{Condition Passed?}
    EvalCond -- Yes --> Allow
    EvalCond -- No --> NextRule
    NextRule --> AllowCheck
    AllowCheck -- No --> DefaultDeny[DENY: Default Deny]
```

---

## Core Concepts

### 1. Rule Definition

Rules can be defined as simple strings ("resource:action"), structured objects with JSON conditions, or dynamic JavaScript functions:

```typescript
import { PermissionRule } from 'zenrbac';

const rules: PermissionRule[] = [
  'invoice:read',
  {
    action: 'edit',
    resource: 'invoice',
    effect: 'ALLOW',
    condition: { amount_lte: 50000 },
  },
  {
    action: 'approve',
    resource: 'budget',
    effect: 'ALLOW',
    condition: (ctx) => ctx.user?.isManager && ctx.isWorkingHours,
  },
  {
    action: 'delete',
    resource: 'invoice',
    effect: 'DENY',
  },
];
```

### 2. Strict DENY Priority

ZenRBAC evaluates all DENY rules first. If any matching rule explicitly forbids an action, the check returns false:

```typescript
const rules = [
  { action: '*', resource: '*', effect: 'ALLOW' },
  { action: 'delete', resource: 'user', effect: 'DENY' },
];

const auth = new ZenEngine(rules);

auth.can('update', 'user'); // true
auth.can('delete', 'user'); // false
```

### 3. Strict Multi-Tenancy Isolation

If a rule is tagged with a `tenantId`, evaluation strictly requires an identical `tenantId` in the context. Missing or mismatched tenants are strictly blocked:

```typescript
const rules = [
  { action: 'read', resource: 'doc', tenantId: 'org_acme' },
];

const auth = new ZenEngine(rules);

auth.can('read', 'doc', { tenantId: 'org_acme' }); // true
auth.can('read', 'doc', { tenantId: 'org_globex' }); // false
auth.can('read', 'doc', {}); // false (Missing tenant blocked)
```

**Important:** `tenantId` scopes which permission rules apply. It does not automatically add a tenant predicate to your invoice/document database query. Always constrain business-table queries using a tenant ID obtained from trusted, authenticated server-side context. The Express/Fastify guards do not trust `x-tenant-id` headers or route parameters by default; configure `resolveTenantId` if your application validates tenant selection through another mechanism.

---

## Database Storage and Role Management

Manage roles, permissions, and direct user overrides with real database persistence:

```typescript
import { createZenRBAC } from 'zenrbac';
import { prisma } from './db';

const auth = createZenRBAC({
  framework: 'express',
  orm: 'prisma',
  prisma, // Real DB persistence active
});

// 1. Create Role
const role = await auth.createRole({ name: 'Finance Lead' });

// 2. Assign Permission
await auth.assignPermission({
  roleId: role.id,
  action: 'approve',
  resource: 'invoice',
  effect: 'ALLOW',
  condition: { amount_lte: 100000 },
});

// 3. Assign Role to User
await auth.assignUserRole({ userId: 'usr_123', roleId: role.id });

// 4. Direct User Override (Without creating a role)
await auth.assignUserOverride({
  userId: 'usr_freelancer',
  action: 'view',
  resource: 'design_specs',
  effect: 'ALLOW',
});

// 5. Load Live Engine for User
const userAuth = await auth.getUserEngine('usr_123');
userAuth.can('approve', 'invoice', { amount: 80000 }); // true
```

---

## Framework Integration Guides

- [Express.js Production Guide](docs/frameworks/express.md)
- [Next.js Fullstack Guide](docs/frameworks/nextjs.md)
- [NestJS Enterprise Guide](docs/frameworks/nestjs.md)
- [Fastify Production Guide](docs/frameworks/fastify.md)
- [React SPA Guide](docs/frameworks/react.md)
- [Angular Guide (Service, Directive, Guard)](docs/frameworks/angular.md)
- [Database Query Filtering](docs/database/orm-filtering.md)
- [Database Storage & Role Management](docs/database/storage-management.md)
- [Real-World Recipes](docs/recipes.md)
- [Comparison Matrix](docs/comparison.md)
- [Frequently Asked Questions](docs/faq.md)

---

## Author and License

- **Author**: Aarambh Joshi (World's Okayest Developer)
- **License**: MIT
