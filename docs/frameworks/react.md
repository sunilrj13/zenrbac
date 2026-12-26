# React SPA Guide for ZenRBAC

This guide demonstrates how to manage declarative UI access control in React Single Page Applications (Vite, Create React App, Webpack) using ZenRBAC.

---

## 1. Installation

```bash
npm install zenrbac react
```

---

## 2. Setting Up the Provider (`<ZenRBACProvider />`)

Wrap your root application component with `ZenRBACProvider` after loading the authenticated user:

```tsx
// src/main.tsx or src/App.tsx
import React, { useState, useEffect } from 'react';
import ReactDOM from 'react-dom/client';
import { ZenRBACProvider } from 'zenrbac/react';
import { Dashboard } from './Dashboard';

export function Root() {
  const [user, setUser] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Fetch profile and assigned permissions from backend API
    fetch('/api/auth/me')
      .then((res) => res.json())
      .then((data) => {
        setUser(data.user);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  if (loading) return <div>Loading permissions...</div>;
  if (!user) return <div>Please log in</div>;

  return (
    <ZenRBACProvider rules={user.permissions} isSuperAdmin={user.isSuperAdmin}>
      <Dashboard user={user} />
    </ZenRBACProvider>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(<Root />);
```

---

## 3. Declarative Component (`<Can />`)

Use the `<Can />` wrapper component to show or hide buttons, menus, and sections:

```tsx
import React from 'react';
import { Can } from 'zenrbac/react';

export function InvoiceCard({ invoice }: { invoice: any }) {
  return (
    <div style={{ border: '1px solid #ddd', padding: '16px', borderRadius: '8px' }}>
      <h3>Invoice #{invoice.id}</h3>
      <p>Amount: ₹{invoice.amount}</p>

      {/* Basic Action Check */}
      <Can I="view" a="invoice">
        <button>View Details</button>
      </Can>

      {/* ABAC Check with Condition */}
      <Can
        I="edit"
        a="invoice"
        context={{ amount: invoice.amount }}
        fallback={<span style={{ color: 'gray' }}>Read-only</span>}
      >
        <button onClick={() => alert('Edit clicked')}>Edit Invoice</button>
      </Can>

      {/* Delete Button with Fallback */}
      <Can
        I="delete"
        a="invoice"
        fallback={<button disabled>Cannot Delete</button>}
      >
        <button style={{ color: 'red' }}>Delete</button>
      </Can>
    </div>
  );
}
```

---

## 4. Programmatic Evaluation (`useZenRBAC()`)

When you need conditional logic in code (such as inside `useEffect`, navigation hooks, or table column definitions), use the `useZenRBAC` hook:

```tsx
import React from 'react';
import { useZenRBAC } from 'zenrbac/react';
import { useNavigate } from 'react-router-dom';

export function NavigationBar() {
  const { can, cannot } = useZenRBAC();
  const navigate = useNavigate();

  const handleAdminClick = () => {
    if (can('access', 'admin_panel')) {
      navigate('/admin');
    } else {
      alert('You do not have access to the Admin panel');
    }
  };

  return (
    <nav>
      <a href="/dashboard">Dashboard</a>

      {/* Conditionally rendered link */}
      {can('read', 'analytics') && <a href="/analytics">Analytics</a>}

      <button onClick={handleAdminClick}>Admin Panel</button>

      {cannot('export', 'reports') && (
        <small style={{ color: '#888' }}>Exporting disabled for your role</small>
      )}
    </nav>
  );
}
```

---

## 5. Centralized Page Route Protection (React Router)

Instead of checking permissions inside individual page components, guard entire routes centrally using a reusable `ProtectedRoute` wrapper:

```tsx
import React from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { useZenRBAC } from 'zenrbac/react';

export function ProtectedRoute({
  action,
  resource,
  redirectTo = '/unauthorized',
}: {
  action: string;
  resource: string;
  redirectTo?: string;
}) {
  const { can } = useZenRBAC();

  if (!can(action, resource)) {
    return <Navigate to={redirectTo} replace />;
  }

  return <Outlet />;
}

// In your AppRoutes.tsx:
export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />

      {/* Centrally Protected Admin Subtree */}
      <Route element={<ProtectedRoute action="access" resource="admin_panel" />}>
        <Route path="/admin" element={<AdminDashboard />} />
        <Route path="/admin/users" element={<UserManagementPage />} />
      </Route>
    </Routes>
  );
}
```
With this pattern, individual page components never need manual authorization checks. If the role or permission is revoked in the backend database, access is blocked at the route level automatically.
