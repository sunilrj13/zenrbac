# Next.js Fullstack Architecture Guide

ZenRBAC provides zero-drift authorization across the entire Next.js lifecycle: **Server Actions**, **Route Handlers**, **Server Components**, and **Client Components**.

---

## The Next.js Authorization Dilemma

Fullstack frameworks often suffer from logic duplication:
1. Server actions perform authorization checks using database queries.
2. Route handlers use middleware or inline statements.
3. React UI components re-implement similar if/else visibility checks on buttons and navbars.

**With ZenRBAC**, the exact same rule set governs the server and the browser:

```
                  User Login (Auth.js / NextAuth / Clerk)
                                   │
                    Permissions Array Loaded into Session
                                   │
            ┌──────────────────────┴──────────────────────┐
            ▼                                             ▼
 [Server-Side: Actions & API]                   [Client-Side: React UI]
 const engine = new ZenEngine(session.rules);   <ZenRBACProvider rules={session.rules}>
 if (engine.cannot('delete', 'org')) { ... }      <Can I="delete" a="org">
                                                   <button>Delete</button>
                                                  </Can>
```

---

## 1. Centralized Server Helper (`lib/auth.ts`)

```typescript
import { getServerSession } from 'next-auth';
import { ZenEngine } from 'zenrbac';

export async function getAuthenticatedEngine() {
  const session = await getServerSession();
  const user = session?.user as any;

  if (!user) {
    return { user: null, engine: null, isAuthenticated: false };
  }

  const engine = new ZenEngine(user.permissions || [], Boolean(user.isSuperAdmin));

  return {
    user,
    engine,
    isAuthenticated: true,
  };
}
```

---

## 2. Server Action Protection (`app/actions/deployments.ts`)

Server Actions must always perform strict server-side authorization:

```typescript
'use server';

import { getAuthenticatedEngine } from '@/lib/auth';
import { revalidatePath } from 'next/cache';

export async function triggerDeploymentAction(projectId: string, environment: 'staging' | 'production') {
  const { user, engine, isAuthenticated } = await getAuthenticatedEngine();

  if (!isAuthenticated || !engine) {
    throw new Error('401 Unauthorized: Please sign in.');
  }

  // ABAC check: Production deployments may require specific lead roles
  const canDeploy = engine.can('deploy', 'project', {
    user,
    environment,
    tenantId: user.tenantId,
  });

  if (!canDeploy) {
    const audit = engine.explain('deploy', 'project', { environment });
    throw new Error(`403 Forbidden: ${audit.reason}`);
  }

  // Execute deployment pipeline...
  revalidatePath(`/projects/${projectId}`);
  return { success: true, message: `Deployment triggered for ${environment}` };
}
```

---

## 3. Client UI Wrapper (`app/projects/[id]/page.tsx`)

Render UI components declaratively using the `<Can />` wrapper component:

```tsx
'use client';

import { Can, useZenRBAC } from 'zenrbac/react';
import { triggerDeploymentAction } from '@/app/actions/deployments';

export default function ProjectDashboard({ project }: { project: any }) {
  const { can } = useZenRBAC();

  return (
    <div className="dashboard-container">
      <h1>{project.name}</h1>

      {/* Production Deploy button only appears if permitted */}
      <Can
        I="deploy"
        a="project"
        context={{ environment: 'production' }}
        fallback={<p className="text-muted">Production deployments require Lead Engineer privileges.</p>}
      >
        <button
          className="btn-primary"
          onClick={() => triggerDeploymentAction(project.id, 'production')}
        >
          Promote to Production
        </button>
      </Can>

      {/* Administrative Delete Action */}
      {can('delete', 'project') && (
        <button className="btn-danger">Archive Project</button>
      )}
    </div>
  );
}
```

---

## 4. Centralized Zero-Code Route Protection (`middleware.ts`)

Instead of guarding pages and API routes individually, you can protect your entire Next.js application from a single central permission table in `middleware.ts`:

```typescript
// middleware.ts
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { ZenEngine } from 'zenrbac';

// 1. Central permission map for pages and route handlers
const routePermissions: Record<string, string> = {
  '/admin': 'admin:access',
  '/settings/billing': 'billing:manage',
  '/api/users': 'user:read',
};

export function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const requiredPermission = routePermissions[pathname];

  if (!requiredPermission) {
    return NextResponse.next();
  }

  // Extract session/token permissions
  const token = request.cookies.get('session')?.value;
  // ... decode user permissions from token/session
  const userPermissions = ['user:read']; // example

  const engine = new ZenEngine(userPermissions);

  if (engine.cannot(requiredPermission)) {
    // Redirect unauthorized page requests to login / 403
    return NextResponse.redirect(new URL('/unauthorized', request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/admin/:path*', '/settings/:path*', '/api/:path*'],
};
```
With this setup, unauthorized requests are blocked at the edge before any Server Component or Server Action ever renders.
