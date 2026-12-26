# Authorization Library Comparison Matrix

Compare ZenRBAC with other JavaScript / TypeScript authorization solutions:

| Feature | ZenRBAC | CASL | Casbin | AccessControl |
| :--- | :--- | :--- | :--- | :--- |
| **Runtime Dependencies** | **0 (Zero)** | Multiple | Multiple | Multiple |
| **Isomorphic (Browser + Node)** | Yes | Yes | Limited | No |
| **Native ORM Query Generation** | Prisma, Drizzle, TypeORM, Sequelize, Supabase, Mongo | Mongo only | Separate Adapters | No |
| **Decision Explainability** | Built-in (`explain()`) | Limited | Custom | No |
| **Built-in In-Memory Cache** | Included with TTL | No | External | No |
| **Strict DENY Priority** | Yes | Yes | Configurable | Limited |
| **Multi-Tenancy Scoping** | Strict Native `tenantId` Isolation | Manual | Manual | No |
| **Dynamic Function Conditions** | Native `(context) => boolean` | Limited | Custom Model | No |
| **Direct User Overrides** | Built-in (ALLOW/DENY overrides) | Manual rules | Manual | No |
| **Storage Management Adapter** | Prisma + Memory Built-in | External | Adapters | External |
| **Bundle Size Overhead** | Minimal | Moderate | Heavy | Moderate |

---

## When to choose ZenRBAC?

- You want one unified permission engine for both backend APIs (Express, Fastify, NestJS, Next.js) and frontend SPAs (React, Angular).
- You want database queries automatically filtered at the SQL/NoSQL level without manual query authoring.
- You want zero external runtime dependencies and instant $<1\text{ms}$ in-memory evaluation.
