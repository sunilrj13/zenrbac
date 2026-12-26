# ZenRBAC Full-Scale Integration & Production Cookbook

This guide provides end-to-end, copy-pasteable production implementations for every major JavaScript / TypeScript framework and runtime.

---

## 📑 Table of Contents

1. [Express.js Production Integration](#1-expressjs-production-integration)
2. [Fastify Enterprise Integration](#2-fastify-enterprise-integration)
3. [NestJS Clean Architecture Module](#3-nestjs-clean-architecture-module)
4. [Next.js App Router (Full-Stack SSR + Client)](#4-nextjs-app-router-full-stack-ssr--client)
5. [React SPA with Dynamic Permissions](#5-react-spa-with-dynamic-permissions)
6. [Multi-Tenant SaaS Database Schema & Resolver](#6-multi-tenant-saas-database-schema--resolver)

---

## 1. Express.js Production Integration

### `src/middleware/auth.ts`
```typescript
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { ZenEngine, PermissionRule } from 'zenrbac';

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        tenantId: string;
        role: string;
        isSuperAdmin: boolean;
        permissions: Array<PermissionRule | string>;
      };
      zenEngine?: ZenEngine;
    }
  }
}

export function authenticateJWT(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Missing Bearer token' });
  }

  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'secret') as any;
    req.user = decoded;
    
    // Attach pre-initialized ZenEngine instance to request
    req.zenEngine = new ZenEngine(req.user.permissions || [], Boolean(req.user.isSuperAdmin));
    next();
  } catch (err) {
    return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Invalid or expired token' });
  }
}
```

### `src/routes/invoices.ts`
```typescript
import { Router } from 'express';
import { createZenGuard } from 'zenrbac/server';

const router = Router();
const guard = createZenGuard();

// 1. Simple RBAC route
router.get(
  '/',
  guard('read', 'invoice'),
  async (req, res) => {
    res.json({ success: true, data: [] });
  }
);

// 2. Fine-grained ABAC route: Only allows edit if amount <= 50,000 OR user is owner
router.put(
  '/:id',
  guard({
    action: 'edit',
    resource: 'invoice',
    extractContext: (req) => ({
      amount: req.body.amount,
      resource: {
        id: req.params.id,
        ownerId: req.body.ownerId,
      },
    }),
    onDenied: (req, res) => {
      res.status(403).json({
        error: 'FORBIDDEN',
        message: 'You are not authorized to update invoices exceeding your approval limit.',
      });
    },
  }),
  async (req, res) => {
    res.json({ success: true, message: 'Invoice updated' });
  }
);

export default router;
```

---

## 2. Fastify Enterprise Integration

### `src/plugins/zenrbac.ts`
```typescript
import { FastifyInstance, FastifyPluginAsync } from 'fastify';
import fp from 'fastify-plugin';
import { createFastifyZenGuard } from 'zenrbac/server';
import { ZenEngine } from 'zenrbac';

declare module 'fastify' {
  interface FastifyRequest {
    zenEngine?: ZenEngine;
  }
}

const zenAuthPlugin: FastifyPluginAsync = async (fastify: FastifyInstance) => {
  const guard = createFastifyZenGuard({
    isSuperAdmin: (user) => Boolean(user?.isSuperAdmin || user?.role === 'superadmin'),
  });

  fastify.decorate('zenGuard', guard);
};

export default fp(zenAuthPlugin);
```

### `src/routes/reports.ts`
```typescript
import { FastifyInstance } from 'fastify';
import { createFastifyZenGuard } from 'zenrbac/server';

const guard = createFastifyZenGuard();

export default async function reportRoutes(fastify: FastifyInstance) {
  // Simple check
  fastify.get('/reports', {
    preHandler: [guard('view', 'report')]
  }, async (request, reply) => {
    return { reports: ['Annual Summary 2026', 'Q3 Performance'] };
  });

  // Dynamic context check (e.g. quarterly report export)
  fastify.post('/reports/export', {
    preHandler: [
      guard({
        action: 'export',
        resource: 'report',
        extractContext: (req) => ({
          department: (req.body as any)?.department,
          exportType: (req.query as any)?.format,
        }),
      })
    ]
  }, async (request, reply) => {
    return { message: 'Export scheduled' };
  });
}
```

---

## 3. NestJS Clean Architecture Module

### `src/zenrbac/zenrbac.decorator.ts`
```typescript
import { SetMetadata, CustomDecorator } from '@nestjs/common';

export interface RequiredPermission {
  action: string;
  resource?: string;
  extractContext?: (req: any) => Record<string, any>;
}

export const ZENRBAC_KEY = 'zenrbac_required_permission';

export const Authorize = (action: string, resource: string = '*', extractContext?: (req: any) => Record<string, any>): CustomDecorator =>
  SetMetadata(ZENRBAC_KEY, { action, resource, extractContext });
```

### `src/zenrbac/zenrbac.guard.ts`
```typescript
import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ZenEngine } from 'zenrbac';
import { ZENRBAC_KEY, RequiredPermission } from './zenrbac.decorator';

@Injectable()
export class ZenRBACGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const metadata = this.reflector.getAllAndOverride<RequiredPermission>(ZENRBAC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    // If route has no @Authorize metadata, permit by default
    if (!metadata) return true;

    const request = context.switchToHttp().getRequest();
    const user = request.user;

    const engine = new ZenEngine(
      user?.permissions || [],
      Boolean(user?.isSuperAdmin)
    );

    const dynamicContext = metadata.extractContext ? metadata.extractContext(request) : {};

    const evalContext = {
      user,
      tenantId: user?.tenantId,
      params: request.params,
      query: request.query,
      body: request.body,
      ...dynamicContext,
    };

    const isAllowed = engine.can(metadata.action, metadata.resource || '*', evalContext);

    if (!isAllowed) {
      throw new ForbiddenException({
        statusCode: 403,
        error: 'FORBIDDEN',
        message: `Denied: Missing required permission [${metadata.action}] on resource [${metadata.resource || '*'}]`,
      });
    }

    return true;
  }
}
```

### `src/invoice/invoice.controller.ts`
```typescript
import { Controller, Get, Put, Body, Param, UseGuards } from '@nestjs/common';
import { ZenRBACGuard } from '../zenrbac/zenrbac.guard';
import { Authorize } from '../zenrbac/zenrbac.decorator';

@Controller('invoices')
@UseGuards(ZenRBACGuard)
export class InvoiceController {
  @Get()
  @Authorize('read', 'invoice')
  findAll() {
    return [{ id: 'INV-101', total: 2500 }];
  }

  @Put(':id')
  @Authorize('update', 'invoice', (req) => ({ amount: req.body.total }))
  update(@Param('id') id: string, @Body() body: any) {
    return { updated: id, data: body };
  }
}
```

---

## 4. Next.js App Router (Full-Stack SSR + Client)

### `app/lib/auth.ts`
```typescript
import { ZenEngine } from 'zenrbac';
import { getServerSession } from 'next-auth'; // or your custom session handler

export async function getSessionAuth() {
  const session = await getServerSession();
  const permissions = (session?.user as any)?.permissions || [];
  const isSuper = Boolean((session?.user as any)?.isSuperAdmin);

  const engine = new ZenEngine(permissions, isSuper);

  return {
    user: session?.user,
    engine,
  };
}
```

### `app/api/documents/route.ts` (Route Handler)
```typescript
import { NextResponse } from 'next/server';
import { getSessionAuth } from '@/app/lib/auth';

export async function POST(req: Request) {
  const { user, engine } = await getSessionAuth();
  const body = await req.json();

  const allowed = engine.can('create', 'document', {
    user,
    body,
    tenantId: (user as any)?.tenantId,
  });

  if (!allowed) {
    return NextResponse.json(
      { error: 'Forbidden', message: 'You cannot create documents in this workspace' },
      { status: 403 }
    );
  }

  return NextResponse.json({ success: true, docId: 'doc_999' });
}
```

### `app/documents/actions.ts` (Server Action)
```typescript
'use server';

import { getSessionAuth } from '@/app/lib/auth';

export async function deleteDocumentAction(docId: string, docOwnerId: string) {
  const { user, engine } = await getSessionAuth();

  const allowed = engine.can('delete', 'document', {
    user,
    resource: { id: docId, ownerId: docOwnerId },
  });

  if (!allowed) {
    throw new Error('Forbidden: Insufficient privileges to delete this document');
  }

  // Perform database deletion
  return { deleted: true };
}
```

---

## 5. React SPA with Dynamic Permissions

### `src/App.tsx`
```tsx
import React, { useState, useEffect } from 'react';
import { ZenRBACProvider, Can, useZenRBAC } from 'zenrbac/react';

export function App() {
  const [currentUser, setCurrentUser] = useState<any>(null);

  useEffect(() => {
    // Simulate fetching user with role & permissions from /api/me
    fetch('/api/me')
      .then((res) => res.json())
      .then((data) => setCurrentUser(data));
  }, []);

  if (!currentUser) return <div>Loading permissions...</div>;

  return (
    <ZenRBACProvider rules={currentUser.permissions} isSuperAdmin={currentUser.isSuperAdmin}>
      <Dashboard user={currentUser} />
    </ZenRBACProvider>
  );
}

function Dashboard({ user }: { user: any }) {
  const { can } = useZenRBAC();

  const invoice = {
    id: 'INV-402',
    amount: 750000,
    status: 'PENDING',
    ownerId: user.id,
  };

  return (
    <div style={{ padding: '24px' }}>
      <h1>Workspace Dashboard</h1>

      {/* Conditionally rendered tab */}
      {can('view', 'analytics') && (
        <section>
          <h2>Advanced Analytics (Managers Only)</h2>
        </section>
      )}

      {/* Context-aware button rendering with fallback */}
      <section>
        <h3>Invoice #{invoice.id}</h3>
        <p>Amount: ₹{invoice.amount.toLocaleString()}</p>

        <Can
          I="approve"
          a="invoice"
          context={{ amount: invoice.amount }}
          fallback={<button disabled>Approval limit exceeded</button>}
        >
          <button style={{ background: 'green', color: '#fff' }}>Approve Invoice</button>
        </Can>
      </section>
    </div>
  );
}
```

---

## 6. Multi-Tenant SaaS Database Schema & Resolver

When storing roles and permissions in your relational database (e.g., PostgreSQL / Prisma), map them into ZenRBAC rule definitions:

### Prisma Schema Example (`schema.prisma`)
```prisma
model User {
  id           String        @id @default(uuid())
  email        String        @unique
  tenantId     String
  isSuperAdmin Boolean       @default(false)
  roles        UserRole[]
  overrides    UserPermissionOverride[]
}

model Role {
  id          String        @id @default(uuid())
  name        String
  tenantId    String?
  permissions RolePermission[]
  users       UserRole[]
}

model RolePermission {
  id         String   @id @default(uuid())
  roleId     String
  action     String   // e.g. "read", "update", "*"
  resource   String   // e.g. "invoice", "user", "*"
  effect     String   @default("ALLOW") // "ALLOW" or "DENY"
  condition  Json?    // Optional JSON condition object
  role       Role     @relation(fields: [roleId], references: [id])
}

model UserPermissionOverride {
  id         String   @id @default(uuid())
  userId     String
  action     String
  resource   String
  effect     String   // e.g. "DENY" to revoke a specific role permission
  condition  Json?
  user       User     @relation(fields: [userId], references: [id])
}
```

### Loading Rules Into ZenEngine
```typescript
import { ZenEngine, PermissionRule } from 'zenrbac';
import { prisma } from './prisma';

export async function getUserZenEngine(userId: string): Promise<ZenEngine> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      roles: {
        include: {
          role: {
            include: { permissions: true },
          },
        },
      },
      overrides: true,
    },
  });

  if (!user) {
    return new ZenEngine([], false);
  }

  if (user.isSuperAdmin) {
    return new ZenEngine([], true);
  }

  const rules: PermissionRule[] = [];

  // 1. Role-based permissions
  for (const userRole of user.roles) {
    for (const perm of userRole.role.permissions) {
      rules.push({
        action: perm.action,
        resource: perm.resource,
        effect: perm.effect as 'ALLOW' | 'DENY',
        condition: perm.condition as Record<string, any> | undefined,
        tenantId: user.tenantId,
      });
    }
  }

  // 2. User-specific overrides (e.g. strict personal DENY rules)
  for (const override of user.overrides) {
    rules.push({
      action: override.action,
      resource: override.resource,
      effect: override.effect as 'ALLOW' | 'DENY',
      condition: override.condition as Record<string, any> | undefined,
      tenantId: user.tenantId,
    });
  }

  return new ZenEngine(rules, false);
}
```
