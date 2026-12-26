import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStorageAdapter } from '../dist/index.mjs';
import { createZenRBAC } from '../dist/index.mjs';

test('MemoryStorageAdapter - role and permission CRUD lifecycle', async () => {
  const storage = new MemoryStorageAdapter();

  // 1. Create role
  const role = await storage.createRole({
    name: 'Billing Admin',
    description: 'Manages all corporate invoices',
  });
  assert.ok(role.id);
  assert.equal(role.name, 'Billing Admin');

  // 2. Assign permissions
  const perm = await storage.assignPermission({
    roleId: role.id,
    action: 'edit',
    resource: 'invoice',
    effect: 'ALLOW',
    condition: { amount_lte: 75000 },
  });
  assert.ok(perm.id);

  // 3. Assign user to role
  await storage.assignUserRole({
    userId: 'usr_sarah',
    roleId: role.id,
  });

  // 4. Retrieve rules for user
  const userRules = await storage.getUserRules('usr_sarah');
  assert.equal(userRules.length, 1);
  assert.equal(userRules[0].action, 'edit');
  assert.equal(userRules[0].resource, 'invoice');

  // 5. Revoke role
  await storage.revokeUserRole('usr_sarah', role.id);
  const userRulesAfter = await storage.getUserRules('usr_sarah');
  assert.equal(userRulesAfter.length, 0);
});

test('createZenRBAC - integrated role and permission management with automatic cache invalidation', async () => {
  const auth = createZenRBAC({
    framework: 'express',
  });

  // 1. Create role via auth factory
  const managerRole = await auth.createRole({
    name: 'Regional Manager',
  });

  // 2. Attach permissions
  await auth.assignPermission({
    roleId: managerRole.id,
    action: 'approve',
    resource: 'budget',
    effect: 'ALLOW',
    condition: { amount_lte: 100000 },
  });

  // 3. Assign to user
  await auth.assignUserRole({
    userId: 'user_alex',
    roleId: managerRole.id,
  });

  // 4. Evaluate engine generated directly from user database rules
  const alexEngine = await auth.getUserEngine('user_alex');
  assert.equal(alexEngine.can('approve', 'budget', { amount: 60000 }), true);
  assert.equal(alexEngine.can('approve', 'budget', { amount: 150000 }), false);

  // 5. Revoke user role
  await auth.revokeUserRole('user_alex', managerRole.id);
  const alexEngineRevoked = await auth.getUserEngine('user_alex');
  assert.equal(alexEngineRevoked.can('approve', 'budget', { amount: 60000 }), false);
});


test('MemoryStorageAdapter: revoking a tenant-scoped role preserves assignments in other tenants', async () => {
  const storage = new MemoryStorageAdapter();
  const role = await storage.createRole({ name: 'reader' });
  await storage.assignUserRole({ userId: 'user-1', roleId: role.id, tenantId: 'tenant-a' });
  await storage.assignUserRole({ userId: 'user-1', roleId: role.id, tenantId: 'tenant-b' });
  await storage.revokeUserRole('user-1', role.id, 'tenant-a');
  assert.equal((await storage.getUserRoles('user-1', 'tenant-a')).length, 0);
  assert.equal((await storage.getUserRoles('user-1', 'tenant-b')).length, 1);
});
