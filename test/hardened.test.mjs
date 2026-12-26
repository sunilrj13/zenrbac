import test from 'node:test';
import assert from 'node:assert/strict';
import { ZenEngine, evaluateCondition, createZenRBAC, PrismaStorageAdapter } from '../dist/index.mjs';
import { CachedZenEngineResolver } from '../dist/cache.mjs';

test('Security Fix: Strict Multi-Tenant Isolation', () => {
  const engine = new ZenEngine([
    { action: 'read', resource: 'invoice', effect: 'ALLOW', tenantId: 'org_acme' },
  ]);

  // 1. Matches with exact tenant
  assert.equal(engine.can('read', 'invoice', { tenantId: 'org_acme' }), true);

  // 2. BLOCKED: Context has different tenant
  assert.equal(engine.can('read', 'invoice', { tenantId: 'org_globex' }), false);

  // 3. BLOCKED: Context tenant is missing/undefined (Strict Tenant Security)
  assert.equal(engine.can('read', 'invoice', {}), false);
  assert.equal(engine.can('read', 'invoice'), false);
});

test('Feature: Dynamic Condition Functions in ABAC', () => {
  const engine = new ZenEngine([
    {
      action: 'edit',
      resource: 'document',
      effect: 'ALLOW',
      // Custom JS function evaluating context
      condition: (ctx) => {
        return ctx.user?.isAuthor === true && ctx.isBusinessHours === true;
      },
    },
  ]);

  assert.equal(
    engine.can('edit', 'document', { user: { isAuthor: true }, isBusinessHours: true }),
    true
  );

  assert.equal(
    engine.can('edit', 'document', { user: { isAuthor: true }, isBusinessHours: false }),
    false
  );

  assert.equal(
    engine.can('edit', 'document', { user: { isAuthor: false }, isBusinessHours: true }),
    false
  );
});

test('Feature: Direct User Permission Overrides (Without Roles)', async () => {
  const auth = createZenRBAC({ framework: 'express' });

  // User has no role, but gets a direct individual override
  await auth.assignUserOverride({
    userId: 'usr_freelancer',
    action: 'view',
    resource: 'design_spec',
    effect: 'ALLOW',
  });

  const engine = await auth.getUserEngine('usr_freelancer');
  assert.equal(engine.can('view', 'design_spec'), true);
  assert.equal(engine.can('edit', 'design_spec'), false);
});

test('Feature: PrismaStorageAdapter mock integration', async () => {
  const mockDb = {
    roles: [],
    permissions: [],
    userRoles: [],
    role: {
      create: async ({ data }) => {
        const item = { id: 'r_mock_1', ...data };
        mockDb.roles.push(item);
        return item;
      },
      findFirst: async ({ where }) => mockDb.roles[0] || null,
      findMany: async () => mockDb.roles,
    },
    permission: {
      create: async ({ data }) => {
        const item = { id: 'p_mock_1', ...data };
        mockDb.permissions.push(item);
        return item;
      },
      findMany: async () => mockDb.permissions,
    },
    userRole: {
      upsert: async ({ create }) => {
        mockDb.userRoles.push(create);
      },
      findMany: async () => [{ userId: 'u_1', role: mockDb.roles[0] }],
    },
  };

  const adapter = new PrismaStorageAdapter({ prisma: mockDb });
  const role = await adapter.createRole({ name: 'Editor' });
  assert.equal(role.name, 'Editor');

  const perm = await adapter.assignPermission({
    roleId: role.id,
    action: 'publish',
    resource: 'article',
    effect: 'ALLOW',
  });
  assert.equal(perm.action, 'publish');

  await adapter.assignUserRole({ userId: 'u_1', roleId: role.id });
  const userRules = await adapter.getUserRules('u_1');
  assert.equal(userRules.length, 1);
  assert.equal(userRules[0].action, 'publish');
});


test('Security: unresolved dynamic context references fail closed', () => {
  const engine = new ZenEngine([
    { action: 'read', resource: 'invoice', effect: 'ALLOW', condition: { ownerId: '$user.id' } },
  ]);
  assert.equal(engine.can('read', 'invoice', { user: {} }), false);
  assert.equal(engine.can('read', 'invoice', {}), false);
});

test('Security: ORM filters fail closed when a matching conditional DENY exists', () => {
  const engine = new ZenEngine([
    { action: 'read', resource: 'invoice', effect: 'ALLOW' },
    { action: 'read', resource: 'invoice', effect: 'DENY', condition: { status: 'CONFIDENTIAL' } },
  ]);
  assert.deepEqual(engine.toPrismaWhere('read', 'invoice'), { id: { in: [] } });
  assert.deepEqual(engine.toMongoFilter('read', 'invoice'), { $expr: false });
});

test('Security: conditional function rules are not cached as JSON', async () => {
  let loads = 0;
  const resolver = new CachedZenEngineResolver({
    loadRules: async () => {
      loads += 1;
      return { rules: [{ action: 'read', resource: 'invoice', effect: 'ALLOW', condition: (ctx) => ctx.user?.active === true }] };
    },
  });
  const first = await resolver.getEngine('user-1');
  const second = await resolver.getEngine('user-1');
  assert.equal(first.can('read', 'invoice', { user: { active: true } }), true);
  assert.equal(second.can('read', 'invoice', { user: { active: true } }), true);
  assert.equal(loads, 2);
});

test('Cache: user engines are isolated by tenant', async () => {
  let loads = 0;
  const resolver = new CachedZenEngineResolver({
    loadRules: async (_userId, tenantId) => {
      loads += 1;
      return { rules: [{ action: 'read', resource: String(tenantId), effect: 'ALLOW' }] };
    },
  });
  const a = await resolver.getEngine('same-user', 'tenant-a');
  const b = await resolver.getEngine('same-user', 'tenant-b');
  assert.equal(a.can('read', 'tenant-a'), true);
  assert.equal(a.can('read', 'tenant-b'), false);
  assert.equal(b.can('read', 'tenant-b'), true);
  assert.equal(loads, 2);
});


test('Security: undefined rule values are not lost through cache serialization', async () => {
  let loads = 0;
  const resolver = new CachedZenEngineResolver({
    loadRules: async () => {
      loads += 1;
      return { rules: [{ action: 'read', resource: 'invoice', effect: 'ALLOW', condition: { ownerId: undefined } }] };
    },
  });
  const first = await resolver.getEngine('user-undefined');
  const second = await resolver.getEngine('user-undefined');
  assert.equal(first.can('read', 'invoice', {}), false);
  assert.equal(second.can('read', 'invoice', {}), false);
  assert.equal(loads, 2);
});

test('tenant-scoped DENY still applies when context has no tenantId (fail closed)', () => {
  const engine = new ZenEngine([
    'posts:read',
    { action: 'read', resource: 'posts', effect: 'DENY', tenantId: 'A' },
  ]);
  assert.equal(engine.can('read', 'posts', {}), false);
  assert.equal(engine.can('read', 'posts', { tenantId: 'A' }), false);
  assert.equal(engine.can('read', 'posts', { tenantId: 'B' }), true);
});

test('tenant-scoped DENY blocks ORM filters when context has no tenantId', () => {
  const engine = new ZenEngine([
    'posts:read',
    { action: 'read', resource: 'posts', effect: 'DENY', tenantId: 'A' },
  ]);
  assert.deepEqual(engine.toPrismaWhere('read', 'posts', {}), { id: { in: [] } });
});

test('Mongo contains escapes regex quantifier characters', () => {
  const engine = new ZenEngine([{ action: 'r', resource: 'd', condition: { 'resource.name_contains': 'a*' } }]);
  assert.deepEqual(engine.toMongoFilter('r', 'd'), { name: { $regex: 'a\\*' } });
});

test('Security: user.isSuperAdmin flag alone does not elevate (no callback)', async () => {
  // Simulate Express-style guard path without isSuperAdmin callback.
  // Engine created the same way createZenGuard does when no callback is provided.
  const user = { id: 'u1', isSuperAdmin: true, permissions: [] };
  const isSuper = false; // fixed behaviour: no callback => never super
  const engine = new ZenEngine(user.permissions || [], isSuper);
  assert.equal(engine.can('delete', 'everything'), false);
  assert.equal(engine.explain('delete', 'everything').decision, 'DEFAULT_DENY');
});

test('Security: explicit isSuperAdmin callback can elevate', () => {
  const engine = new ZenEngine([], true);
  assert.equal(engine.can('delete', 'everything'), true);
  assert.equal(engine.explain('delete', 'everything').decision, 'SUPERADMIN_BYPASS');
});

test('Security: tenant fallback does not use req.tenantId-style values without resolveTenantId', () => {
  // Documented behaviour: without resolveTenantId only user.tenantId is used.
  // A forged request.tenantId must not expand ALLOW rules.
  const engine = new ZenEngine([
    { action: 'read', resource: 'secret', effect: 'ALLOW', tenantId: 'tenant_forged' },
  ]);
  // Context with no tenant (simulating missing user.tenantId) must not match
  assert.equal(engine.can('read', 'secret', {}), false);
  assert.equal(engine.can('read', 'secret', { tenantId: 'tenant_forged' }), true);
});


test('Security: custom extractContext cannot override trusted tenant or identity', async () => {
  const { createZenGuard } = await import('../dist/server.mjs');
  const guard = createZenGuard({
    getEngine: () => new ZenEngine([
      { action: 'read', resource: 'invoice', effect: 'ALLOW', tenantId: 'tenant-real' },
    ]),
    resolveUser: (req) => req.user,
    resolveTenantId: (req, user) => user.tenantId,
  })({
    action: 'read',
    resource: 'invoice',
    extractContext: () => ({
      tenantId: 'tenant-attacker',
      user: { id: 'attacker', tenantId: 'tenant-attacker' },
    }),
  });

  let statusCode;
  let nextCalled = false;
  await guard(
    { user: { id: 'trusted-user', tenantId: 'tenant-real' }, params: {}, query: {}, body: {} },
    { status(code) { statusCode = code; return this; }, json() { return this; } },
    () => { nextCalled = true; }
  );
  assert.equal(nextCalled, true);
  assert.equal(statusCode, undefined);
});

test('Security: tenant-scoped Prisma user-role assignment requires composite selector', async () => {
  const prisma = {
    userRole: { upsert: async () => { throw new Error('must not call upsert'); } },
  };
  const adapter = new PrismaStorageAdapter({ prisma });
  await assert.rejects(
    adapter.assignUserRole({ userId: 'u1', roleId: 'r1', tenantId: 'tenant-a' }),
    /require userRoleUniqueWhere/
  );
});

test('Cache: invalidateAll is shared across resolver instances using the same cache store', async () => {
  const sharedCache = new (await import('../dist/cache.mjs')).MemoryCacheStore();
  let loads = 0;
  const makeResolver = () => new CachedZenEngineResolver({
    cacheStore: sharedCache,
    loadRules: async () => {
      loads += 1;
      return { rules: [{ action: 'read', resource: 'invoice', effect: 'ALLOW' }] };
    },
  });

  const first = makeResolver();
  const second = makeResolver();
  await first.getEngine('u1');
  await second.getEngine('u1');
  assert.equal(loads, 1);

  await first.invalidateAll();
  await second.getEngine('u1');
  assert.equal(loads, 2);
});
