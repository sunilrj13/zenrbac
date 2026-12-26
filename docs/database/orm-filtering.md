# Database and ORM Query Filtering Guide

Fetching all rows from a database and running permissions checks in Node.js loops creates serious memory and latency bottlenecks.

ZenRBAC solves this by translating ABAC permission rules into native database query filters.

---

## 1. Prisma

Converts permission rules into a Prisma `where` clause:

```typescript
import { PrismaClient } from '@prisma/client';
import { ZenEngine } from 'zenrbac';

const prisma = new PrismaClient();

const rules = [
  {
    action: 'read',
    resource: 'invoice',
    effect: 'ALLOW',
    condition: {
      'resource.amount_lte': 50000,
      'resource.ownerId': '$user.id',
    },
  },
];

const engine = new ZenEngine(rules);

// Generates: { amount: { lte: 50000 }, ownerId: 'user_123' }
const where = engine.toPrismaWhere('read', 'invoice', {
  user: { id: 'user_123' },
});

// Database only returns permitted rows
const invoices = await prisma.invoice.findMany({ where });
```

---

## 2. Drizzle ORM

Pass Drizzle operators (`eq`, `ne`, `gt`, `gte`, `lt`, `lte`, `inArray`, `like`, `and`, `or`, `sql`) and your schema table:

```typescript
import { eq, ne, gt, gte, lt, lte, inArray, like, and, or, sql } from 'drizzle-orm';
import { invoices } from './schema';
import { ZenEngine } from 'zenrbac';

const engine = new ZenEngine(userPermissions);

const filter = engine.toDrizzleFilter(
  'read',
  'invoice',
  invoices,
  { eq, ne, gt, gte, lt, lte, inArray, like, and, or, sql },
  { user: { id: 'user_123' } }
);

const results = await db.select().from(invoices).where(filter);
```

---

## 3. TypeORM

Converts conditions into TypeORM FindOptions where criteria:

```typescript
import { ZenEngine } from 'zenrbac';
import { InvoiceRepository } from './invoice.repository';

const engine = new ZenEngine(userPermissions);

// Generates: { amount: { _type: 'lessThanOrEqual', value: 20000 }, department: 'Finance' }
const where = engine.toTypeORMWhere('read', 'invoice', {
  user: { id: 'user_123' },
});

const invoices = await InvoiceRepository.find({ where });
```

---

## 4. Sequelize

Converts conditions into Sequelize where clauses with Symbol operators:

```typescript
import { ZenEngine } from 'zenrbac';
import { Invoice } from './models';

const engine = new ZenEngine(userPermissions);

const where = engine.toSequelizeWhere('read', 'invoice', {
  user: { id: 'user_123' },
});

const invoices = await Invoice.findAll({ where });
```

---

## 5. Supabase / PostgREST

Generates filtering instructions and provides an `applyToQuery` helper:

```typescript
import { createClient } from '@supabase/supabase-js';
import { ZenEngine } from 'zenrbac';

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
const engine = new ZenEngine(userPermissions);

const filter = engine.toSupabaseFilter('read', 'invoice', {
  user: { id: 'user_123' },
});

// Create base query
let query = supabase.from('invoices').select('*');

// Apply permission filters (.gte, .eq, .in, etc.)
query = filter.applyToQuery(query);

const { data, error } = await query;
```

---

## 6. MongoDB / Mongoose

Converts conditions into a MongoDB query filter:

```typescript
import { ZenEngine } from 'zenrbac';
import { InvoiceModel } from './models/invoice';

const engine = new ZenEngine(userPermissions);

// Generates: { amount: { $lte: 50000 }, status: { $in: ['PAID', 'PENDING'] } }
const filter = engine.toMongoFilter('read', 'invoice', {
  user: { id: 'user_123' },
});

const invoices = await InvoiceModel.find(filter);
```


## Security semantics and limitations

- ZenRBAC's `tenantId` on a permission rule scopes whether that rule applies. It does **not** automatically add a tenant predicate to your business-table query. Always add your application's validated tenant predicate to the ORM query as well.
- ORM query translation fails closed when a matching `DENY` rule exists. The generic translators do not attempt to express conditional DENY rules as row-level negations across every ORM. Handle the deny decision in application code or use a query strategy you have verified.
- JavaScript function conditions are evaluated by `can()` / `explain()`, but cannot be serialized into static database filters. ORM filter methods return a blocked filter for these rules.
- Supabase PostgREST filter translation currently refuses multiple conditional `ALLOW` rules because chained filters are ANDed while the policy semantics require OR. Do not ignore the returned `blocked` flag.
- TypeORM's `FindOptionsWhere` operators are not plain JSON objects. Pass TypeORM's operator functions explicitly as the fourth argument to `toTypeORMWhere()` / `auth.toWhere()`. If a filter is blocked or cannot be translated, ZenRBAC throws instead of returning a nullable criterion that some TypeORM versions may ignore.

Example:

```ts
import { In, LessThanOrEqual, Like, MoreThan, MoreThanOrEqual,
  LessThan, Not } from 'typeorm';

const where = auth.toWhere('read', 'invoice', context, {
  In, LessThanOrEqual, Like, MoreThan, MoreThanOrEqual, LessThan, Not,
});
```

Use the actual operator functions exported by your installed TypeORM version.
