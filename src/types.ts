export type RuleEffect = 'ALLOW' | 'DENY';

export type ConditionOperator =
  | 'eq'
  | 'ne'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'in'
  | 'nin'
  | 'contains'
  | 'startsWith'
  | 'endsWith';

export type ConditionFunction = (context: EvaluationContext) => boolean;

export type RuleCondition = Record<string, any> | ConditionFunction;

export interface PermissionRule {
  action: string;
  resource?: string;
  effect?: RuleEffect;
  condition?: RuleCondition;
  tenantId?: string | number;
  description?: string;
}

export interface UserContext {
  id?: string | number;
  role?: string;
  roles?: string[];
  tenantId?: string | number;
  isSuperAdmin?: boolean;
  permissions?: Array<PermissionRule | string>;
  attributes?: Record<string, any>;
  [key: string]: any;
}

export interface EvaluationContext {
  user?: UserContext;
  resource?: any;
  tenantId?: string | number;
  [key: string]: any;
}

export interface ExplainResult {
  allowed: boolean;
  reason: string;
  matchedRule?: PermissionRule;
  decision: 'SUPERADMIN_BYPASS' | 'EXPLICIT_DENY' | 'EXPLICIT_ALLOW' | 'DEFAULT_DENY';
}

export interface StorageAdapter {
  getRolePermissions(roleId: string | number, tenantId?: string | number): Promise<PermissionRule[]>;
  getUserOverrides(userId: string | number, tenantId?: string | number): Promise<PermissionRule[]>;
  isSuperAdmin?(userId: string | number): Promise<boolean>;
}

export interface CacheStore {
  get(key: string): Promise<string | null> | string | null;
  set(key: string, value: string, ttlSeconds?: number): Promise<void> | void;
  del(key: string): Promise<void> | void;
}

export interface PostgrestFilterInstruction {
  method: 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'in' | 'like' | 'ilike';
  column: string;
  value: any;
}
