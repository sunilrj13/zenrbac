import test from 'node:test';
import assert from 'node:assert/strict';
import { ZenEngine, evaluateCondition, matchSlug, getByPath } from '../dist/index.mjs';
import { createZenGuard } from '../dist/server.mjs';

test('ZenEngine - Core Evaluation & DENY Priority', () => {
  const rules = [
    'invoice:read',
    {
      action: 'edit',
      resource: 'invoice',
      effect: 'ALLOW',
      condition: { amount_lte: 500000 },
    },
    {
      action: 'delete',
      resource: 'invoice',
      effect: 'DENY',
    },
  ];

  const engine = new ZenEngine(rules, false);

  assert.equal(engine.can('read', 'invoice'), true);
  assert.equal(engine.can('write', 'invoice'), false);
  assert.equal(engine.can('edit', 'invoice', { amount: 300000 }), true);
  assert.equal(engine.can('edit', 'invoice', { amount: 800000 }), false);
  assert.equal(engine.can('delete', 'invoice'), false);
});

test('ZenEngine - Superadmin Bypass', () => {
  const engine = new ZenEngine([], true);
  assert.equal(engine.can('delete', 'database'), true);
  assert.equal(engine.cannot('drop', 'table'), false);
});

test('ZenEngine - Safe Glob Matching & ReDoS protection', () => {
  assert.equal(matchSlug('user.*', 'user.create'), true);
  assert.equal(matchSlug('user.*', 'user.delete'), true);
  assert.equal(matchSlug('user.*', 'order.create'), false);
  // Special regex characters escaping verification
  assert.equal(matchSlug('pricing(v2)*', 'pricing(v2).annual'), true);
  assert.equal(matchSlug('test[0-9]*', 'test[0-9].run'), true);
  assert.equal(matchSlug('file+name*', 'file+name.pdf'), true);
});

test('ZenEngine - ABAC nested paths and dynamic references', () => {
  const condition = {
    'resource.ownerId': '$user.id',
    'resource.status_in': ['DRAFT', 'PENDING'],
  };

  const contextValid = {
    user: { id: 'u123' },
    resource: { ownerId: 'u123', status: 'DRAFT' },
  };

  const contextInvalidOwner = {
    user: { id: 'u123' },
    resource: { ownerId: 'u999', status: 'DRAFT' },
  };

  assert.equal(evaluateCondition(condition, contextValid), true);
  assert.equal(evaluateCondition(condition, contextInvalidOwner), false);
});

test('ZenEngine - Compound $and / $or conditions', () => {
  const condition = {
    $or: [
      { 'user.role': 'admin' },
      { 'resource.isPublic': true },
    ],
  };

  assert.equal(evaluateCondition(condition, { user: { role: 'admin' }, resource: { isPublic: false } }), true);
  assert.equal(evaluateCondition(condition, { user: { role: 'user' }, resource: { isPublic: true } }), true);
  assert.equal(evaluateCondition(condition, { user: { role: 'user' }, resource: { isPublic: false } }), false);
});

test('ZenEngine - Multi-Tenant Isolation', () => {
  const engine = new ZenEngine([
    { action: 'read', resource: 'document', effect: 'ALLOW', tenantId: 'tenant-a' },
  ]);

  assert.equal(engine.can('read', 'document', { tenantId: 'tenant-a' }), true);
  assert.equal(engine.can('read', 'document', { tenantId: 'tenant-b' }), false);
});

test('Server - createZenGuard does not grant superadmin to user id <= 1', () => {
  const guard = createZenGuard();
  const middleware = guard('admin:action');

  let deniedCalled = false;
  let statusSent = 0;

  const req = {
    user: { id: 1 }, // ID 1 must NOT be granted superadmin automatically
  };
  const res = {
    status(code) {
      statusSent = code;
      return {
        json() {
          deniedCalled = true;
        },
      };
    },
  };
  const next = () => {};

  middleware(req, res, next);
  assert.equal(statusSent, 403);
  assert.equal(deniedCalled, true);
});

test('Server - createZenGuard handles explicit isSuperAdmin correctly', () => {
  const guard = createZenGuard({
    isSuperAdmin: (user) => user?.role === 'superadmin',
  });
  const middleware = guard('admin:action');

  let nextCalled = false;
  const req = {
    user: { id: 42, role: 'superadmin' },
  };
  const res = {};
  const next = () => {
    nextCalled = true;
  };

  middleware(req, res, next);
  assert.equal(nextCalled, true);
});


test('Security: missing dynamic reference does not match an undefined resource field', () => {
  const engine = new ZenEngine([
    { action: 'read', resource: 'invoice', effect: 'ALLOW', condition: { 'resource.ownerId': '$user.id' } },
  ]);
  assert.equal(engine.can('read', 'invoice', { user: {}, resource: {} }), false);
});

test('Server: untrusted x-tenant-id header is not used as authorization context by default', async () => {
  const engine = new (await import('../dist/index.mjs')).ZenEngine([
    { action: 'read', resource: 'invoice', effect: 'ALLOW', tenantId: 'tenant-a' },
  ]);
  const guard = createZenGuard({ getEngine: () => engine });
  let status = 0;
  const req = { user: {}, headers: { 'x-tenant-id': 'tenant-a' } };
  const res = { status(code) { status = code; return { json() {} }; } };
  await guard('read', 'invoice')(req, res, () => {});
  assert.equal(status, 403);
});
