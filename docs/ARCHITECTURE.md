# ZenRBAC Architecture & Engineering Design Document

## 1. Overview & Problem Statement

Access control in modern full-stack web applications typically falls into one of two traps:
1. **Frontend-Backend Logic Drift:** Permission rules are rewritten separately in backend middleware (e.g., Express/NestJS guards) and frontend UI layers (e.g., React conditionally rendered components). Over time, rule definitions drift, causing visual inconsistencies or critical security vulnerabilities.
2. **Engine Overengineering:** Adopting complex external authorization policy engines (like Open Policy Agent / Rego, Casbin, or AWS Cedar) introduces significant operational complexity, binary build dependencies, memory overhead, or network hops on every HTTP request.

**ZenRBAC** provides a **zero-dependency, isomorphic, in-memory RBAC/ABAC engine** written entirely in pure TypeScript. It executes identically in browser runtimes (React, Vue, SPA environments) and Node.js backend runtimes (Express, Fastify, NestJS, Next.js).

---

## 2. Architecture & Decision Pipeline

```
                     Incoming Request / UI Render
                                 │
                                 ▼
                     ┌───────────────────────┐
                     │  Superadmin Bypass?   │───[YES]───► ALLOW
                     └───────────────────────┘
                                 │ [NO]
                                 ▼
                     ┌───────────────────────┐
                     │ Match DENY Rules      │───[MATCH]──► STRICT DENY (403)
                     │ (Action, Resource,    │
                     │  Tenant, Conditions)  │
                     └───────────────────────┘
                                 │ [NO MATCH]
                                 ▼
                     ┌───────────────────────┐
                     │ Match ALLOW Rules     │───[MATCH]──► ALLOW
                     │ (Action, Resource,    │
                     │  Tenant, Conditions)  │
                     └───────────────────────┘
                                 │ [NO MATCH]
                                 ▼
                         DEFAULT DENY (403)
```

### Key Principles

1. **Default-Deny Model:** If no rule explicitly allows an action, the evaluation default is strictly `false`.
2. **Strict-Deny Priority:** If both an `ALLOW` and a `DENY` rule match the action, resource, tenant, and conditions, the `DENY` rule always takes precedence.
3. **Isomorphic Zero-Dependency Guarantee:** ZenRBAC uses zero native C/C++ bindings or external NPM runtime dependencies, ensuring seamless execution on Edge runtimes (Vercel Edge, Cloudflare Workers) as well as traditional Node.js/browser platforms.
4. **Tenant Sandboxing:** Rules bound to a `tenantId` cannot match contexts with a different `tenantId`.

---

## 3. Mathematical Evaluation Model

Let:
- $\mathcal{A}$ be the universe of actions.
- $\mathcal{R}$ be the universe of resources.
- $\mathcal{T}$ be the universe of tenant identifiers.
- $\mathcal{C}$ be the evaluation context $\mathcal{C} = \{user, resource, params, query, body, \dots\}$.

A permission rule $r$ is a 5-tuple:
$$r = \langle \text{effect}, \text{action\_pattern}, \text{resource\_pattern}, \text{condition}, \text{tenant\_id} \rangle$$
where $\text{effect} \in \{\text{ALLOW}, \text{DENY}\}$.

For an evaluation request $q = \langle a, r, \mathcal{C} \rangle$:
1. If $isSuperAdmin(\mathcal{C}.user) = \text{true}$, return $\text{ALLOW}$.
2. If $\exists r \in Rules$ such that $r.\text{effect} = \text{DENY} \land \text{matches}(r, q)$, return $\text{DENY}$.
3. If $\exists r \in Rules$ such that $r.\text{effect} = \text{ALLOW} \land \text{matches}(r, q)$, return $\text{ALLOW}$.
4. Otherwise, return $\text{DENY}$.

---

## 4. Security Mitigations

### 4.1 Regular Expression Denial of Service (ReDoS)
When translating glob wildcards (such as `invoice:*` or `user.*`) into RegExp patterns, user-defined permission strings might contain regex control characters (`.`, `+`, `?`, `^`, `$`, `(`, `)`, `[`, `]`, `{`, `}`, `|`, `\`). 

ZenRBAC sanitizes all input strings by escaping all regex meta-characters before replacing the `*` token with `.*`:
```typescript
function escapeRegExp(str: string): string {
  return str.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
}
```

### 4.2 Prototype Pollution Prevention
When evaluating nested context paths (e.g., `resource.owner.id`), malicious payloads might attempt object prototype traversal. ZenRBAC's `getByPath` resolver explicitly forbids access to sensitive properties:
```typescript
if (part === '__proto__' || part === 'constructor' || part === 'prototype') {
  return undefined;
}
```

### 4.3 No Insecure Identity Heuristics
Traditional prototype systems sometimes treat low user IDs (like `id === 1` or `id === 0`) as superadmins. ZenRBAC requires explicit boolean flags (`isSuperAdmin: true`) or custom explicit validator callbacks.

---

## 5. Policy Separation Architecture: Administration (Database) vs Enforcement (Code)

A common developer question is: *"If our Admin configures roles and permissions in the database, why do we still tag routes and UI components in code?"*

ZenRBAC separates authorization into two independent lifecycles:

```
[Database / Admin Dashboard]                [Application Code]
(Policy Administration)                    (Policy Enforcement)
        │                                          │
        ▼                                          ▼
 Admin defines roles:                      Route Guard or UI Tag:
 - "MANAGER" has [user:create]              POST /api/users requires [user:create]
 - "AUDITOR" has [user:read]                Button renders if [user:create]
        │                                          │
        └─────────────────┬────────────────────────┘
                          │
                          ▼
                 [ZenRBAC Engine]
         (Evaluates at runtime in <1ms)
```

1. **The Route Tag is the Lock:** An API endpoint (`POST /api/users`) must declare what permission is required to enter (`user:create`). Without this declaration, the route is either unprotected or hardcoded with brittle if-else logic.
2. **The Database is the Key:** The Admin determines who holds the keys.
3. **Zero Redeployment:** Once the route lock is tagged in code, developers never touch authorization code again. When an Admin adds or revokes a role in the database, the route automatically enforces the change instantly.
