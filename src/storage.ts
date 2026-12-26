import { PermissionRule, RuleEffect, RuleCondition } from './types';

export interface StoredRole {
  id: string;
  name: string;
  tenantId?: string | number;
  description?: string;
  createdAt?: Date;
}

export interface StoredPermission {
  id: string;
  roleId: string;
  action: string;
  resource: string;
  effect: RuleEffect;
  condition?: RuleCondition;
  tenantId?: string | number;
}

export interface StoredUserRole {
  userId: string | number;
  roleId: string;
  tenantId?: string | number;
}

export interface StoredUserOverride {
  id: string;
  userId: string | number;
  action: string;
  resource: string;
  effect: RuleEffect;
  condition?: RuleCondition;
  tenantId?: string | number;
}

export interface RoleManagementAdapter {
  // Roles
  createRole(role: Omit<StoredRole, 'id' | 'createdAt'> & { id?: string }): Promise<StoredRole>;
  getRole(roleIdOrName: string, tenantId?: string | number): Promise<StoredRole | null>;
  listRoles(tenantId?: string | number): Promise<StoredRole[]>;
  deleteRole(roleId: string): Promise<boolean>;

  // Role Permissions
  assignPermission(permission: Omit<StoredPermission, 'id'>): Promise<StoredPermission>;
  revokePermission(permissionId: string): Promise<boolean>;
  getRolePermissions(roleId: string): Promise<PermissionRule[]>;

  // User Roles
  assignUserRole(assignment: StoredUserRole): Promise<void>;
  revokeUserRole(userId: string | number, roleId: string, tenantId?: string | number): Promise<void>;
  getUserRoles(userId: string | number, tenantId?: string | number): Promise<StoredRole[]>;

  // Direct User Permission Overrides (Allow or Deny without creating a role)
  assignUserOverride(override: Omit<StoredUserOverride, 'id'>): Promise<StoredUserOverride>;
  revokeUserOverride(overrideId: string): Promise<boolean>;
  getUserOverrides(userId: string | number, tenantId?: string | number): Promise<PermissionRule[]>;

  // Aggregated rules for user (Roles + Direct User Overrides)
  getUserRules(userId: string | number, tenantId?: string | number): Promise<PermissionRule[]>;
}

/**
 * Built-in High-Performance Memory Storage Adapter.
 */
export class MemoryStorageAdapter implements RoleManagementAdapter {
  private roles = new Map<string, StoredRole>();
  private permissions = new Map<string, StoredPermission>();
  private userRoles: StoredUserRole[] = [];
  private userOverrides = new Map<string, StoredUserOverride>();

  public async createRole(role: Omit<StoredRole, 'id' | 'createdAt'> & { id?: string }): Promise<StoredRole> {
    const id = role.id || `role_${Math.random().toString(36).slice(2, 9)}`;
    const stored: StoredRole = {
      ...role,
      id,
      createdAt: new Date(),
    };
    this.roles.set(id, stored);
    return stored;
  }

  public async getRole(roleIdOrName: string, tenantId?: string | number): Promise<StoredRole | null> {
    for (const role of this.roles.values()) {
      if (role.id === roleIdOrName || role.name === roleIdOrName) {
        if (tenantId == null || role.tenantId == null || role.tenantId === tenantId) {
          return role;
        }
      }
    }
    return null;
  }

  public async listRoles(tenantId?: string | number): Promise<StoredRole[]> {
    const list: StoredRole[] = [];
    for (const role of this.roles.values()) {
      if (tenantId == null || role.tenantId == null || role.tenantId === tenantId) {
        list.push(role);
      }
    }
    return list;
  }

  public async deleteRole(roleId: string): Promise<boolean> {
    const existed = this.roles.delete(roleId);
    if (existed) {
      for (const [permId, perm] of this.permissions.entries()) {
        if (perm.roleId === roleId) {
          this.permissions.delete(permId);
        }
      }
      this.userRoles = this.userRoles.filter((ur) => ur.roleId !== roleId);
    }
    return existed;
  }

  public async assignPermission(permission: Omit<StoredPermission, 'id'>): Promise<StoredPermission> {
    const id = `perm_${Math.random().toString(36).slice(2, 9)}`;
    const stored: StoredPermission = { ...permission, id };
    this.permissions.set(id, stored);
    return stored;
  }

  public async revokePermission(permissionId: string): Promise<boolean> {
    return this.permissions.delete(permissionId);
  }

  public async getRolePermissions(roleId: string): Promise<PermissionRule[]> {
    const rules: PermissionRule[] = [];
    for (const perm of this.permissions.values()) {
      if (perm.roleId === roleId) {
        rules.push({
          action: perm.action,
          resource: perm.resource,
          effect: perm.effect,
          condition: perm.condition,
          tenantId: perm.tenantId,
        });
      }
    }
    return rules;
  }

  public async assignUserRole(assignment: StoredUserRole): Promise<void> {
    const exists = this.userRoles.some(
      (ur) => ur.userId === assignment.userId && ur.roleId === assignment.roleId && ur.tenantId === assignment.tenantId
    );
    if (!exists) {
      this.userRoles.push(assignment);
    }
  }

  public async revokeUserRole(userId: string | number, roleId: string, tenantId?: string | number): Promise<void> {
    this.userRoles = this.userRoles.filter(
      (ur) => !(ur.userId === userId && ur.roleId === roleId && (tenantId == null || ur.tenantId === tenantId))
    );
  }

  public async getUserRoles(userId: string | number, tenantId?: string | number): Promise<StoredRole[]> {
    const roleIds = this.userRoles
      .filter((ur) => ur.userId === userId && (tenantId == null || ur.tenantId == null || ur.tenantId === tenantId))
      .map((ur) => ur.roleId);

    const roles: StoredRole[] = [];
    for (const id of roleIds) {
      const r = this.roles.get(id);
      if (r && (tenantId == null || r.tenantId == null || r.tenantId === tenantId)) roles.push(r);
    }
    return roles;
  }

  public async assignUserOverride(override: Omit<StoredUserOverride, 'id'>): Promise<StoredUserOverride> {
    const id = `ovr_${Math.random().toString(36).slice(2, 9)}`;
    const stored: StoredUserOverride = { ...override, id };
    this.userOverrides.set(id, stored);
    return stored;
  }

  public async revokeUserOverride(overrideId: string): Promise<boolean> {
    return this.userOverrides.delete(overrideId);
  }

  public async getUserOverrides(userId: string | number, tenantId?: string | number): Promise<PermissionRule[]> {
    const rules: PermissionRule[] = [];
    for (const ovr of this.userOverrides.values()) {
      if (ovr.userId === userId) {
        if (tenantId == null || ovr.tenantId == null || ovr.tenantId === tenantId) {
          rules.push({
            action: ovr.action,
            resource: ovr.resource,
            effect: ovr.effect,
            condition: ovr.condition,
            tenantId: ovr.tenantId,
          });
        }
      }
    }
    return rules;
  }

  public async getUserRules(userId: string | number, tenantId?: string | number): Promise<PermissionRule[]> {
    const roles = await this.getUserRoles(userId, tenantId);
    const rules: PermissionRule[] = [];

    // 1. Load role permissions
    for (const role of roles) {
      const roleRules = await this.getRolePermissions(role.id);
      rules.push(...roleRules);
    }

    // 2. Load direct user overrides (can be individual ALLOW or individual strict DENY)
    const directOverrides = await this.getUserOverrides(userId, tenantId);
    rules.push(...directOverrides);

    return rules;
  }
}

/**
 * Real Prisma Database Storage Adapter.
 * Connects directly to real PostgreSQL, MySQL, SQLite or MongoDB via user's PrismaClient.
 */
export class PrismaStorageAdapter implements RoleManagementAdapter {
  private prisma: any;
  private roleModel: string;
  private permissionModel: string;
  private userRoleModel: string;
  private overrideModel: string;
  private userRoleUniqueWhere?: (assignment: StoredUserRole) => Record<string, any>;

  constructor(options: {
    prisma: any;
    roleModel?: string;
    permissionModel?: string;
    userRoleModel?: string;
    overrideModel?: string;
    /** Customize the Prisma unique selector for tenant-aware user-role assignments. */
    userRoleUniqueWhere?: (assignment: StoredUserRole) => Record<string, any>;
  }) {
    this.prisma = options.prisma;
    this.roleModel = options.roleModel || 'role';
    this.permissionModel = options.permissionModel || 'permission';
    this.userRoleModel = options.userRoleModel || 'userRole';
    this.overrideModel = options.overrideModel || 'userOverride';
    this.userRoleUniqueWhere = options.userRoleUniqueWhere;
  }

  public async createRole(role: Omit<StoredRole, 'id' | 'createdAt'> & { id?: string }): Promise<StoredRole> {
    return this.prisma[this.roleModel].create({ data: role });
  }

  public async getRole(roleIdOrName: string, tenantId?: string | number): Promise<StoredRole | null> {
    const where: any = {
      OR: [{ id: roleIdOrName }, { name: roleIdOrName }],
    };
    if (tenantId != null) {
      where.AND = [{ OR: [{ tenantId }, { tenantId: null }] }];
    }
    return this.prisma[this.roleModel].findFirst({ where });
  }

  public async listRoles(tenantId?: string | number): Promise<StoredRole[]> {
    const where: any = {};
    if (tenantId != null) where.OR = [{ tenantId }, { tenantId: null }];
    return this.prisma[this.roleModel].findMany({ where });
  }

  public async deleteRole(roleId: string): Promise<boolean> {
    try {
      await this.prisma[this.roleModel].delete({ where: { id: roleId } });
      return true;
    } catch {
      return false;
    }
  }

  public async assignPermission(permission: Omit<StoredPermission, 'id'>): Promise<StoredPermission> {
    return this.prisma[this.permissionModel].create({ data: permission });
  }

  public async revokePermission(permissionId: string): Promise<boolean> {
    try {
      await this.prisma[this.permissionModel].delete({ where: { id: permissionId } });
      return true;
    } catch {
      return false;
    }
  }

  public async getRolePermissions(roleId: string): Promise<PermissionRule[]> {
    const perms = await this.prisma[this.permissionModel].findMany({ where: { roleId } });
    return perms.map((p: any) => ({
      action: p.action,
      resource: p.resource,
      effect: p.effect,
      condition: p.condition,
      tenantId: p.tenantId,
    }));
  }

  public async assignUserRole(assignment: StoredUserRole): Promise<void> {
    if (assignment.tenantId != null && !this.userRoleUniqueWhere) {
      throw new Error(
        'Tenant-scoped Prisma user-role assignments require userRoleUniqueWhere. ' +
        'Configure it with the composite unique selector used by your Prisma schema.'
      );
    }

    await this.prisma[this.userRoleModel].upsert({
      where: this.userRoleUniqueWhere
        ? this.userRoleUniqueWhere(assignment)
        : { userId_roleId: { userId: assignment.userId, roleId: assignment.roleId } },
      create: assignment,
      update: {},
    });
  }

  public async revokeUserRole(userId: string | number, roleId: string, tenantId?: string | number): Promise<void> {
    const where: any = { userId, roleId };
    if (tenantId != null) where.tenantId = tenantId;
    await this.prisma[this.userRoleModel].deleteMany({ where });
  }

  public async getUserRoles(userId: string | number, tenantId?: string | number): Promise<StoredRole[]> {
    const where: any = { userId };
    if (tenantId != null) where.AND = [{ OR: [{ tenantId }, { tenantId: null }] }];
    const records = await this.prisma[this.userRoleModel].findMany({
      where,
      include: { role: true },
    });
    return records.map((r: any) => r.role).filter((role: any) => Boolean(role) && (tenantId == null || role.tenantId == null || role.tenantId === tenantId));
  }

  public async assignUserOverride(override: Omit<StoredUserOverride, 'id'>): Promise<StoredUserOverride> {
    if (!this.prisma[this.overrideModel]) {
      throw new Error(`Prisma model [${this.overrideModel}] not found on PrismaClient.`);
    }
    return this.prisma[this.overrideModel].create({ data: override });
  }

  public async revokeUserOverride(overrideId: string): Promise<boolean> {
    try {
      await this.prisma[this.overrideModel].delete({ where: { id: overrideId } });
      return true;
    } catch {
      return false;
    }
  }

  public async getUserOverrides(userId: string | number, tenantId?: string | number): Promise<PermissionRule[]> {
    if (!this.prisma[this.overrideModel]) return [];
    const where: any = { userId };
    if (tenantId != null) where.AND = [{ OR: [{ tenantId }, { tenantId: null }] }];
    const records = await this.prisma[this.overrideModel].findMany({ where });
    return records.map((r: any) => ({
      action: r.action,
      resource: r.resource,
      effect: r.effect,
      condition: r.condition,
      tenantId: r.tenantId,
    }));
  }

  public async getUserRules(userId: string | number, tenantId?: string | number): Promise<PermissionRule[]> {
    const roles = await this.getUserRoles(userId, tenantId);
    const rules: PermissionRule[] = [];

    for (const role of roles) {
      const perms = await this.getRolePermissions(role.id);
      rules.push(...perms);
    }

    const overrides = await this.getUserOverrides(userId, tenantId);
    rules.push(...overrides);

    return rules;
  }
}
