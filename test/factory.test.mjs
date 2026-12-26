import test from 'node:test';
import assert from 'node:assert/strict';
import { createZenRBAC, MemoryStorageAdapter } from '../dist/index.mjs';

test('createZenRBAC - Fastify + Sequelize configuration', () => {
  const auth = createZenRBAC({
    framework: 'fastify',
    orm: 'sequelize',
    defaultRules: [
      {
        action: 'edit',
        resource: 'invoice',
        effect: 'ALLOW',
        condition: { 'amount_lte': 50000 },
      },
    ],
  });

  // 1. Guard should exist and be Fastify preHandler function
  assert.equal(typeof auth.guard, 'function');
  const routeGuard = auth.guard('edit', 'invoice');
  assert.equal(typeof routeGuard, 'function');

  // 2. Core engine checks
  assert.equal(auth.can('edit', 'invoice', { amount: 30000 }), true);
  assert.equal(auth.can('edit', 'invoice', { amount: 80000 }), false);

  // 3. ORM toWhere should generate Sequelize symbol where
  assert.equal(typeof auth.toWhere, 'function');
  const where = auth.toWhere('edit', 'invoice');
  const OpLte = Symbol.for('lte');
  assert.equal(where.amount[OpLte], 50000);
});

test('createZenRBAC - Express + Prisma configuration', () => {
  const auth = createZenRBAC({
    framework: 'express',
    orm: 'prisma',
    defaultRules: [
      {
        action: 'view',
        resource: 'report',
        effect: 'ALLOW',
        condition: { 'department': 'Finance' },
      },
    ],
  });

  // Guard exists
  assert.equal(typeof auth.guard, 'function');

  // Prisma where clause
  assert.equal(typeof auth.toWhere, 'function');
  const where = auth.toWhere('view', 'report');
  assert.deepEqual(where, { department: 'Finance' });
});

test('createZenRBAC - Core without framework or ORM', () => {
  const auth = createZenRBAC({
    defaultRules: ['order:read'],
  });

  assert.equal(auth.can('read', 'order'), true);
  assert.equal(auth.cannot('delete', 'order'), true);
  assert.equal(auth.guard, undefined);
  assert.equal(auth.toWhere, undefined);
  assert.equal(auth.toFilter, undefined);
});


test('Factory Express guard resolves permissions from the configured storage adapter', async () => {
  const storage = new MemoryStorageAdapter();
  const auth = createZenRBAC({ framework: 'express', adapter: storage });
  const role = await auth.createRole({ name: 'reader' });
  await auth.assignPermission({ roleId: role.id, action: 'read', resource: 'invoice', effect: 'ALLOW' });
  await auth.assignUserRole({ userId: 'user-1', roleId: role.id });

  let nextCalled = false;
  const req = { user: { id: 'user-1' } };
  const res = { status() { return { json() {} }; } };
  await auth.guard('read', 'invoice')(req, res, () => { nextCalled = true; });
  assert.equal(nextCalled, true);
});
