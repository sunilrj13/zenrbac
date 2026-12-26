# Frequently Asked Questions (FAQ)

### Is ZenRBAC safe to run on the frontend?
Yes, for UI presentation logic. Running ZenRBAC in React controls which buttons, links, or components are visible. However, always enforce the exact same ZenRBAC rules in your backend API or server actions, because client-side state can be modified by the user.

### Do I need Redis to use caching?
No. ZenRBAC includes a built-in, zero-dependency in-memory cache store (`MemoryCacheStore`) with TTL support out of the box. If you run a distributed multi-node server cluster and want shared caching, you can pass a custom Redis client wrapper to `CachedZenEngineResolver`.

### How does strict DENY priority work?
When evaluating permissions, ZenRBAC inspects all matching `DENY` rules before checking any `ALLOW` rules. If an action matches a `DENY` rule (and its condition evaluates to true), access is denied immediately, even if a wildcard `*` allow rule exists.

### Can I evaluate deep nested object properties?
Yes. ZenRBAC supports dot-notation path traversal (such as `resource.owner.id` or `user.department.code`). It also safely protects against prototype pollution attacks during path traversal.

### Does ZenRBAC support multi-tenant SaaS applications?
Yes. Every permission rule can be tagged with a `tenantId`. ZenRBAC enforces strict tenant isolation: if a rule specifies a `tenantId`, evaluation requires the context to provide a matching `tenantId`. A context missing `tenantId` cannot match tenant-scoped rules.

### Can I write arbitrary JavaScript condition functions?
Yes. In addition to declarative JSON conditions, ZenRBAC allows conditions to be JavaScript functions:
```typescript
{
  action: 'document:sign',
  condition: ({ user, resource }) => {
    return user.certificationLevel >= 3 && resource.status === 'PENDING_REVIEW';
  }
}
```

### Can I store roles and permissions in a real database?
Yes. ZenRBAC provides `RoleManagementAdapter`, with `MemoryStorageAdapter` for testing and `PrismaStorageAdapter` for production SQL databases (PostgreSQL, MySQL, SQLite, SQL Server). Pass your Prisma client into `createZenRBAC({ storage: { type: 'prisma', prisma } })` and all role creation, permission assignment, and user resolution will persist to your database.

### What are Direct User Overrides?
User overrides let you grant (ALLOW) or revoke (DENY) a specific permission for an individual user without creating a special one-off role. User overrides take precedence during engine resolution.

### If an Admin assigns roles & permissions in the Database, why do I still guard routes in code?
Think of database permissions as **making the keys**, and route guards as **putting the lock on the door**:
1. **The Database (The Key):** The Admin decides which keys a user holds (e.g., `user:create`, `invoice:delete`).
2. **The Route Guard (The Lock):** The endpoint `POST /api/users` must declare which key is required to enter (`createZenGuard('user:create')`). Without this lock on the endpoint, anyone could access the route regardless of what keys they hold!
3. **The Big Benefit:** Once the lock is on the door, **you never touch the code again**. When the Admin revokes or assigns a role in the dashboard, the route automatically starts enforcing the new permissions immediately.

### Why do we format permissions as `resource:action` (e.g. `user:create`)?
1. **Avoid Naming Conflicts:** In large applications, many entities have a "create" operation. `user:create` vs `invoice:create` prevents ambiguity.
2. **Wildcard Support:** Tagging by resource allows powerful wildcards: `user:*` gives access to create, read, update, and delete all user records in a single line.
3. **Industry Standard:** This matches conventions used by AWS IAM (`s3:GetObject`), GitHub (`repo:write`), and Auth0. (Note: ZenRBAC also supports plain strings like `'CREATE_USER'` or separated arguments `can('create', 'user')` if you prefer).

### Can I protect all routes automatically without writing guards on every endpoint?
Yes. You can use a **Centralized Route Registry** middleware that maps HTTP routes to required permissions automatically, so developers never write manual `can()` checks inside controller logic. See the [Express Guide](/frameworks/express#centralized-zero-code-route-registry) for code examples.


### Does ZenRBAC automatically scope database queries to the current tenant?

No. Rule `tenantId` controls rule applicability, not the tenant column on your business records. Add a tenant predicate using a tenant ID obtained from trusted, authenticated server-side context. The Express/Fastify guards do not trust `x-tenant-id` or route parameters by default; provide `resolveTenantId` when you have a validated tenant resolution flow.

### How does superadmin elevation work?

ZenRBAC **never** elevates privileges from a `user.isSuperAdmin` flag on the request object. You must pass an explicit `isSuperAdmin(user, req)` callback that verifies the claim server-side (for example from a signed session, database flag, or identity provider claim). If the callback is omitted, the user is treated as a normal principal.

```typescript
const auth = createZenRBAC({
  framework: 'express',
  isSuperAdmin: (user) => user?.role === 'platform_admin', // server-verified only
  resolveTenantId: (req, user) => user.tenantId,           // never from headers
});
```

### How should I resolve the current tenant?

Always provide `resolveTenantId` and base it on authenticated server-side state (session, JWT claim, membership table). Guards do **not** read `x-tenant-id` or other request headers by default. Without `resolveTenantId`, only `user.tenantId` from the authenticated user record is used.
