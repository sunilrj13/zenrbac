# Database Storage and Role Management Guide

ZenRBAC provides an optional, pluggable database management layer. You can manage roles, assign permissions, create direct user overrides, and attach roles to users directly using ZenRBAC methods without writing manual SQL or database boilerplate.

---

## Architecture: Flexible vs Managed Storage

1. **Flexible Mode (Default):** Bring your own database schema. Pass your permissions array directly to `new ZenEngine(rules)` or provide a custom `loadRules(userId)` callback.
2. **Managed Mode (Optional):** Use ZenRBAC built-in methods (`createRole`, `assignPermission`, `assignUserRole`, `assignUserOverride`) which handle storage, query resolution, and automatic cache invalidation out of the box.

---

## 1. Connecting Real Database Persistence (Prisma)

To persist roles and permissions directly into your actual database (PostgreSQL, MySQL, SQLite, MongoDB), pass your `PrismaClient` to `createZenRBAC`:

```typescript
import { createZenRBAC } from 'zenrbac';
import { prisma } from './db';

export const auth = createZenRBAC({
  framework: 'express',
  orm: 'prisma',
  prisma, // <-- Pass PrismaClient: Real DB persistence active!
});
```

---

## 2. Using the Role Management API

### Creating Roles
```typescript
const managerRole = await auth.createRole({
  name: 'Regional Manager',
  description: 'Can manage team members and approve departmental budgets',
  tenantId: 'org_acme',
});

console.log(managerRole.id); // e.g. "role_9f82a1"
```

### Assigning Permissions with ABAC Conditions
```typescript
await auth.assignPermission({
  roleId: managerRole.id,
  action: 'approve',
  resource: 'budget',
  effect: 'ALLOW',
  condition: {
    amount_lte: 100000,
    department: 'Sales',
  },
  tenantId: 'org_acme',
});
```

### Assigning Roles to Users
```typescript
await auth.assignUserRole({
  userId: 'user_alex',
  roleId: managerRole.id,
  tenantId: 'org_acme',
});
```

### Direct User Permission Overrides (Without Creating Roles)
You can assign specific permissions or explicit personal `DENY` rules directly to an individual user without creating a global role:

```typescript
// Grant a contractor one-time access to a specific document
await auth.assignUserOverride({
  userId: 'usr_contractor',
  action: 'view',
  resource: 'design_specs',
  effect: 'ALLOW',
});

// Or explicitly revoke an inherited permission for one specific user
await auth.assignUserOverride({
  userId: 'usr_restricted',
  action: 'export',
  resource: 'financial_report',
  effect: 'DENY',
});
```

### Evaluating User Permissions
`auth.getUserEngine(userId)` automatically resolves all assigned role permissions plus direct user overrides, and returns a live `ZenEngine` instance:

```typescript
const alexAuth = await auth.getUserEngine('user_alex');

// True: Amount <= 100,000
alexAuth.can('approve', 'budget', { amount: 60000 }); // true

// False: Exceeds assigned permission threshold
alexAuth.can('approve', 'budget', { amount: 150000 }); // false
```

### Automatic Cache Invalidation
Whenever `auth.assignUserRole()`, `auth.revokeUserRole()`, or `auth.assignUserOverride()` is called, ZenRBAC automatically purges the cached permissions for that specific user, ensuring zero latency drift across distributed systems.

---

## 3. Production Database Schema Templates

Use these standardized schema definitions in your database:

### Prisma (`schema.prisma`)
```prisma
model Role {
  id          String       @id @default(uuid())
  name        String
  tenantId    String?
  description String?
  createdAt   DateTime     @default(now())
  permissions Permission[]
  users       UserRole[]

  @@map("zen_roles")
}

model Permission {
  id        String   @id @default(uuid())
  roleId    String
  action    String
  resource  String
  effect    String   @default("ALLOW")
  condition Json?
  tenantId  String?
  role      Role     @relation(fields: [roleId], references: [id], onDelete: Cascade)

  @@map("zen_permissions")
}

model UserRole {
  id        String   @id @default(uuid())
  userId    String
  roleId    String
  tenantId  String?
  role      Role     @relation(fields: [roleId], references: [id], onDelete: Cascade)

  @@unique([userId, roleId])
  @@map("zen_user_roles")
}

model UserOverride {
  id        String   @id @default(uuid())
  userId    String
  action    String
  resource  String
  effect    String   @default("ALLOW")
  condition Json?
  tenantId  String?

  @@map("zen_user_overrides")
}
```

### SQL / PostgreSQL DDL
```sql
CREATE TABLE zen_roles (
    id VARCHAR(64) PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    tenant_id VARCHAR(64),
    description TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE zen_permissions (
    id VARCHAR(64) PRIMARY KEY,
    role_id VARCHAR(64) NOT NULL REFERENCES zen_roles(id) ON DELETE CASCADE,
    action VARCHAR(128) NOT NULL,
    resource VARCHAR(128) NOT NULL,
    effect VARCHAR(16) DEFAULT 'ALLOW',
    condition JSONB,
    tenant_id VARCHAR(64)
);

CREATE TABLE zen_user_roles (
    user_id VARCHAR(64) NOT NULL,
    role_id VARCHAR(64) NOT NULL REFERENCES zen_roles(id) ON DELETE CASCADE,
    tenant_id VARCHAR(64),
    PRIMARY KEY (user_id, role_id)
);

CREATE TABLE zen_user_overrides (
    id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    action VARCHAR(128) NOT NULL,
    resource VARCHAR(128) NOT NULL,
    effect VARCHAR(16) DEFAULT 'ALLOW',
    condition JSONB,
    tenant_id VARCHAR(64)
);
```


### Cache invalidation in multi-instance deployments

ZenRBAC's resolver separates cache entries by user and tenant and avoids caching rules containing JavaScript functions. `invalidateAll()` updates a shared namespace-version key (with a long-lived TTL) in the configured cache store. All application instances must use the same shared cache backend and `keyPrefix` to observe global invalidation.

### Tenant-aware Prisma user-role uniqueness

The built-in Prisma adapter defaults to the conventional `userId_roleId` unique selector for `upsert`. If your schema permits the same user-role pair in multiple tenants, provide `prismaUserRoleUniqueWhere` to `createZenRBAC()` so the selector matches your Prisma compound unique key:

```ts
const auth = createZenRBAC({
  prisma,
  prismaUserRoleUniqueWhere: (assignment) => ({
    userId_roleId_tenantId: {
      userId: assignment.userId,
      roleId: assignment.roleId,
      tenantId: assignment.tenantId,
    },
  }),
});
```

The compound selector name must exactly match the one generated by your Prisma schema. The in-memory adapter supports tenant-specific assignments directly.


### Tenant-aware Prisma user-role uniqueness

If user-role assignments include `tenantId`, configure `userRoleUniqueWhere` with the composite unique selector defined by your Prisma schema. ZenRBAC rejects tenant-scoped assignments without this callback rather than silently upserting against a potentially cross-tenant `userId_roleId` key.

```ts
const storage = new PrismaStorageAdapter({
  prisma,
  userRoleUniqueWhere: (assignment) => ({
    userId_roleId_tenantId: {
      userId: assignment.userId,
      roleId: assignment.roleId,
      tenantId: assignment.tenantId,
    },
  }),
});
```

Use the exact generated Prisma unique selector name from your schema.

### Shared cache invalidation

`CachedZenEngineResolver.invalidateAll()` is asynchronous. Await it when invalidating permissions. When multiple application instances share the same cache backend (for example Redis), they share a namespace-version key, so invalidation by one instance causes the others to use fresh cache keys on their next lookup. Each instance must use the same `keyPrefix` and shared cache backend.
