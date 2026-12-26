# Angular Integration Guide

ZenRBAC provides first-class support for modern Angular (v14+) with standalone providers, dependency-injected services, structural directives, and functional route guards.

---

## 1. Installation

Install ZenRBAC in your Angular project:

```bash
npm install zenrbac
```

---

## 2. Application Setup (`app.config.ts`)

In modern standalone Angular applications, register ZenRBAC using `provideZenRBAC()` in your `app.config.ts`:

```typescript
import { ApplicationConfig } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideZenRBAC } from 'zenrbac/angular';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideRouter(routes),
    provideZenRBAC({
      rules: [
        'invoice:read',
        {
          action: 'delete',
          resource: 'invoice',
          effect: 'ALLOW',
          condition: {
            'resource.department': '$user.department',
          },
        },
      ],
    }),
  ],
};
```

---

## 3. Dynamic Rule Loading with `ZenRBACService`

When your user logs in and permissions are fetched from your backend API:

```typescript
import { Component, inject, OnInit } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { ZenRBACService } from 'zenrbac/angular';

@Component({
  selector: 'app-root',
  standalone: true,
  templateUrl: './app.component.html',
})
export class AppComponent implements OnInit {
  private http = inject(HttpClient);
  private zenAuth = inject(ZenRBACService);

  ngOnInit() {
    this.http.get<any[]>('/api/me/permissions').subscribe((rules) => {
      this.zenAuth.setRules(rules);
    });
  }
}
```

---

## 4. Template Authorization with `*zenCan` Directive

Import `ZenCanDirective` into your standalone component to conditionally render DOM elements based on user permissions:

```typescript
import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ZenCanDirective } from 'zenrbac/angular';

@Component({
  selector: 'app-invoice-card',
  standalone: true,
  imports: [CommonModule, ZenCanDirective],
  template: `
    <div class="card">
      <h3>Invoice #{{ invoice.id }}</h3>

      <!-- 1. Colon shorthand notation -->
      <button *zenCan="'invoice:download'">Download PDF</button>

      <!-- 2. Array format with ABAC Context -->
      <button *zenCan="['delete', 'invoice', { resource: invoice }]">
        Delete Invoice
      </button>

      <!-- 3. Fallback UI when permission is denied -->
      <button *zenCan="'invoice:edit'; else locked">
        Edit Invoice
      </button>

      <ng-template #locked>
        <span class="badge">View Only</span>
      </ng-template>
    </div>
  `,
})
export class InvoiceCardComponent {
  invoice = { id: 101, department: 'Finance' };
}
```

---

## 5. Route Guards (`createZenRouteGuard`)

Protect Angular routes using modern functional route guards:

```typescript
import { Routes } from '@angular/router';
import { createZenRouteGuard } from 'zenrbac/angular';

export const routes: Routes = [
  {
    path: 'admin',
    loadComponent: () => import('./admin/admin.component').then((m) => m.AdminComponent),
    canActivate: [
      createZenRouteGuard({
        action: 'access',
        resource: 'admin_dashboard',
        redirectTo: '/forbidden',
      }),
    ],
  },
  {
    path: 'invoices',
    loadComponent: () => import('./invoices/invoices.component').then((m) => m.InvoicesComponent),
    canActivate: [
      createZenRouteGuard(['read', 'invoice']),
    ],
  },
];
```

With this central route table, components (`AdminComponent`, `InvoicesComponent`) require zero manual authorization checks. If an Admin revokes the role in the database, the Angular Router intercepts the transition and redirects automatically.

---

## 6. Decision Audits & Explainability

Use `explain()` inside Angular component logic to display why an action is allowed or restricted:

```typescript
import { Component, inject } from '@angular/core';
import { ZenRBACService } from 'zenrbac/angular';

@Component({
  selector: 'app-audit-badge',
  standalone: true,
  template: `
    <p>Decision: {{ audit.decision }} (Reason: {{ audit.reason }})</p>
  `,
})
export class AuditBadgeComponent {
  private zenAuth = inject(ZenRBACService);

  audit = this.zenAuth.explain('delete', 'invoice');
}
```
