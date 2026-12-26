# Getting Started with ZenRBAC

ZenRBAC is a zero-dependency, isomorphic authorization engine designed to unify permission checks across your entire stack.

---

## Installation

::: code-group

```bash [npm]
npm install zenrbac
```

```bash [pnpm]
pnpm add zenrbac
```

```bash [yarn]
yarn add zenrbac
```

```bash [bun]
bun add zenrbac
```

:::

If you plan to use React components (`<Can />` and `useZenRBAC()`):

::: code-group

```bash [npm]
npm install zenrbac react
```

```bash [pnpm]
pnpm add zenrbac react
```

```bash [yarn]
yarn add zenrbac react
```

```bash [bun]
bun add zenrbac react
```

:::

---

## 1. Quickstart: Using the Universal Factory (`createZenRBAC`)

The recommended way to use ZenRBAC in any application is via `createZenRBAC()`. Configure your stack once, and TypeScript will autocomplete only relevant methods:

```typescript
// src/lib/auth.ts
import { createZenRBAC } from 'zenrbac';

export const auth = createZenRBAC({
  framework: 'express', // or 'fastify' | 'nestjs' | 'nextjs'
  orm: 'prisma',        // or 'drizzle' | 'sequelize' | 'typeorm' | 'supabase' | 'mongoose'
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
auth.can('edit', 'invoice', { amount: 80000 }); // false (condition failed)
auth.can('delete', 'invoice'); // false (strict DENY overrides ALLOW)
```

---

## 2. Dynamic Function Conditions in ABAC

In addition to static JSON conditions (`amount_lte: 50000`), ZenRBAC supports custom JavaScript function conditions for evaluating live runtime context:

```typescript
import { ZenEngine } from 'zenrbac';

const rules = [
  {
    action: 'approve',
    resource: 'expense',
    effect: 'ALLOW',
    // Custom function condition
    condition: (ctx) => {
      const isManager = ctx.user?.role === 'manager';
      const isUnderBudget = ctx.amount <= 10000;
      return isManager && isUnderBudget;
    },
  },
];

const engine = new ZenEngine(rules);

engine.can('approve', 'expense', { user: { role: 'manager' }, amount: 5000 }); // true
engine.can('approve', 'expense', { user: { role: 'developer' }, amount: 5000 }); // false
```

---

## 3. Strict Multi-Tenant Isolation

ZenRBAC enforces zero-leak multi-tenancy. If a rule specifies a `tenantId`, evaluation strictly requires an identical `tenantId` in the context:

```typescript
const rules = [
  { action: 'read', resource: 'project', effect: 'ALLOW', tenantId: 'org_acme' },
];

const engine = new ZenEngine(rules);

engine.can('read', 'project', { tenantId: 'org_acme' }); // true
engine.can('read', 'project', { tenantId: 'org_globex' }); // false
engine.can('read', 'project', {}); // false (Missing tenant is strictly blocked)
```

---

## 4. Evaluation Flowchart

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

## Next Steps

- [Framework Guides](/frameworks/express)
- [Database Query Filtering](/database/orm-filtering)
- [Storage & Role Management](/database/storage-management)
- [Interactive Playground](/playground)
