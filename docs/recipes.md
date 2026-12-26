# Real-World Authorization Recipes

Common access control patterns and copy-pasteable configurations for standard software architectures.

---

## 1. SaaS Document Ownership (ABAC)

Only allow users to edit documents they personally authored:

```typescript
import { ZenEngine } from 'zenrbac';

const rules = [
  'document:read',
  {
    action: 'edit',
    resource: 'document',
    effect: 'ALLOW',
    condition: {
      'resource.ownerId': '$user.id',
    },
  },
];

const auth = new ZenEngine(rules);

const context = {
  user: { id: 'usr_abc' },
  resource: { id: 'doc_1', ownerId: 'usr_abc' },
};

auth.can('edit', 'document', context); // true
```

---

## 2. Multi-Tenant Workspace Isolation

Ensure users can only view records belonging to their active tenant:

```typescript
const rules = [
  {
    action: 'read',
    resource: 'invoice',
    effect: 'ALLOW',
    tenantId: 'tenant_acme',
  },
];

const auth = new ZenEngine(rules);

auth.can('read', 'invoice', { tenantId: 'tenant_acme' }); // true
auth.can('read', 'invoice', { tenantId: 'tenant_other' }); // false
```

---

## 3. Tiered Financial Approval Limits

Grant managers permission to approve invoices up to a specific spending threshold:

```typescript
const rules = [
  {
    action: 'approve',
    resource: 'invoice',
    effect: 'ALLOW',
    condition: {
      amount_lte: 250000,
    },
  },
];

const auth = new ZenEngine(rules);

auth.can('approve', 'invoice', { amount: 150000 }); // true
auth.can('approve', 'invoice', { amount: 300000 }); // false
```

---

## 4. Time-Sensitive or Status-Gated Operations

Allow cancellation of orders only while their status is `PENDING` or `PROCESSING`:

```typescript
const rules = [
  {
    action: 'cancel',
    resource: 'order',
    effect: 'ALLOW',
    condition: {
      status_in: ['PENDING', 'PROCESSING'],
    },
  },
];

const auth = new ZenEngine(rules);

auth.can('cancel', 'order', { status: 'PENDING' }); // true
auth.can('cancel', 'order', { status: 'SHIPPED' }); // false
```

---

## 5. Dynamic JavaScript Condition Functions

When business logic requires complex computation, dates, or calculations:

```typescript
import { ZenEngine } from 'zenrbac';

const rules = [
  {
    action: 'deploy',
    resource: 'production',
    effect: 'ALLOW',
    condition: ({ user, resource }) => {
      // Prevent Friday deployments after 4 PM
      const now = new Date();
      const isFriday = now.getDay() === 5;
      const isAfterFour = now.getHours() >= 16;
      if (isFriday && isAfterFour && !user.isEmergencyResponder) {
        return false;
      }
      return user.team === resource.team;
    },
  },
];

const auth = new ZenEngine(rules);
```

---

## 6. Direct User Overrides (Without Roles)

Grant an individual user temporary access to a resource without creating a separate role:

```typescript
import { createZenRBAC, MemoryStorageAdapter } from 'zenrbac';

const auth = createZenRBAC({
  storage: new MemoryStorageAdapter(),
});

// Grant direct override: allow user 'usr_42' to export reports
await auth.assignUserOverride('usr_42', 'report:export', 'ALLOW');

const userEngine = await auth.getUserEngine('usr_42');
userEngine.can('export', 'report'); // true
```
