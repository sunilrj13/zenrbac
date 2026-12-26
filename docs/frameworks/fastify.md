# Fastify Integration Guide

ZenRBAC provides high-performance, low-overhead preHandler guards tailored for Fastify APIs, supporting async context resolution, strict tenant boundaries, and zero-drift evaluation.

---

## 1. Installation

```bash
npm install zenrbac
```

---

## 2. Setting Up Fastify Authentication & Context

Decorate the Fastify request with the authenticated user and their permissions (from your JWT or session store):

```typescript
import Fastify from 'fastify';
import { createFastifyZenGuard } from 'zenrbac/server';

const fastify = Fastify({ logger: true });

// Attach user and permissions to request
fastify.decorateRequest('user', null);

fastify.addHook('preHandler', async (request, reply) => {
  // Example JWT decoding:
  (request as any).user = {
    id: 'usr_42',
    tenantId: 'tenant_enterprise',
    roles: ['ACCOUNTANT'],
    permissions: [
      'invoice:read',
      {
        action: 'edit',
        resource: 'invoice',
        effect: 'ALLOW',
        condition: {
          amount_lte: 50000,
        },
      },
    ],
  };
});
```

---

## 3. Protecting Routes with `createFastifyZenGuard`

ZenRBAC guard runs as a route-level `preHandler`:

```typescript
const guard = createFastifyZenGuard();

// 1. Simple RBAC Route
fastify.get('/invoices', {
  preHandler: [guard('read', 'invoice')]
}, async (request, reply) => {
  return { data: [{ id: 1, amount: 2000 }] };
});

// 2. Context-Aware ABAC Route
fastify.put('/invoices/:id', {
  preHandler: [
    guard({
      action: 'edit',
      resource: 'invoice',
      extractContext: (request) => ({
        amount: (request.body as any)?.amount,
      }),
    })
  ]
}, async (request, reply) => {
  return { updated: true };
});

const start = async () => {
  try {
    await fastify.listen({ port: 3000 });
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
};
start();
```

---

## 4. Response on Authorization Failure

When access is denied, Fastify automatically responds with a `403` status and JSON payload:

```json
{
  "statusCode": 403,
  "error": "Forbidden",
  "reason": "Action blocked by explicit DENY rule on [invoice:delete].",
  "decision": "EXPLICIT_DENY",
  "message": "Access denied. Missing required permission: [delete] on resource [invoice]"
}
```

---

## 5. Centralized Zero-Code Route Hook

If you prefer not writing `preHandler` on individual routes, register a global `preHandler` hook with a central permission map:

```typescript
import { ZenEngine } from 'zenrbac';

const routePermissions: Record<string, string> = {
  'GET /invoices': 'invoice:read',
  'POST /invoices': 'invoice:create',
  'DELETE /invoices/:id': 'invoice:delete',
};

fastify.addHook('preHandler', async (request, reply) => {
  const routeKey = `${request.method} ${request.routeOptions.url}`;
  const requiredPermission = routePermissions[routeKey];

  if (!requiredPermission) return;

  const user = (request as any).user;
  const engine = new ZenEngine(user?.permissions || []);

  if (engine.cannot(requiredPermission)) {
    reply.status(403).send({
      statusCode: 403,
      error: 'Forbidden',
      message: `Access denied. Requires permission: [${requiredPermission}]`,
    });
  }
});
```
With this hook, your route handlers remain 100% clean with zero authorization logic.
