import {
  Directive,
  Inject,
  Injectable,
  InjectionToken,
  Input,
  Optional,
  TemplateRef,
  ViewContainerRef,
  makeEnvironmentProviders,
  EnvironmentProviders,
  Provider,
  inject,
} from '@angular/core';
import {
  ActivatedRouteSnapshot,
  CanActivateFn,
  Router,
  RouterStateSnapshot,
  UrlTree,
} from '@angular/router';
import { ZenEngine } from './engine';
import { EvaluationContext, ExplainResult, PermissionRule } from './types';

export const ZEN_AUTH_ENGINE = new InjectionToken<ZenEngine>('ZEN_AUTH_ENGINE');
export const ZEN_AUTH_RULES = new InjectionToken<PermissionRule[]>('ZEN_AUTH_RULES');

export interface ZenCanInputObject {
  action: string;
  resource: string;
  context?: EvaluationContext;
}

export type ZenCanInput = string | [string, string] | [string, string, EvaluationContext] | ZenCanInputObject;

@Injectable({
  providedIn: 'root',
})
export class ZenRBACService {
  private engine: ZenEngine | null = null;

  constructor(
    @Optional() @Inject(ZEN_AUTH_ENGINE) initialEngine?: ZenEngine,
    @Optional() @Inject(ZEN_AUTH_RULES) initialRules?: PermissionRule[]
  ) {
    if (initialEngine) {
      this.engine = initialEngine;
    } else if (initialRules) {
      this.engine = new ZenEngine(initialRules);
    }
  }

  setEngine(engine: ZenEngine): void {
    this.engine = engine;
  }

  setRules(rules: PermissionRule[]): void {
    this.engine = new ZenEngine(rules);
  }

  getEngine(): ZenEngine | null {
    return this.engine;
  }

  can(action: string, resource: string, context?: EvaluationContext): boolean {
    if (!this.engine) return false;
    return this.engine.can(action, resource, context);
  }

  cannot(action: string, resource: string, context?: EvaluationContext): boolean {
    if (!this.engine) return true;
    return this.engine.cannot(action, resource, context);
  }

  explain(action: string, resource: string, context?: EvaluationContext): ExplainResult {
    if (!this.engine) {
      return {
        allowed: false,
        decision: 'DEFAULT_DENY',
        reason: 'DEFAULT_DENY',
      };
    }
    return this.engine.explain(action, resource, context);
  }
}

@Directive({
  selector: '[zenCan]',
  standalone: true,
})
export class ZenCanDirective {
  private hasView = false;
  private currentInput: ZenCanInput | null = null;
  private elseTemplateRef: TemplateRef<unknown> | null = null;

  constructor(
    private templateRef: TemplateRef<unknown>,
    private viewContainer: ViewContainerRef,
    private authService: ZenRBACService
  ) {}

  @Input()
  set zenCan(val: ZenCanInput) {
    this.currentInput = val;
    this.updateView();
  }

  @Input()
  set zenCanElse(template: TemplateRef<unknown> | null) {
    this.elseTemplateRef = template;
    this.updateView();
  }

  private updateView(): void {
    if (!this.currentInput) {
      this.viewContainer.clear();
      this.hasView = false;
      return;
    }

    let action = '';
    let resource = '';
    let context: EvaluationContext | undefined;

    if (typeof this.currentInput === 'string') {
      const parts = this.currentInput.split(':');
      if (parts.length === 2) {
        resource = parts[0];
        action = parts[1];
      } else {
        action = this.currentInput;
        resource = '*';
      }
    } else if (Array.isArray(this.currentInput)) {
      action = this.currentInput[0] || '';
      resource = this.currentInput[1] || '*';
      context = this.currentInput[2];
    } else if (typeof this.currentInput === 'object') {
      action = this.currentInput.action;
      resource = this.currentInput.resource;
      context = this.currentInput.context;
    }

    const isAllowed = this.authService.can(action, resource, context);

    if (isAllowed) {
      if (!this.hasView) {
        this.viewContainer.clear();
        this.viewContainer.createEmbeddedView(this.templateRef);
        this.hasView = true;
      }
    } else {
      this.viewContainer.clear();
      this.hasView = false;
      if (this.elseTemplateRef) {
        this.viewContainer.createEmbeddedView(this.elseTemplateRef);
      }
    }
  }
}

export interface ProvideZenRBACOptions {
  rules?: PermissionRule[];
  engine?: ZenEngine;
}

export function provideZenRBAC(
  config?: ProvideZenRBACOptions | PermissionRule[] | ZenEngine
): EnvironmentProviders {
  const providers: Provider[] = [ZenRBACService];

  if (config) {
    if (config instanceof ZenEngine) {
      providers.push({ provide: ZEN_AUTH_ENGINE, useValue: config });
    } else if (Array.isArray(config)) {
      providers.push({ provide: ZEN_AUTH_RULES, useValue: config });
    } else if (typeof config === 'object') {
      if (config.engine) {
        providers.push({ provide: ZEN_AUTH_ENGINE, useValue: config.engine });
      }
      if (config.rules) {
        providers.push({ provide: ZEN_AUTH_RULES, useValue: config.rules });
      }
    }
  }

  return makeEnvironmentProviders(providers);
}

export interface ZenRouteGuardOptions {
  action: string;
  resource: string;
  redirectTo?: string | UrlTree;
  getContext?: (route: ActivatedRouteSnapshot, state: RouterStateSnapshot) => EvaluationContext;
}

export function createZenRouteGuard(
  options: ZenRouteGuardOptions | [string, string]
): CanActivateFn {
  return (route: ActivatedRouteSnapshot, state: RouterStateSnapshot) => {
    const authService = inject(ZenRBACService);
    const router = inject(Router);

    let action = '';
    let resource = '';
    let redirectTo: string | UrlTree | undefined;
    let getContext: ((route: ActivatedRouteSnapshot, state: RouterStateSnapshot) => EvaluationContext) | undefined;

    if (Array.isArray(options)) {
      action = options[0];
      resource = options[1];
    } else {
      action = options.action;
      resource = options.resource;
      redirectTo = options.redirectTo;
      getContext = options.getContext;
    }

    const context = getContext ? getContext(route, state) : undefined;
    const isAllowed = authService.can(action, resource, context);

    if (isAllowed) {
      return true;
    }

    if (redirectTo) {
      if (typeof redirectTo === 'string') {
        return router.parseUrl(redirectTo);
      }
      return redirectTo;
    }

    return false;
  };
}
