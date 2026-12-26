import React, { createContext, useContext, useMemo } from 'react';
import { ZenEngine } from './engine';
import { PermissionRule, EvaluationContext } from './types';

interface ZenRBACContextValue {
  engine: ZenEngine;
  can: (action: string, resource?: string, context?: EvaluationContext) => boolean;
  cannot: (action: string, resource?: string, context?: EvaluationContext) => boolean;
}

const ZenRBACContext = createContext<ZenRBACContextValue | null>(null);

export interface ZenRBACProviderProps {
  rules?: Array<PermissionRule | string>;
  isSuperAdmin?: boolean;
  children: React.ReactNode;
}

export const ZenRBACProvider: React.FC<ZenRBACProviderProps> = ({
  rules = [],
  isSuperAdmin = false,
  children,
}) => {
  const engine = useMemo(() => new ZenEngine(rules, isSuperAdmin), [rules, isSuperAdmin]);

  const value = useMemo(
    () => ({
      engine,
      can: (action: string, resource: string = '*', context?: EvaluationContext) =>
        engine.can(action, resource, context),
      cannot: (action: string, resource: string = '*', context?: EvaluationContext) =>
        engine.cannot(action, resource, context),
    }),
    [engine]
  );

  return <ZenRBACContext.Provider value={value}>{children}</ZenRBACContext.Provider>;
};

export function useZenRBAC(): ZenRBACContextValue {
  const context = useContext(ZenRBACContext);
  if (!context) {
    throw new Error('useZenRBAC must be used within a <ZenRBACProvider>');
  }
  return context;
}

export interface CanProps {
  I: string;
  a?: string;
  on?: any;
  context?: EvaluationContext;
  children: React.ReactNode;
  fallback?: React.ReactNode;
}

export const Can: React.FC<CanProps> = ({
  I,
  a = '*',
  on,
  context,
  children,
  fallback = null,
}) => {
  const { can } = useZenRBAC();
  const evalContext = { ...(on ? { resource: on, ...on } : {}), ...context };

  if (can(I, a, evalContext)) {
    return <>{children}</>;
  }

  return <>{fallback}</>;
};
