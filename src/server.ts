import { ZenEngine } from './engine';
import { EvaluationContext, PermissionRule } from './types';

export interface GuardOptions {
  action: string;
  resource?: string;
  extractContext?: (req: any) => Record<string, any>;
  onDenied?: (req: any, replyOrRes: any) => void;
  resolveUser?: (req: any) => any;
  /** Return a tenant ID only after validating it against authenticated server-side state. */
  resolveTenantId?: (req: any, user: any) => string | number | undefined;
  isSuperAdmin?: (user: any, req: any) => boolean;
}

export interface ZenGuardConfig {
  getEngine?: (req: any) => ZenEngine | Promise<ZenEngine>;
  resolveUser?: (req: any) => any;
  resolveTenantId?: (req: any, user: any) => string | number | undefined;
  isSuperAdmin?: (user: any, req: any) => boolean;
  defaultOnDenied?: (req: any, replyOrRes: any, info: { action: string; resource: string }) => void;
}

/**
 * Universal Express / Connect middleware for route guarding
 */
export function createZenGuard(config: ZenGuardConfig | ((req: any) => ZenEngine | Promise<ZenEngine>) = {}) {
  const optionsConfig: ZenGuardConfig = typeof config === 'function' ? { getEngine: config } : config;

  return function guard(actionOrOptions: string | GuardOptions, resource: string = '*') {
    const options: GuardOptions =
      typeof actionOrOptions === 'string'
        ? { action: actionOrOptions, resource }
        : { resource: '*', ...actionOrOptions };

    return async function (req: any, res: any, next: any) {
      try {
        let engine: ZenEngine;

        if (req.zenEngine instanceof ZenEngine) {
          engine = req.zenEngine;
        } else if (optionsConfig.getEngine) {
          engine = await optionsConfig.getEngine(req);
        } else {
          const user = options.resolveUser ? options.resolveUser(req) : optionsConfig.resolveUser ? optionsConfig.resolveUser(req) : req.user;
          const rules: Array<PermissionRule | string> = user?.permissions || user?.rules || [];

          // Never trust user.isSuperAdmin from the request object — only an explicit
          // isSuperAdmin callback (server-side verified) may elevate privileges.
          let isSuper = false;
          if (options.isSuperAdmin) {
            isSuper = Boolean(options.isSuperAdmin(user, req));
          } else if (optionsConfig.isSuperAdmin) {
            isSuper = Boolean(optionsConfig.isSuperAdmin(user, req));
          }

          engine = new ZenEngine(rules, isSuper);
        }

        const user = options.resolveUser ? options.resolveUser(req) : optionsConfig.resolveUser ? optionsConfig.resolveUser(req) : req.user;
        // Prefer explicit resolveTenantId. Fall back only to the authenticated
        // user record — never to raw request fields that may come from headers.
        const tenantId = options.resolveTenantId
          ? options.resolveTenantId(req, user)
          : optionsConfig.resolveTenantId
            ? optionsConfig.resolveTenantId(req, user)
            : user?.tenantId;

        const dynamicContext = options.extractContext ? options.extractContext(req) : {};

        const context: EvaluationContext = {
          ...dynamicContext,
          // Trusted request/authentication values must win over custom context.
          user,
          tenantId,
          params: req.params,
          query: req.query,
          body: req.body,
        };

        const targetResource = options.resource || '*';
        const explainResult = engine.explain(options.action, targetResource, context);

        if (!explainResult.allowed) {
          if (options.onDenied) {
            return options.onDenied(req, res);
          }
          if (optionsConfig.defaultOnDenied) {
            return optionsConfig.defaultOnDenied(req, res, {
              action: options.action,
              resource: targetResource,
            });
          }
          return res.status(403).json({
            success: false,
            error: 'FORBIDDEN',
            reason: explainResult.reason,
            decision: explainResult.decision,
            message: `Access denied. Missing required permission: [${options.action}] on resource [${targetResource}]`,
          });
        }

        return next();
      } catch (err) {
        return next(err);
      }
    };
  };
}

/**
 * Fastify PreHandler Hook for route guarding
 */
export function createFastifyZenGuard(config: ZenGuardConfig | ((req: any) => ZenEngine | Promise<ZenEngine>) = {}) {
  const optionsConfig: ZenGuardConfig = typeof config === 'function' ? { getEngine: config } : config;

  return function fastifyGuard(actionOrOptions: string | GuardOptions, resource: string = '*') {
    const options: GuardOptions =
      typeof actionOrOptions === 'string'
        ? { action: actionOrOptions, resource }
        : { resource: '*', ...actionOrOptions };

    return async function (request: any, reply: any) {
      let engine: ZenEngine;

      if (request.zenEngine instanceof ZenEngine) {
        engine = request.zenEngine;
      } else if (optionsConfig.getEngine) {
        engine = await optionsConfig.getEngine(request);
      } else {
        const user = options.resolveUser ? options.resolveUser(request) : optionsConfig.resolveUser ? optionsConfig.resolveUser(request) : request.user;
        const rules: Array<PermissionRule | string> = user?.permissions || user?.rules || [];

        // Never trust user.isSuperAdmin from the request object — only an explicit
        // isSuperAdmin callback (server-side verified) may elevate privileges.
        let isSuper = false;
        if (options.isSuperAdmin) {
          isSuper = Boolean(options.isSuperAdmin(user, request));
        } else if (optionsConfig.isSuperAdmin) {
          isSuper = Boolean(optionsConfig.isSuperAdmin(user, request));
        }

        engine = new ZenEngine(rules, isSuper);
      }

      const user = options.resolveUser ? options.resolveUser(request) : optionsConfig.resolveUser ? optionsConfig.resolveUser(request) : request.user;
      // Prefer explicit resolveTenantId. Fall back only to the authenticated
      // user record — never to raw request fields that may come from headers.
      const tenantId = options.resolveTenantId
        ? options.resolveTenantId(request, user)
        : optionsConfig.resolveTenantId
          ? optionsConfig.resolveTenantId(request, user)
          : user?.tenantId;

      const dynamicContext = options.extractContext ? options.extractContext(request) : {};

      const context: EvaluationContext = {
        ...dynamicContext,
        // Trusted request/authentication values must win over custom context.
        user,
        tenantId,
        params: request.params,
        query: request.query,
        body: request.body,
      };

      const targetResource = options.resource || '*';
      const explainResult = engine.explain(options.action, targetResource, context);

      if (!explainResult.allowed) {
        if (options.onDenied) {
          return options.onDenied(request, reply);
        }
        if (optionsConfig.defaultOnDenied) {
          return optionsConfig.defaultOnDenied(request, reply, {
            action: options.action,
            resource: targetResource,
          });
        }
        return reply.code(403).send({
          statusCode: 403,
          error: 'Forbidden',
          reason: explainResult.reason,
          decision: explainResult.decision,
          message: `Access denied. Missing required permission: [${options.action}] on resource [${targetResource}]`,
        });
      }
    };
  };
}

/**
 * Universal NestJS Helper (can be used directly without importing full NestJS runtime)
 */
export const ZENRBAC_NEST_METADATA_KEY = 'zenrbac:permission';

export function Authorize(action: string, resource: string = '*', extractContext?: (req: any) => Record<string, any>) {
  return function (target: any, key?: string | symbol, descriptor?: TypedPropertyDescriptor<any>) {
    const meta = { action, resource, extractContext };
    const reflectAny = Reflect as any;
    if (typeof reflectAny?.defineMetadata === 'function') {
      if (descriptor) {
        reflectAny.defineMetadata(ZENRBAC_NEST_METADATA_KEY, meta, descriptor.value);
      } else {
        reflectAny.defineMetadata(ZENRBAC_NEST_METADATA_KEY, meta, target);
      }
    }
  };
}
