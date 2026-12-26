# Express.js Production Architecture Guide

This guide details a production-grade integration of ZenRBAC in an Express.js API, handling JWT validation, multi-tenant workspace extraction, and context-aware route protection.

---

## Architecture Overview

In a typical production backend, permission evaluation happens in three distinct phases:

```
[Client Request with Bearer Token]
               │
               ▼
   [1. Auth Middleware (JWT/Session)]
   - Validates token signature
   - Loads user identity & permissions
   - Populates req.user
               │
               ▼
   [2. ZenRBAC Route Guard]
   - Checks role / permission rules
   - Evaluates dynamic context (body, params, tenancy)
   - Evaluates DENY rules first
               │
          ┌────┴────┐
      [Denied]   [Allowed]
          │         │
          ▼         ▼
     HTTP 403   [3. Route Controller]
                - DB queries
                - Business logic
```

---

## Complete Implementation

### 1. Types & Global Request Extension (`src/types/express.d.ts`)

```typescript
import { ZenEngine, PermissionRule } from 'zenrbac';

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        email: string;
        tenantId: string;
        role: string;
        isSuperAdmin: boolean;
        permissions: Array<PermissionRule | string>;
      };
      zenEngine?: ZenEngine;
    }
  }
}
```

### 2. Authentication Middleware (`src/middleware/auth.ts`)

```typescript
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { ZenEngine } from 'zenrbac';

export function authenticate(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    return res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'Missing or malformed Authorization header.',
    });
  }

  const token = authHeader.split(' ')[1];

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET || 'fallback-secret') as any;

    req.user = {
      id: payload.sub,
      email: payload.email,
      tenantId: payload.tenant_id,
      role: payload.role,
      isSuperAdmin: Boolean(payload.is_super_admin),
      permissions: payload.permissions || [],
    };

    // Pre-initialize engine on request to eliminate re-allocation overhead
    req.zenEngine = new ZenEngine(req.user.permissions, req.user.isSuperAdmin);

    next();
  } catch (err: any) {
    return res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'Token verification failed: ' + err.message,
    });
  }
}
```

### 3. Production Route Setup (`src/routes/projects.ts`)

```typescript
import { Router } from 'express';
import { createZenGuard } from 'zenrbac/server';
import { authenticate } from '../middleware/auth';

const router = Router();
const guard = createZenGuard({
  // Global custom rejection handler for uniform API error structures
  defaultOnDenied: (req, res, info) => {
    res.status(403).json({
      error: 'FORBIDDEN',
      code: 'INSUFFICIENT_PERMISSIONS',
      message: `You lack permission to perform [${info.action}] on [${info.resource}].`,
      timestamp: new Date().toISOString(),
    });
  },
});

router.use(authenticate);

// Standard RBAC check
router.get(
  '/',
  guard('read', 'project'),
  async (req, res) => {
    res.json({ success: true, data: [] });
  }
);

// Dynamic Context-Aware ABAC Check:
// User can only update if they are the designated project lead OR if project is in DRAFT
router.put(
  '/:projectId',
  guard({
    action: 'update',
    resource: 'project',
    extractContext: (req) => ({
      resource: {
        id: req.params.projectId,
        leadId: req.body.leadId,
        status: req.body.status,
      },
      tenantId: req.user?.tenantId,
    }),
  }),
  async (req, res) => {
    res.json({ success: true, message: `Project ${req.params.projectId} updated.` });
  }
);

export default router;
```

---

## 4. Centralized Zero-Code Route Registry

If you prefer not writing `guard()` on individual route definitions, you can protect your entire API from a single central permission table:

```typescript
import { Router } from 'express';
import { createZenGuard } from 'zenrbac/server';

// 1. Central permission map
const routePermissions: Record<string, string> = {
  'GET /api/users': 'user:read',
  'POST /api/users': 'user:create',
  'DELETE /api/users/:id': 'user:delete',
  'POST /api/invoices': 'invoice:create',
};

// 2. Global Route Guard Middleware
export const globalPermissionRegistry = (req, res, next) => {
  const routeKey = `${req.method} ${req.baseUrl}${req.route?.path || req.path}`;
  const requiredPermission = routePermissions[routeKey];

  if (!requiredPermission) {
    // If not in the registry, allow or default to private
    return next();
  }

  return createZenGuard(requiredPermission)(req, res, next);
};

// 3. Mount once globally:
// app.use(globalPermissionRegistry);
```
With this pattern, controllers contain zero permission code, and routes enforce permissions dynamically configured in your database.
