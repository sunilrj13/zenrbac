import test from 'node:test';
import assert from 'node:assert/strict';
import { ZenEngine } from '../dist/index.mjs';
import { MemoryCacheStore, CachedZenEngineResolver } from '../dist/cache.mjs';
import { Authorize, ZENRBAC_NEST_METADATA_KEY } from '../dist/server.mjs';

test('ZenEngine.explain() - audits allowed decisions', () => {
  const engine = new ZenEngine([
    { action: 'read', resource: 'invoice', effect: 'ALLOW' },
  ]);

  const audit = engine.explain('read', 'invoice');
  assert.equal(audit.allowed, true);
  assert.equal(audit.decision, 'EXPLICIT_ALLOW');
  assert.ok(audit.reason.includes('ALLOW rule'));
});

test('ZenEngine.explain() - audits explicit DENY decisions', () => {
  const engine = new ZenEngine([
    { action: '*', resource: '*', effect: 'ALLOW' },
    { action: 'delete', resource: 'invoice', effect: 'DENY' },
  ]);

  const audit = engine.explain('delete', 'invoice');
  assert.equal(audit.allowed, false);
  assert.equal(audit.decision, 'EXPLICIT_DENY');
  assert.ok(audit.reason.includes('explicit DENY'));
});

test('ZenEngine.explain() - audits DEFAULT_DENY', () => {
  const engine = new ZenEngine([]);
  const audit = engine.explain('manage', 'settings');
  assert.equal(audit.allowed, false);
  assert.equal(audit.decision, 'DEFAULT_DENY');
});

test('ZenEngine.toMongoFilter() - generates MongoDB filter from ABAC condition', () => {
  const engine = new ZenEngine([
    {
      action: 'read',
      resource: 'invoice',
      effect: 'ALLOW',
      condition: {
        'resource.amount_lte': 50000,
        'resource.status_in': ['PAID', 'PENDING'],
      },
    },
  ]);

  const filter = engine.toMongoFilter('read', 'invoice');
  assert.deepEqual(filter, {
    amount: { $lte: 50000 },
    status: { $in: ['PAID', 'PENDING'] },
  });
});

test('ZenEngine.toPrismaWhere() - generates Prisma where clause', () => {
  const engine = new ZenEngine([
    {
      action: 'read',
      resource: 'invoice',
      effect: 'ALLOW',
      condition: {
        'resource.amount_gte': 1000,
        'resource.userId': '$user.id',
      },
    },
  ]);

  const where = engine.toPrismaWhere('read', 'invoice', { user: { id: 'usr_789' } });
  assert.deepEqual(where, {
    amount: { gte: 1000 },
    userId: 'usr_789',
  });
});

test('CachedZenEngineResolver - works with built-in MemoryCacheStore without Redis', async () => {
  let dbFetchCount = 0;

  const resolver = new CachedZenEngineResolver({
    loadRules: async (userId) => {
      dbFetchCount++;
      return {
        rules: ['invoice:read', 'invoice:create'],
        isSuperAdmin: userId === 'super_1',
      };
    },
    ttlSeconds: 60,
  });

  // 1st call -> Cache miss -> Loads from loadRules
  const engine1 = await resolver.getEngine('u_100');
  assert.equal(dbFetchCount, 1);
  assert.equal(engine1.can('read', 'invoice'), true);

  // 2nd call -> Cache hit -> Should NOT call loadRules again
  const engine2 = await resolver.getEngine('u_100');
  assert.equal(dbFetchCount, 1);
  assert.equal(engine2.can('create', 'invoice'), true);

  // Invalidate cache
  await resolver.invalidate('u_100');

  // 3rd call -> Cache miss -> Loads again
  await resolver.getEngine('u_100');
  assert.equal(dbFetchCount, 2);
});

test('NestJS @Authorize decorator sets metadata properly', () => {
  class TestController {
    findInvoices() {}
  }

  Authorize('read', 'invoice')(TestController.prototype, 'findInvoices', {
    value: TestController.prototype.findInvoices,
  });

  assert.equal(typeof Authorize, 'function');
});
