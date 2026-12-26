import { PermissionRule, EvaluationContext, ExplainResult, PostgrestFilterInstruction, RuleCondition } from './types';

/**
 * Escapes characters with special meaning in Regular Expressions.
 */
function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Safely resolves nested property paths (such as 'resource.ownerId' or 'user.role').
 * Defends against prototype pollution.
 */
export function getByPath(obj: any, path: string): any {
  if (obj == null || typeof obj !== 'object') return undefined;

  const parts = path.split('.');
  let current: any = obj;

  for (const part of parts) {
    if (part === '__proto__' || part === 'constructor' || part === 'prototype') {
      return undefined;
    }
    if (current == null || typeof current !== 'object') {
      return undefined;
    }
    current = current[part];
  }

  return current;
}

/**
 * Robust glob and wildcard matcher avoiding ReDoS vulnerabilities.
 */
export function matchSlug(pattern: string, target: string): boolean {
  if (!pattern || !target) return false;
  if (pattern === '*' || pattern === target) return true;

  if (!pattern.includes('*')) return false;

  // Greedy glob matching avoids constructing a potentially backtracking-heavy RegExp.
  let p = 0;
  let t = 0;
  let lastStar = -1;
  let lastMatch = 0;
  while (t < target.length) {
    if (p < pattern.length && pattern[p] === target[t]) { p++; t++; continue; }
    if (p < pattern.length && pattern[p] === '*') { lastStar = p++; lastMatch = t; continue; }
    if (lastStar !== -1) { p = lastStar + 1; t = ++lastMatch; continue; }
    return false;
  }
  while (p < pattern.length && pattern[p] === '*') p++;
  return p === pattern.length;
}


/** Returns true when a condition cannot be represented safely as a static ORM filter. */
function hasUnsafeOrmCondition(condition: unknown, context: EvaluationContext): boolean {
  if (typeof condition === 'function') return true;
  if (!condition || typeof condition !== 'object') return false;
  for (const [key, value] of Object.entries(condition as Record<string, unknown>)) {
    if (value === undefined) return true;
    if ((key.endsWith('_in') || key.endsWith('_nin')) && !Array.isArray(value)) return true;
    if (key.startsWith('$') && !['$and', '$or'].includes(key)) return true;
    if (typeof value === 'string' && value.startsWith('$') && !value.startsWith('$$')) {
      if (getByPath(context, value.slice(1)) === undefined) return true;
    }
    if (Array.isArray(value)) {
      if (value.some((item) => hasUnsafeOrmCondition(item, context))) return true;
    } else if (value && typeof value === 'object' && hasUnsafeOrmCondition(value, context)) {
      return true;
    }
  }
  return false;
}

/**
 * Evaluates contextual conditions against evaluation context.
 * Supports static JSON conditions and dynamic custom functions.
 */
export function evaluateCondition(condition: RuleCondition, context: Record<string, any>): boolean {
  if (condition == null) return true;
  if (!context || typeof context !== 'object') return false;

  // 1. Dynamic Functional Condition Support
  if (typeof condition === 'function') {
    try {
      return Boolean(condition(context));
    } catch {
      return false;
    }
  }

  if (typeof condition !== 'object') return false;

  for (const [key, rawExpected] of Object.entries(condition)) {
    if (rawExpected === undefined) return false;

    // 2. Compound Logical Operators
    if (key === '$and') {
      if (!Array.isArray(rawExpected)) return false;
      const allPassed = rawExpected.every((subCond) => evaluateCondition(subCond, context));
      if (!allPassed) return false;
      continue;
    }

    if (key === '$or') {
      if (!Array.isArray(rawExpected) || rawExpected.length === 0) return false;
      const anyPassed = rawExpected.some((subCond) => evaluateCondition(subCond, context));
      if (!anyPassed) return false;
      continue;
    }

    if (key === '$nor') {
      if (!Array.isArray(rawExpected)) return false;
      const anyPassed = rawExpected.some((subCond) => evaluateCondition(subCond, context));
      if (anyPassed) return false;
      continue;
    }

    // 3. Resolve dynamic context path reference ($user.id)
    let expectedValue = rawExpected;
    if (typeof rawExpected === 'string' && rawExpected.startsWith('$') && !rawExpected.startsWith('$$')) {
      const refPath = rawExpected.slice(1);
      expectedValue = getByPath(context, refPath);
      if (expectedValue === undefined) return false;
    } else if (typeof rawExpected === 'string' && rawExpected.startsWith('$$')) {
      expectedValue = rawExpected.slice(1);
    }

    // 4. Determine operator and target field
    let field = key;
    let op = 'eq';

    const operators = [
      '_gte', '_lte', '_ne', '_gt', '_lt',
      '_in', '_nin', '_contains', '_startsWith', '_endsWith', '_eq'
    ];

    for (const suffix of operators) {
      if (key.endsWith(suffix)) {
        field = key.slice(0, -suffix.length);
        op = suffix.slice(1);
        break;
      }
    }

    const actualValue = field.includes('.') ? getByPath(context, field) : context[field];

    // 5. Operator evaluation
    switch (op) {
      case 'eq':
        if (actualValue !== expectedValue) return false;
        break;

      case 'ne':
        if (actualValue === expectedValue) return false;
        break;

      case 'gt':
        if (typeof actualValue !== 'number' || typeof expectedValue !== 'number' || actualValue <= expectedValue) return false;
        break;

      case 'gte':
        if (typeof actualValue !== 'number' || typeof expectedValue !== 'number' || actualValue < expectedValue) return false;
        break;

      case 'lt':
        if (typeof actualValue !== 'number' || typeof expectedValue !== 'number' || actualValue >= expectedValue) return false;
        break;

      case 'lte':
        if (typeof actualValue !== 'number' || typeof expectedValue !== 'number' || actualValue > expectedValue) return false;
        break;

      case 'in':
        if (!Array.isArray(expectedValue) || !expectedValue.includes(actualValue)) return false;
        break;

      case 'nin':
        if (!Array.isArray(expectedValue) || expectedValue.includes(actualValue)) return false;
        break;

      case 'contains':
        if (Array.isArray(actualValue)) {
          if (!actualValue.includes(expectedValue)) return false;
        } else if (typeof actualValue === 'string') {
          if (!actualValue.includes(String(expectedValue))) return false;
        } else {
          return false;
        }
        break;

      case 'startsWith':
        if (typeof actualValue !== 'string' || !actualValue.startsWith(String(expectedValue))) {
          return false;
        }
        break;

      case 'endsWith':
        if (typeof actualValue !== 'string' || !actualValue.endsWith(String(expectedValue))) {
          return false;
        }
        break;

      default:
        if (actualValue !== expectedValue) return false;
    }
  }

  return true;
}

export class ZenEngine {
  private rules: PermissionRule[] = [];
  private isSuper: boolean = false;

  constructor(rules: Array<PermissionRule | string> = [], isSuper: boolean = false) {
    this.setRules(rules, isSuper);
  }

  public setRules(rules: Array<PermissionRule | string>, isSuper: boolean = false): void {
    this.isSuper = Boolean(isSuper);
    this.rules = rules.map((r) => {
      if (typeof r === 'string') {
        const parts = r.split(':');
        if (parts.length > 1) {
          return { resource: parts[0], action: parts.slice(1).join(':'), effect: 'ALLOW' };
        }
        return { action: r, resource: '*', effect: 'ALLOW' };
      }
      return {
        effect: 'ALLOW',
        resource: '*',
        ...r,
      };
    });
  }

  public getRules(): ReadonlyArray<PermissionRule> {
    return this.rules;
  }

  public can(action: string, resource: string = '*', context: EvaluationContext = {}): boolean {
    return this.explain(action, resource, context).allowed;
  }

  public cannot(action: string, resource: string = '*', context: EvaluationContext = {}): boolean {
    return !this.can(action, resource, context);
  }

  /**
   * Helper to check tenant alignment strictly.
   * If rule is bound to a tenant, the evaluation context MUST provide the identical tenantId.
   */
  /**
   * Whether a rule is in scope for the given context tenant.
   * ALLOW rules fail closed (no tenant in context => tenant-bound ALLOW is ignored).
   * DENY rules also fail closed: a tenant-bound DENY still applies when the context
   * carries no tenant, and is skipped only when the context names a different tenant.
   */
  private ruleInScope(rule: PermissionRule, contextTenantId?: string | number): boolean {
    if (rule.effect === 'DENY') {
      if (rule.tenantId == null || contextTenantId == null) return true;
      return rule.tenantId === contextTenantId;
    }
    return this.matchTenant(rule.tenantId, contextTenantId);
  }

  private matchTenant(ruleTenantId?: string | number, contextTenantId?: string | number): boolean {
    // If rule is not tenant-specific, it applies globally
    if (ruleTenantId == null) return true;
    // If rule has a tenantId, the context must supply the exact same tenantId
    if (contextTenantId == null) return false;
    return ruleTenantId === contextTenantId;
  }

  /**
   * Explains the exact reason why an action was permitted or denied.
   * Enforces strict multi-tenancy and dynamic condition functions.
   */
  public explain(action: string, resource: string = '*', context: EvaluationContext = {}): ExplainResult {
    // 1. Superadmin Root Bypass
    if (this.isSuper) {
      return {
        allowed: true,
        reason: 'Action permitted via Superadmin Root Bypass.',
        decision: 'SUPERADMIN_BYPASS',
      };
    }

    // 2. Strict DENY First (Security Priority)
    for (const rule of this.rules) {
      if (rule.effect !== 'DENY') continue;

      const actionMatches = matchSlug(rule.action, action) || rule.action === '*';
      const resourceMatches = !rule.resource || matchSlug(rule.resource, resource) || rule.resource === '*';
      if (!actionMatches || !resourceMatches) continue;

      // Fail-closed tenant guard on DENY (applies when context tenant is missing)
      if (!this.ruleInScope(rule, context.tenantId)) {
        continue;
      }

      if (rule.condition) {
        if (evaluateCondition(rule.condition, context)) {
          return {
            allowed: false,
            reason: `Action blocked by explicit DENY rule condition on [${rule.resource}:${rule.action}].`,
            matchedRule: rule,
            decision: 'EXPLICIT_DENY',
          };
        }
        continue;
      }

      return {
        allowed: false,
        reason: `Action blocked by explicit DENY rule on [${rule.resource}:${rule.action}].`,
        matchedRule: rule,
        decision: 'EXPLICIT_DENY',
      };
    }

    // 3. Evaluate ALLOW Rules
    for (const rule of this.rules) {
      if (rule.effect === 'DENY') continue;

      const actionMatches = matchSlug(rule.action, action) || rule.action === '*';
      const resourceMatches = !rule.resource || matchSlug(rule.resource, resource) || rule.resource === '*';

      if (actionMatches && resourceMatches) {
        // Strict Tenant Guard on ALLOW: Rule tenant must match context tenant
        if (!this.matchTenant(rule.tenantId, context.tenantId)) {
          continue;
        }

        if (rule.condition) {
          if (evaluateCondition(rule.condition, context)) {
            return {
              allowed: true,
              reason: `Action permitted by ALLOW rule with matching condition on [${rule.resource}:${rule.action}].`,
              matchedRule: rule,
              decision: 'EXPLICIT_ALLOW',
            };
          }
          continue;
        }

        return {
          allowed: true,
          reason: `Action permitted by ALLOW rule on [${rule.resource}:${rule.action}].`,
          matchedRule: rule,
          decision: 'EXPLICIT_ALLOW',
        };
      }
    }

    return {
      allowed: false,
      reason: `No matching ALLOW rule found for action [${action}] on resource [${resource}].`,
      decision: 'DEFAULT_DENY',
    };
  }

  private getMatchingAllowConditions(
    action: string,
    resource: string,
    context: EvaluationContext = {}
  ): { blocked: boolean; conditions: RuleCondition[] } {
    if (this.isSuper) return { blocked: false, conditions: [] };

    const applicableRules = this.rules.filter((rule) => {
      const actionMatches = matchSlug(rule.action, action) || rule.action === '*';
      const resourceMatches = !rule.resource || matchSlug(rule.resource, resource) || rule.resource === '*';
      return actionMatches && resourceMatches && this.ruleInScope(rule, context.tenantId);
    });

    // DENY always has priority, including when an unconditional ALLOW appears first.
    // Static ORM filters cannot safely encode arbitrary conditional DENY rules
    // across every supported database, so fail closed.
    if (applicableRules.some((rule) => rule.effect === 'DENY')) {
      return { blocked: true, conditions: [] };
    }

    const allowRules = applicableRules.filter((rule) => rule.effect !== 'DENY');
    if (allowRules.length === 0) return { blocked: true, conditions: [] };

    // Any unconditional ALLOW makes the union of ALLOW rules unrestricted.
    if (allowRules.some((rule) => !rule.condition || (typeof rule.condition === 'object' && Object.keys(rule.condition).length === 0))) {
      return { blocked: false, conditions: [] };
    }

    const conditions = allowRules.map((rule) => rule.condition as RuleCondition);
    if (conditions.some((condition) => hasUnsafeOrmCondition(condition, context))) {
      return { blocked: true, conditions: [] };
    }
    return { blocked: false, conditions };
  }

  public toMongoFilter(action: string, resource: string = '*', context: EvaluationContext = {}): Record<string, any> {
    if (this.isSuper) return {};

    const { blocked, conditions } = this.getMatchingAllowConditions(action, resource, context);
    if (blocked) return { $expr: false };
    if (conditions.length === 0) return {};

    const filters = conditions
      .filter((c): c is Record<string, any> => typeof c === 'object')
      .map((c) => this.conditionToMongo(c, context))
      .filter(Boolean) as Record<string, any>[];

    if (filters.length === 0) return { $expr: false };
    return filters.length === 1 ? filters[0] : { $or: filters };
  }

  public toPrismaWhere(action: string, resource: string = '*', context: EvaluationContext = {}): Record<string, any> {
    if (this.isSuper) return {};

    const { blocked, conditions } = this.getMatchingAllowConditions(action, resource, context);
    if (blocked) return { id: { in: [] } };
    if (conditions.length === 0) return {};

    const wheres = conditions
      .filter((c): c is Record<string, any> => typeof c === 'object')
      .map((c) => this.conditionToPrisma(c, context))
      .filter(Boolean) as Record<string, any>[];

    if (wheres.length === 0) return { id: { in: [] } };
    return wheres.length === 1 ? wheres[0] : { OR: wheres };
  }

  public toTypeORMWhere(
    action: string,
    resource: string = '*',
    context: EvaluationContext = {},
    operators: Record<string, (...args: any[]) => any> = {}
  ): Record<string, any> | Array<Record<string, any>> {
    if (this.isSuper) return {};

    const { blocked, conditions } = this.getMatchingAllowConditions(action, resource, context);
    if (blocked) throw new Error('ZenRBAC: TypeORM query blocked. Do not execute the query; return an empty result set.');
    if (conditions.length === 0) return {};

    const clauses = conditions
      .filter((c): c is Record<string, any> => typeof c === 'object')
      .map((c) => this.conditionToTypeORM(c, context, operators))
      .filter(Boolean) as Record<string, any>[];

    if (clauses.length === 0) throw new Error('ZenRBAC: TypeORM condition could not be translated safely. Do not execute the query.');
    return clauses.length === 1 ? clauses[0] : clauses;
  }

  public toSequelizeWhere(action: string, resource: string = '*', context: EvaluationContext = {}): Record<string | symbol, any> {
    if (this.isSuper) return {};

    const { blocked, conditions } = this.getMatchingAllowConditions(action, resource, context);
    if (blocked) return { id: { [Symbol.for('in')]: [] } };
    if (conditions.length === 0) return {};

    const clauses = conditions
      .filter((c): c is Record<string, any> => typeof c === 'object')
      .map((c) => this.conditionToSequelize(c, context))
      .filter(Boolean) as Record<string, any>[];

    if (clauses.length === 0) return { id: { [Symbol.for('in')]: [] } };
    return clauses.length === 1 ? clauses[0] : { [Symbol.for('or')]: clauses };
  }

  public toDrizzleFilter(
    action: string,
    resource: string = '*',
    table: Record<string, any>,
    operators: Record<string, any>,
    context: EvaluationContext = {}
  ): any {
    if (this.isSuper) return undefined;

    const { blocked, conditions } = this.getMatchingAllowConditions(action, resource, context);
    if (blocked) {
      return operators.sql ? operators.sql`1 = 0` : { blocked: true };
    }
    if (conditions.length === 0) return undefined;

    const clauses = conditions
      .filter((c): c is Record<string, any> => typeof c === 'object')
      .map((c) => this.conditionToDrizzle(c, table, operators, context))
      .filter(Boolean);

    if (clauses.length === 0) {
      return operators.sql ? operators.sql`1 = 0` : { blocked: true };
    }

    if (clauses.length === 1) return clauses[0];
    if (operators.or) return operators.or(...clauses);
    return operators.sql ? operators.sql`1 = 0` : { blocked: true };
  }

  public toSupabaseFilter(action: string, resource: string = '*', context: EvaluationContext = {}): {
    blocked: boolean;
    instructions: PostgrestFilterInstruction[];
    applyToQuery: (query: any) => any;
  } {
    if (this.isSuper) {
      return {
        blocked: false,
        instructions: [],
        applyToQuery: (q: any) => q,
      };
    }

    const { blocked, conditions } = this.getMatchingAllowConditions(action, resource, context);
    if (blocked || conditions.length === 0) {
      return {
        blocked,
        instructions: [],
        applyToQuery: (query: any) => {
          if (!blocked) return query;
          if (typeof query?.limit !== 'function') throw new Error('ZenRBAC: blocked Supabase query requires .limit(0) support');
          return query.limit(0);
        },
      };
    }

    // PostgREST's chained filters are ANDed. Multiple ALLOW rules require OR;
    // without a safely escaped expression builder, refuse to produce a misleading filter.
    if (conditions.length > 1 || conditions.some((condition) => Object.keys(condition as Record<string, any>).some((key) => key.startsWith('$') || key.endsWith('_nin')))) {
      return { blocked: true, instructions: [], applyToQuery: (query: any) => {
        if (typeof query?.limit !== 'function') throw new Error('ZenRBAC: blocked Supabase query requires .limit(0) support');
        return query.limit(0);
      } };
    }

    const instructions: PostgrestFilterInstruction[] = [];

    for (const condition of conditions) {
      if (typeof condition !== 'object') continue;

      for (const [key, rawExpected] of Object.entries(condition)) {
        let expected = rawExpected;
        if (typeof rawExpected === 'string' && rawExpected.startsWith('$') && !rawExpected.startsWith('$$')) {
          expected = getByPath(context, rawExpected.slice(1));
        }

        let field = key;
        let op = 'eq';
        const suffixes = ['_gte', '_lte', '_ne', '_gt', '_lt', '_in', '_contains', '_startsWith', '_endsWith', '_eq'];
        for (const s of suffixes) {
          if (key.endsWith(s)) {
            field = key.slice(0, -s.length);
            op = s.slice(1);
            break;
          }
        }

        const column = field.startsWith('resource.') ? field.replace('resource.', '') : field;

        switch (op) {
          case 'eq': instructions.push({ method: 'eq', column, value: expected }); break;
          case 'ne': instructions.push({ method: 'neq', column, value: expected }); break;
          case 'gt': instructions.push({ method: 'gt', column, value: expected }); break;
          case 'gte': instructions.push({ method: 'gte', column, value: expected }); break;
          case 'lt': instructions.push({ method: 'lt', column, value: expected }); break;
          case 'lte': instructions.push({ method: 'lte', column, value: expected }); break;
          case 'in': instructions.push({ method: 'in', column, value: expected }); break;
          case 'contains': instructions.push({ method: 'ilike', column, value: `%${expected}%` }); break;
          case 'startsWith': instructions.push({ method: 'like', column, value: `${expected}%` }); break;
          case 'endsWith': instructions.push({ method: 'like', column, value: `%${expected}` }); break;
        }
      }
    }

    if (instructions.length === 0) {
      return { blocked: true, instructions: [], applyToQuery: (query: any) => {
        if (typeof query?.limit !== 'function') throw new Error('ZenRBAC: blocked Supabase query requires .limit(0) support');
        return query.limit(0);
      } };
    }

    return {
      blocked: false,
      instructions,
      applyToQuery: (query: any) => {
        let current = query;
        for (const inst of instructions) {
          if (typeof current?.[inst.method] !== 'function') {
            throw new Error(`ZenRBAC: Supabase query is missing required method .${inst.method}()`);
          }
          current = current[inst.method](inst.column, inst.value);
        }
        return current;
      },
    };
  }

  private conditionToMongo(condition: Record<string, any>, context: EvaluationContext): Record<string, any> | null {
    const mongoCond: Record<string, any> = {};

    for (const [key, rawExpected] of Object.entries(condition)) {
      if (key === '$or' && Array.isArray(rawExpected)) {
        const sub = rawExpected.map((c) => this.conditionToMongo(c, context)).filter(Boolean);
        if (sub.length > 0) mongoCond.$or = sub;
        continue;
      }
      if (key === '$and' && Array.isArray(rawExpected)) {
        const sub = rawExpected.map((c) => this.conditionToMongo(c, context)).filter(Boolean);
        if (sub.length > 0) mongoCond.$and = sub;
        continue;
      }
      if (key === '$nor' && Array.isArray(rawExpected)) {
        const sub = rawExpected.map((c) => this.conditionToMongo(c, context)).filter(Boolean);
        if (sub.length > 0) mongoCond.$nor = sub;
        continue;
      }

      let expected = rawExpected;
      if (typeof rawExpected === 'string' && rawExpected.startsWith('$') && !rawExpected.startsWith('$$')) {
        expected = getByPath(context, rawExpected.slice(1));
      }

      let field = key;
      let op = 'eq';
      const suffixes = ['_gte', '_lte', '_ne', '_gt', '_lt', '_nin', '_in', '_contains', '_startsWith', '_endsWith', '_eq'];
      for (const s of suffixes) {
        if (key.endsWith(s)) {
          field = key.slice(0, -s.length);
          op = s.slice(1);
          break;
        }
      }

      const cleanField = field.startsWith('resource.') ? field.replace('resource.', '') : field;

      switch (op) {
        case 'eq': mongoCond[cleanField] = expected; break;
        case 'ne': mongoCond[cleanField] = { $ne: expected }; break;
        case 'gt': mongoCond[cleanField] = { $gt: expected }; break;
        case 'gte': mongoCond[cleanField] = { $gte: expected }; break;
        case 'lt': mongoCond[cleanField] = { $lt: expected }; break;
        case 'lte': mongoCond[cleanField] = { $lte: expected }; break;
        case 'in': mongoCond[cleanField] = { $in: expected }; break;
        case 'nin': mongoCond[cleanField] = { $nin: expected }; break;
        case 'contains': mongoCond[cleanField] = { $regex: escapeRegExp(String(expected)) }; break;
        case 'startsWith': mongoCond[cleanField] = { $regex: `^${escapeRegExp(String(expected))}` }; break;
        case 'endsWith': mongoCond[cleanField] = { $regex: `${escapeRegExp(String(expected))}$` }; break;
        default: mongoCond[cleanField] = expected;
      }
    }

    return Object.keys(mongoCond).length > 0 ? mongoCond : null;
  }

  private conditionToPrisma(condition: Record<string, any>, context: EvaluationContext): Record<string, any> | null {
    const prismaWhere: Record<string, any> = {};

    for (const [key, rawExpected] of Object.entries(condition)) {
      if (key === '$or' && Array.isArray(rawExpected)) {
        const sub = rawExpected.map((c) => this.conditionToPrisma(c, context)).filter(Boolean);
        if (sub.length > 0) prismaWhere.OR = sub;
        continue;
      }
      if (key === '$and' && Array.isArray(rawExpected)) {
        const sub = rawExpected.map((c) => this.conditionToPrisma(c, context)).filter(Boolean);
        if (sub.length > 0) prismaWhere.AND = sub;
        continue;
      }
      if (key === '$nor' && Array.isArray(rawExpected)) {
        const sub = rawExpected.map((c) => this.conditionToPrisma(c, context)).filter(Boolean);
        if (sub.length > 0) prismaWhere.NOT = sub;
        continue;
      }

      let expected = rawExpected;
      if (typeof rawExpected === 'string' && rawExpected.startsWith('$') && !rawExpected.startsWith('$$')) {
        expected = getByPath(context, rawExpected.slice(1));
      }

      let field = key;
      let op = 'equals';
      const suffixes = [
        ['_gte', 'gte'], ['_lte', 'lte'], ['_ne', 'not'],
        ['_gt', 'gt'], ['_lt', 'lt'], ['_in', 'in'],
        ['_nin', 'notIn'], ['_contains', 'contains'], ['_startsWith', 'startsWith'], ['_endsWith', 'endsWith'], ['_eq', 'equals']
      ] as const;

      for (const [suffix, prismaOp] of suffixes) {
        if (key.endsWith(suffix)) {
          field = key.slice(0, -suffix.length);
          op = prismaOp;
          break;
        }
      }

      const cleanField = field.startsWith('resource.') ? field.replace('resource.', '') : field;

      if (op === 'equals') {
        prismaWhere[cleanField] = expected;
      } else {
        prismaWhere[cleanField] = { [op]: expected };
      }
    }

    return Object.keys(prismaWhere).length > 0 ? prismaWhere : null;
  }

  private conditionToTypeORM(
    condition: Record<string, any>,
    context: EvaluationContext,
    operators: Record<string, (...args: any[]) => any> = {}
  ): Record<string, any> | null {
    const where: Record<string, any> = {};

    const operatorMap: Record<string, string> = {
      ne: 'Not', gt: 'MoreThan', gte: 'MoreThanOrEqual',
      lt: 'LessThan', lte: 'LessThanOrEqual', in: 'In',
      contains: 'Like', startsWith: 'Like', endsWith: 'Like',
    };

    for (const [key, rawExpected] of Object.entries(condition)) {
      if (key.startsWith('$')) return null; // Logical groups need a query-builder expression.
      let expected = rawExpected;
      if (typeof rawExpected === 'string' && rawExpected.startsWith('$') && !rawExpected.startsWith('$$')) {
        expected = getByPath(context, rawExpected.slice(1));
        if (expected === undefined) return null;
      }

      let field = key;
      let op = 'eq';
      const suffixes = ['_gte', '_lte', '_ne', '_gt', '_lt', '_nin', '_in', '_contains', '_startsWith', '_endsWith', '_eq'];
      for (const suffix of suffixes) {
        if (key.endsWith(suffix)) { field = key.slice(0, -suffix.length); op = suffix.slice(1); break; }
      }
      const cleanField = field.startsWith('resource.') ? field.slice('resource.'.length) : field;
      if (op === 'eq') {
        where[cleanField] = expected;
        continue;
      }
      if (op === 'nin') {
        if (typeof operators.Not !== 'function' || typeof operators.In !== 'function') return null;
        where[cleanField] = operators.Not(operators.In(expected));
        continue;
      }
      const operatorName = operatorMap[op];
      const operatorFactory = operatorName ? operators[operatorName] : undefined;
      if (typeof operatorFactory !== 'function') return null;
      const operand = op === 'contains' ? `%${String(expected)}%` : op === 'startsWith' ? `${String(expected)}%` : op === 'endsWith' ? `%${String(expected)}` : expected;
      where[cleanField] = operatorFactory(operand);
    }

    return Object.keys(where).length > 0 ? where : null;
  }

  private conditionToSequelize(condition: Record<string, any>, context: EvaluationContext): Record<string, any> | null {
    const where: Record<string, any> = {};

    for (const [key, rawExpected] of Object.entries(condition)) {
      if (key.startsWith('$')) return null;
      let expected = rawExpected;
      if (typeof rawExpected === 'string' && rawExpected.startsWith('$') && !rawExpected.startsWith('$$')) {
        expected = getByPath(context, rawExpected.slice(1));
        if (expected === undefined) return null;
      }

      let field = key;
      let op = 'eq';
      const suffixes = ['_gte', '_lte', '_ne', '_gt', '_lt', '_nin', '_in', '_contains', '_startsWith', '_endsWith', '_eq'];
      for (const s of suffixes) {
        if (key.endsWith(s)) {
          field = key.slice(0, -s.length);
          op = s.slice(1);
          break;
        }
      }

      const cleanField = field.startsWith('resource.') ? field.replace('resource.', '') : field;

      const OpGte = Symbol.for('gte');
      const OpLte = Symbol.for('lte');
      const OpNe = Symbol.for('ne');
      const OpGt = Symbol.for('gt');
      const OpLt = Symbol.for('lt');
      const OpIn = Symbol.for('in');
      const OpLike = Symbol.for('like');
      const OpNotIn = Symbol.for('notIn');

      switch (op) {
        case 'eq': where[cleanField] = expected; break;
        case 'ne': where[cleanField] = { [OpNe]: expected }; break;
        case 'gt': where[cleanField] = { [OpGt]: expected }; break;
        case 'gte': where[cleanField] = { [OpGte]: expected }; break;
        case 'lt': where[cleanField] = { [OpLt]: expected }; break;
        case 'lte': where[cleanField] = { [OpLte]: expected }; break;
        case 'in': where[cleanField] = { [OpIn]: expected }; break;
        case 'nin': where[cleanField] = { [OpNotIn]: expected }; break;
        case 'contains': where[cleanField] = { [OpLike]: `%${expected}%` }; break;
        case 'startsWith': where[cleanField] = { [OpLike]: `${expected}%` }; break;
        case 'endsWith': where[cleanField] = { [OpLike]: `%${expected}` }; break;
        default: where[cleanField] = expected;
      }
    }

    return Object.keys(where).length > 0 ? where : null;
  }

  private conditionToDrizzle(
    condition: Record<string, any>,
    table: Record<string, any>,
    operators: Record<string, any>,
    context: EvaluationContext
  ): any {
    const expressions: any[] = [];

    for (const [key, rawExpected] of Object.entries(condition)) {
      if (key.startsWith('$')) return operators.sql ? operators.sql`1 = 0` : { blocked: true };
      let expected = rawExpected;
      if (typeof rawExpected === 'string' && rawExpected.startsWith('$') && !rawExpected.startsWith('$$')) {
        expected = getByPath(context, rawExpected.slice(1));
        if (expected === undefined) return operators.sql ? operators.sql`1 = 0` : { blocked: true };
      }

      let field = key;
      let op = 'eq';
      const suffixes = ['_gte', '_lte', '_ne', '_gt', '_lt', '_nin', '_in', '_contains', '_startsWith', '_endsWith', '_eq'];
      for (const s of suffixes) {
        if (key.endsWith(s)) {
          field = key.slice(0, -s.length);
          op = s.slice(1);
          break;
        }
      }

      const cleanField = field.startsWith('resource.') ? field.replace('resource.', '') : field;
      const column = table[cleanField];
      if (!column) return operators.sql ? operators.sql`1 = 0` : { blocked: true };

      switch (op) {
        case 'eq':
          if (operators.eq) expressions.push(operators.eq(column, expected));
          else return operators.sql ? operators.sql`1 = 0` : { blocked: true };
          break;
        case 'ne':
          if (operators.ne) expressions.push(operators.ne(column, expected));
          else return operators.sql ? operators.sql`1 = 0` : { blocked: true };
          break;
        case 'gt':
          if (operators.gt) expressions.push(operators.gt(column, expected));
          else return operators.sql ? operators.sql`1 = 0` : { blocked: true };
          break;
        case 'gte':
          if (operators.gte) expressions.push(operators.gte(column, expected));
          else return operators.sql ? operators.sql`1 = 0` : { blocked: true };
          break;
        case 'lt':
          if (operators.lt) expressions.push(operators.lt(column, expected));
          else return operators.sql ? operators.sql`1 = 0` : { blocked: true };
          break;
        case 'lte':
          if (operators.lte) expressions.push(operators.lte(column, expected));
          else return operators.sql ? operators.sql`1 = 0` : { blocked: true };
          break;
        case 'in':
          if (operators.inArray) expressions.push(operators.inArray(column, expected));
          else return operators.sql ? operators.sql`1 = 0` : { blocked: true };
          break;
        case 'nin':
          if (operators.notInArray) expressions.push(operators.notInArray(column, expected));
          else return operators.sql ? operators.sql`1 = 0` : { blocked: true };
          break;
        case 'startsWith':
          if (operators.like) expressions.push(operators.like(column, `${expected}%`));
          else return operators.sql ? operators.sql`1 = 0` : { blocked: true };
          break;
        case 'endsWith':
          if (operators.like) expressions.push(operators.like(column, `%${expected}`));
          else return operators.sql ? operators.sql`1 = 0` : { blocked: true };
          break;
        case 'contains':
          if (operators.like) expressions.push(operators.like(column, `%${expected}%`));
          else return operators.sql ? operators.sql`1 = 0` : { blocked: true };
          break;
        default:
          return operators.sql ? operators.sql`1 = 0` : { blocked: true };
      }
    }

    if (expressions.length === 0) return undefined;
    if (expressions.length === 1) return expressions[0];
    return operators.and ? operators.and(...expressions) : expressions;
  }
}
