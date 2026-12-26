# Changelog

All notable changes to ZenRBAC are documented in this file.

## [1.0.0] - 2026-11-24

### Security
- **Superadmin elevation is no longer inferred from `user.isSuperAdmin`.** Guards and the factory only elevate when an explicit `isSuperAdmin(user, req)` callback returns true. Client-controlled flags cannot bypass authorization.
- **Tenant resolution no longer falls back to `req.tenantId`.** Without `resolveTenantId`, only `user.tenantId` from the authenticated user record is used. Headers such as `x-tenant-id` are never trusted by default.
- Tenant-scoped DENY rules fail closed: they apply when the evaluation context has no `tenantId` and are skipped only for a different tenant.
- Mongo `contains` / `startsWith` / `endsWith` now escape `*` and other regex metacharacters.
- Fail closed when ORM filter translation encounters matching DENY rules, unresolved dynamic references, unsupported conditions, or incomplete adapters.
- Prevent JSON cache serialization from dropping function or non-JSON-safe authorization conditions.
- Isolate cached engines by both user and tenant; support invalidation after role/permission mutations.
- Require real TypeORM operator functions for non-equality conditions; blocked/untranslatable TypeORM filters throw.
- Avoid importing optional React integration from the package root.

### Documentation
- Document security defaults (superadmin callback, tenant resolution).
- Document ORM filter limitations clearly (DENY present, function conditions, fail-closed behaviour).
- Document tenant-query and multi-tenancy expectations.

### Build
- Build package before running tests in CI and publish workflows.
- Build VitePress documentation in CI.
- `engines.node`, `sideEffects`, and `publishConfig` set for public publish.

## [1.2.0] - 2026-11-23

### Added
- Native query filtering for Prisma, Drizzle ORM, TypeORM, Sequelize, Supabase, and MongoDB.
- Built-in `explain()` method for audit trails and decision logging.
- `CachedZenEngineResolver` with in-memory TTL cache and optional Redis support.
- Ready-to-use `@Authorize()` decorator for NestJS.
- Comprehensive modular documentation site powered by VitePress.

### Fixed
- Hardened glob matching against regular expression denial of service (ReDoS).
- Added prototype pollution protections in path lookup functions.
- Removed arbitrary user ID superadmin elevation heuristics.

## [1.0.0] - Initial Release

- Core isomorphic RBAC evaluation engine.
- Express route guard middleware.
- React context provider and `<Can />` component.
