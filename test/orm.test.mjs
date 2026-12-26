import test from 'node:test';
import assert from 'node:assert/strict';
import { ZenEngine } from '../dist/index.mjs';

test('ZenEngine.toTypeORMWhere() - generates TypeORM where clause', () => {
  const engine = new ZenEngine([
    {
      action: 'read',
      resource: 'invoice',
      effect: 'ALLOW',
      condition: {
        'resource.amount_lte': 20000,
        'resource.department': 'Finance',
      },
    },
  ]);

  const where = engine.toTypeORMWhere('read', 'invoice', {}, {
    LessThanOrEqual: (value) => ({ _type: 'lessThanOrEqual', value }),
  });
  assert.deepEqual(where, {
    amount: { _type: 'lessThanOrEqual', value: 20000 },
    department: 'Finance',
  });
});

test('ZenEngine.toSequelizeWhere() - generates Sequelize symbol where clause', () => {
  const engine = new ZenEngine([
    {
      action: 'read',
      resource: 'invoice',
      effect: 'ALLOW',
      condition: {
        'resource.amount_gte': 5000,
        'resource.status': 'APPROVED',
      },
    },
  ]);

  const where = engine.toSequelizeWhere('read', 'invoice');
  const OpGte = Symbol.for('gte');
  assert.equal(where.status, 'APPROVED');
  assert.equal(where.amount[OpGte], 5000);
});

test('ZenEngine.toDrizzleFilter() - generates Drizzle expression using mock operators', () => {
  const engine = new ZenEngine([
    {
      action: 'read',
      resource: 'invoice',
      effect: 'ALLOW',
      condition: {
        'resource.amount_lte': 15000,
      },
    },
  ]);

  const mockTable = {
    amount: { name: 'amount' },
  };

  const mockOperators = {
    lte: (col, val) => ({ op: 'lte', col: col.name, val }),
  };

  const expr = engine.toDrizzleFilter('read', 'invoice', mockTable, mockOperators);
  assert.deepEqual(expr, { op: 'lte', col: 'amount', val: 15000 });
});

test('ZenEngine.toSupabaseFilter() - generates PostgREST instructions and applies to mock query', () => {
  const engine = new ZenEngine([
    {
      action: 'read',
      resource: 'invoice',
      effect: 'ALLOW',
      condition: {
        'resource.amount_gte': 1000,
        'resource.status': 'ACTIVE',
      },
    },
  ]);

  const appliedFilters = [];
  const mockQuery = {
    gte: (col, val) => {
      appliedFilters.push({ method: 'gte', col, val });
      return mockQuery;
    },
    eq: (col, val) => {
      appliedFilters.push({ method: 'eq', col, val });
      return mockQuery;
    },
  };

  const result = engine.toSupabaseFilter('read', 'invoice');
  assert.equal(result.blocked, false);
  assert.equal(result.instructions.length, 2);

  result.applyToQuery(mockQuery);
  assert.equal(appliedFilters.length, 2);
  assert.deepEqual(appliedFilters[0], { method: 'gte', col: 'amount', val: 1000 });
  assert.deepEqual(appliedFilters[1], { method: 'eq', col: 'status', val: 'ACTIVE' });
});


test('Security: Supabase filter refuses OR rules instead of ANDing them', () => {
  const engine = new ZenEngine([
    { action: 'read', resource: 'invoice', effect: 'ALLOW', condition: { status: 'DRAFT' } },
    { action: 'read', resource: 'invoice', effect: 'ALLOW', condition: { status: 'APPROVED' } },
  ]);
  const result = engine.toSupabaseFilter('read', 'invoice');
  assert.equal(result.blocked, true);
  assert.deepEqual(result.instructions, []);
});


test('Security: TypeORM never emits a nullable where clause for a blocked query', () => {
  const engine = new ZenEngine([
    { action: 'read', resource: 'invoice', effect: 'DENY' },
  ]);
  assert.throws(() => engine.toTypeORMWhere('read', 'invoice'), /query blocked/i);
});
