# NestJS Enterprise Guide for ZenRBAC

This guide covers how to set up ZenRBAC in NestJS using decorators, guards, and dependency injection.

---

## 1. Installation

```bash
npm install zenrbac
```

---

## 2. Setting Up Decorators and Guards

NestJS architectures use metadata decorators and `CanActivate` guards.

### Step 1: Permission Decorator (`src/auth/authorize.decorator.ts`)

```typescript
import { SetMetadata, CustomDecorator } from '@nestjs/common';

export interface AuthorizeOptions {
  action: string;
  resource?: string;
  extractContext?: (req: any) => Record<string, any>;
}

export const ZENRBAC_PERMISSION_KEY = 'zenrbac:permission_meta';

export const Authorize = (
  action: string,
  resource: string = '*',
  extractContext?: (req: any) => Record<string, any>
): CustomDecorator => SetMetadata(ZENRBAC_PERMISSION_KEY, { action, resource, extractContext });
```

### Step 2: ZenRBAC Guard (`src/auth/zen-auth.guard.ts`)

```typescript
import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ZenEngine } from 'zenrbac';
import { ZENRBAC_PERMISSION_KEY, AuthorizeOptions } from './authorize.decorator';

@Injectable()
export class ZenRBACGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const meta = this.reflector.getAllAndOverride<AuthorizeOptions>(
      ZENRBAC_PERMISSION_KEY,
      [context.getHandler(), context.getClass()]
    );

    // If no permission decorator is present, allow access
    if (!meta) return true;

    const request = context.switchToHttp().getRequest();
    const user = request.user; // Populated by your JWT or Session Guard

    const rules = user?.permissions || [];
    const isSuperAdmin = Boolean(user?.isSuperAdmin || user?.role === 'SUPERADMIN');

    const engine = new ZenEngine(rules, isSuperAdmin);

    const dynamicContext = meta.extractContext ? meta.extractContext(request) : {};

    const evalContext = {
      user,
      tenantId: user?.tenantId,
      params: request.params,
      query: request.query,
      body: request.body,
      ...dynamicContext,
    };

    const targetResource = meta.resource || '*';
    const audit = engine.explain(meta.action, targetResource, evalContext);

    if (!audit.allowed) {
      throw new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        reason: audit.reason,
        decision: audit.decision,
        message: `Missing required permission: [${meta.action}] on resource [${targetResource}]`,
      });
    }

    return true;
  }
}
```

---

## 3. Registering in Modules and Controllers

### Register in Module (`src/invoice/invoice.module.ts`)

```typescript
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { InvoiceController } from './invoice.controller';
import { InvoiceService } from './invoice.service';
import { ZenRBACGuard } from '../auth/zen-auth.guard';

@Module({
  controllers: [InvoiceController],
  providers: [
    InvoiceService,
    {
      provide: APP_GUARD,
      useClass: ZenRBACGuard,
    },
  ],
})
export class InvoiceModule {}
```

### Controller Usage (`src/invoice/invoice.controller.ts`)

```typescript
import { Controller, Get, Post, Put, Body, Param } from '@nestjs/common';
import { Authorize } from '../auth/authorize.decorator';
import { InvoiceService } from './invoice.service';

@Controller('invoices')
export class InvoiceController {
  constructor(private readonly invoiceService: InvoiceService) {}

  // 1. Simple RBAC check
  @Get()
  @Authorize('read', 'invoice')
  findAll() {
    return this.invoiceService.getAll();
  }

  // 2. Dynamic ABAC check
  @Put(':id')
  @Authorize('edit', 'invoice', (req) => ({
    amount: req.body.amount,
  }))
  update(@Param('id') id: string, @Body() updateDto: any) {
    return this.invoiceService.update(id, updateDto);
  }
}
```

---

## 4. Class-Level & Zero-Code Controller Protection

Instead of decorating every single method, you can place `@Authorize` at the Controller class level, or protect entire modules automatically:

```typescript
@Controller('invoices')
@Authorize('manage', 'invoice') // 👈 All routes in this controller require 'invoice:manage'
export class InvoiceController {
  @Get()
  findAll() { ... }

  @Post()
  create() { ... }

  @Delete(':id')
  remove() { ... }
}
```
Combined with the global `APP_GUARD`, NestJS enforces role and database permissions dynamically before any controller logic executes.
