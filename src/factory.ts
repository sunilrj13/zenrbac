import { ZenEngine } from './engine';
import { EvaluationContext, PermissionRule, CacheStore } from './types';
import { createZenGuard, createFastifyZenGuard, Authorize, GuardOptions } from './server';
import { CachedZenEngineResolver } from './cache';
import {
  RoleManagementAdapter,
  MemoryStorageAdapter,
  PrismaStorageAdapter,
  StoredRole,
  StoredPermission,
  StoredUserRole,
  StoredUserOverride,
} from './storage';

export type SupportedFramework = 'express' | 'fastify' | 'nestjs' | 'nextjs' | 'react' | 'angular' | 'core';
export type SupportedORM = 'prisma' | 'drizzle' | 'typeorm' | 'sequelize' | 'supabase' | 'mongoose' | 'none';

export interface ZenRBACConfig<
  TFramework extends SupportedFramework = 'core',
  TORM extends SupportedORM = 'none'
> {
  framework?: TFramework;
  orm?: TORM;
  defaultRules?: Array<PermissionRule | string>;
  isSuperAdmin?: (user: any, req?: any) => boolean;
  resolveUser?: (req: any) => any;
  resolveTenantId?: (req: any, user: any) => string | number | undefined;
  adapter?: RoleManagementAdapter;
  prisma?: any; // Shortcut: passing prisma automatically initializes PrismaStorageAdapter
  prismaUserRoleUniqueWhere?: (assignment: StoredUserRole) => Record<string, any>;
  cache?: {
    ttlSeconds?: number;
    cacheStore?: CacheStore;
    loadRules?: (userId: string | number, tenantId?: string | number) => Promise<{
      rules: Array<PermissionRule | string>;
      isSuperAdmin?: boolean;
    }>;
  };
}

// Framework-specific feature signatures
export interface ExpressFeature {
  guard: (actionOrOptions: string | GuardOptions, resource?: string) => (req: any, res: any, next: any) => Promise<any>;
}

export interface FastifyFeature {
  guard: (actionOrOptions: string | GuardOptions, resource?: string) => (request: any, reply: any) => Promise<any>;
}

export interface NestJSFeature {
  Authorize: (action: string, resource?: string, extractContext?: (req: any) => Record<string, any>) => any;
}

// ORM-specific query signatures
export interface PrismaFeature {
  toWhere: (action: string, resource?: string, context?: EvaluationContext) => Record<string, any>;
}

export interface DrizzleFeature {
  toFilter: (action: string, resource: string, table: Record<string, any>, operators: Record<string, any>, context?: EvaluationContext) => any;
}

export interface TypeORMFeature {
  toWhere: (action: string, resource?: string, context?: EvaluationContext, operators?: Record<string, (...args: any[]) => any>) => Record<string, any> | Array<Record<string, any>>;
}

export interface SequelizeFeature {
  toWhere: (action: string, resource?: string, context?: EvaluationContext) => Record<string | symbol, any>;
}

export interface SupabaseFeature {
  toFilter: (action: string, resource?: string, context?: EvaluationContext) => {
    blocked: boolean;
    instructions: Array<{ method: string; column: string; value: any }>;
    applyToQuery: (query: any) => any;
  };
}

export interface MongooseFeature {
  toFilter: (action: string, resource?: string, context?: EvaluationContext) => Record<string, any>;
}

export type ExtractFrameworkFeature<T extends SupportedFramework> =
  T extends 'express' ? ExpressFeature :
  T extends 'fastify' ? FastifyFeature :
  T extends 'nestjs' ? NestJSFeature :
  {};

export type ExtractORMFeature<T extends SupportedORM> =
  T extends 'prisma' ? PrismaFeature :
  T extends 'drizzle' ? DrizzleFeature :
  T extends 'typeorm' ? TypeORMFeature :
  T extends 'sequelize' ? SequelizeFeature :
  T extends 'supabase' ? SupabaseFeature :
  T extends 'mongoose' ? MongooseFeature :
  {};

// Core Engine functions always available
export interface ZenRBACCore {
  engine: ZenEngine;
  can: (action: string, resource?: string, context?: EvaluationContext) => boolean;
  cannot: (action: string, resource?: string, context?: EvaluationContext) => boolean;
  explain: (action: string, resource?: string, context?: EvaluationContext) => ReturnType<ZenEngine['explain']>;
  createEngine: (rules: Array<PermissionRule | string>, isSuper?: boolean) => ZenEngine;
  resolver?: CachedZenEngineResolver;

  // Storage / Role Management API
  storage: RoleManagementAdapter;
  createRole: (role: Omit<StoredRole, 'id' | 'createdAt'> & { id?: string }) => Promise<StoredRole>;
  getRole: (roleIdOrName: string, tenantId?: string | number) => Promise<StoredRole | null>;
  listRoles: (tenantId?: string | number) => Promise<StoredRole[]>;
  deleteRole: (roleId: string) => Promise<boolean>;
  assignPermission: (permission: Omit<StoredPermission, 'id'>) => Promise<StoredPermission>;
  revokePermission: (permissionId: string) => Promise<boolean>;
  getRolePermissions: (roleId: string) => Promise<PermissionRule[]>;
  assignUserRole: (assignment: StoredUserRole) => Promise<void>;
  revokeUserRole: (userId: string | number, roleId: string, tenantId?: string | number) => Promise<void>;
  getUserRoles: (userId: string | number, tenantId?: string | number) => Promise<StoredRole[]>;

  // Direct User Permission Overrides
  assignUserOverride: (override: Omit<StoredUserOverride, 'id'>) => Promise<StoredUserOverride>;
  revokeUserOverride: (overrideId: string) => Promise<boolean>;
  getUserOverrides: (userId: string | number, tenantId?: string | number) => Promise<PermissionRule[]>;

  // Aggregated rule evaluation
  getUserRules: (userId: string | number, tenantId?: string | number) => Promise<PermissionRule[]>;
  getUserEngine: (userId: string | number, tenantId?: string | number) => Promise<ZenEngine>;
}

export type ZenRBACInstance<
  TFramework extends SupportedFramework = 'core',
  TORM extends SupportedORM = 'none'
> = ZenRBACCore & ExtractFrameworkFeature<TFramework> & ExtractORMFeature<TORM>;

/**
 * Universal Factory Method:
 * Initializes ZenRBAC tailored strictly to the developer's selected framework and ORM.
 */
export function createZenRBAC<
  TFramework extends SupportedFramework = 'core',
  TORM extends SupportedORM = 'none'
>(
  config: ZenRBACConfig<TFramework, TORM> = {}
): ZenRBACInstance<TFramework, TORM> {
  const defaultRules = config.defaultRules || [];
  const engine = new ZenEngine(defaultRules);

  let storage: RoleManagementAdapter;
  if (config.adapter) {
    storage = config.adapter;
  } else if (config.prisma) {
    storage = new PrismaStorageAdapter({ prisma: config.prisma, userRoleUniqueWhere: config.prismaUserRoleUniqueWhere });
  } else {
    storage = new MemoryStorageAdapter();
  }

  let resolver: CachedZenEngineResolver | undefined;
  const loadRulesFn = config.cache?.loadRules || (async (userId, tenantId) => {
    const rules = await storage.getUserRules(userId, tenantId);
    return { rules, isSuperAdmin: false };
  });

  if (config.cache || config.adapter || config.prisma) {
    resolver = new CachedZenEngineResolver({
      loadRules: loadRulesFn,
      ttlSeconds: config.cache?.ttlSeconds,
      cacheStore: config.cache?.cacheStore,
    });
  }

  const base: ZenRBACCore = {
    engine,
    can: (action, resource = '*', context = {}) => engine.can(action, resource, context),
    cannot: (action, resource = '*', context = {}) => engine.cannot(action, resource, context),
    explain: (action, resource = '*', context = {}) => engine.explain(action, resource, context),
    createEngine: (rules, isSuper = false) => new ZenEngine(rules, isSuper),
    resolver,

    // Storage bindings
    storage,
    createRole: (role) => storage.createRole(role),
    getRole: (roleIdOrName, tenantId) => storage.getRole(roleIdOrName, tenantId),
    listRoles: (tenantId) => storage.listRoles(tenantId),
    deleteRole: async (roleId) => {
      const deleted = await storage.deleteRole(roleId);
      if (deleted) await resolver?.invalidateAll();
      return deleted;
    },
    assignPermission: async (perm) => {
      const res = await storage.assignPermission(perm);
      await resolver?.invalidateAll();
      return res;
    },
    revokePermission: async (permId) => {
      const revoked = await storage.revokePermission(permId);
      if (revoked) await resolver?.invalidateAll();
      return revoked;
    },
    getRolePermissions: (roleId) => storage.getRolePermissions(roleId),
    assignUserRole: async (assignment) => {
      await storage.assignUserRole(assignment);
      if (resolver) {
        if (assignment.tenantId == null) await resolver.invalidateAll();
        else await resolver.invalidate(assignment.userId, assignment.tenantId);
      }
    },
    revokeUserRole: async (userId, roleId, tenantId) => {
      await storage.revokeUserRole(userId, roleId, tenantId);
      if (tenantId == null) await resolver?.invalidateAll();
      else await resolver?.invalidate(userId, tenantId);
    },
    getUserRoles: (userId, tenantId) => storage.getUserRoles(userId, tenantId),
    assignUserOverride: async (override) => {
      const res = await storage.assignUserOverride(override);
      if (resolver) {
        if (override.tenantId == null) await resolver.invalidateAll();
        else await resolver.invalidate(override.userId, override.tenantId);
      }
      return res;
    },
    revokeUserOverride: async (overrideId) => {
      const revoked = await storage.revokeUserOverride(overrideId);
      if (revoked) await resolver?.invalidateAll();
      return revoked;
    },
    getUserOverrides: (userId, tenantId) => storage.getUserOverrides(userId, tenantId),
    getUserRules: (userId, tenantId) => storage.getUserRules(userId, tenantId),
    getUserEngine: async (userId, tenantId) => {
      if (resolver) {
        return resolver.getEngine(userId, tenantId);
      }
      const rules = await storage.getUserRules(userId, tenantId);
      return new ZenEngine(rules, false);
    },
  };

  const instance: any = { ...base };

  // Resolve database-backed rules automatically when a storage/cache adapter is configured.
  const getRequestEngine = resolver
    ? async (req: any): Promise<ZenEngine> => {
        const user = config.resolveUser ? config.resolveUser(req) : req.user;
        if (user?.id == null) return new ZenEngine([]);
        // Prefer explicit resolveTenantId. Fall back only to the authenticated
        // user record — never to raw request fields that may come from headers.
        const tenantId = config.resolveTenantId
          ? config.resolveTenantId(req, user)
          : user?.tenantId;
        const resolved = await base.getUserEngine(user.id, tenantId);
        // Superadmin elevation only via explicit server-side callback.
        if (config.isSuperAdmin?.(user, req)) {
          return new ZenEngine([...resolved.getRules()], true);
        }
        return resolved;
      }
    : undefined;

  // 1. Framework-Specific Injection
  if (config.framework === 'express') {
    instance.guard = createZenGuard({
      getEngine: getRequestEngine,
      resolveUser: config.resolveUser,
      resolveTenantId: config.resolveTenantId,
      isSuperAdmin: config.isSuperAdmin,
    });
  } else if (config.framework === 'fastify') {
    instance.guard = createFastifyZenGuard({
      getEngine: getRequestEngine,
      resolveUser: config.resolveUser,
      resolveTenantId: config.resolveTenantId,
      isSuperAdmin: config.isSuperAdmin,
    });
  } else if (config.framework === 'nestjs') {
    instance.Authorize = Authorize;
  }

  // 2. ORM-Specific Injection
  if (config.orm === 'prisma') {
    instance.toWhere = (action: string, resource: string = '*', context: EvaluationContext = {}) =>
      engine.toPrismaWhere(action, resource, context);
  } else if (config.orm === 'drizzle') {
    instance.toFilter = (
      action: string,
      resource: string = '*',
      table: Record<string, any>,
      operators: Record<string, any>,
      context: EvaluationContext = {}
    ) => engine.toDrizzleFilter(action, resource, table, operators, context);
  } else if (config.orm === 'typeorm') {
    instance.toWhere = (action: string, resource: string = '*', context: EvaluationContext = {}, operators: Record<string, (...args: any[]) => any> = {}) =>
      engine.toTypeORMWhere(action, resource, context, operators);
  } else if (config.orm === 'sequelize') {
    instance.toWhere = (action: string, resource: string = '*', context: EvaluationContext = {}) =>
      engine.toSequelizeWhere(action, resource, context);
  } else if (config.orm === 'supabase') {
    instance.toFilter = (action: string, resource: string = '*', context: EvaluationContext = {}) =>
      engine.toSupabaseFilter(action, resource, context);
  } else if (config.orm === 'mongoose') {
    instance.toFilter = (action: string, resource: string = '*', context: EvaluationContext = {}) =>
      engine.toMongoFilter(action, resource, context);
  }

  return instance as ZenRBACInstance<TFramework, TORM>;
}
