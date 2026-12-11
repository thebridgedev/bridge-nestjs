import { CanActivate, ExecutionContext, Inject, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { BridgeServer } from '@nebulr-group/bridge-auth-core/server';
import { ACCEPT_AUTH_KEY, type AuthType } from '../decorators/accept-auth.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { REQUIRED_FEATURE_FLAG_KEY } from '../decorators/require-flag.decorator';
import { STRICT_KEY } from '../decorators/strict.decorator';
import { deprecated } from '../deprecated';
import { BRIDGE_DEFAULTS, BRIDGE_OPTIONS, BRIDGE_SERVER, type BridgeModuleOptions, type FeatureFlagRequirement, type RouteRule } from '../options';
import { graphqlFieldOf, graphqlIsMutation, pathOf, requestOf, routePathOf, setBridgeState, setHeader, type HttpRequestLike } from '../request-context';
import { requireCaller } from './require-caller';

const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** A path as the router compares it: no repeated or trailing slash. */
function tidy(path: string): string {
  const collapsed = path.replace(/\/{2,}/g, '/');
  return collapsed.length > 1 ? collapsed.replace(/\/+$/, '') : collapsed;
}

/**
 * A rule's path as a pattern: `*` is one segment, `**` any number. Case is
 * ignored and a trailing slash is optional, as in Express's default router.
 */
function pathPattern(path: string): RegExp {
  const escaped = tidy(path)
    .split('/')
    .map((segment) => (segment === '**' ? '.*' : segment === '*' ? '[^/]+' : segment.replace(/[.+?^${}()|[\]\\*]/g, '\\$&')))
    .join('/');
  return new RegExp(`^${escaped}/?$`, 'i');
}

/**
 * The path a rule is matched against: the route the router resolved, so the
 * case, slashes or escapes the client sent cannot steer a request past its
 * rule. Only when the adapter names no route, the URL as a router would read
 * it: repeated slashes collapsed and each segment decoded.
 */
function rulePathOf(request: HttpRequestLike): string {
  const route = routePathOf(request);
  if (route !== null) return tidy(route);
  return tidy(
    pathOf(request)
      .split('/')
      .map((segment) => {
        try {
          return decodeURIComponent(segment);
        } catch {
          return segment;
        }
      })
      .join('/'),
  );
}

/**
 * Whether a rule's `method` covers the request's method, ignoring case. The router runs a GET handler for HEAD too
 * (Express and Fastify both do), so a GET rule covers HEAD: otherwise a HEAD request would run the handler without
 * the rule's gate (TBP-1288). A HEAD rule covers only HEAD.
 */
function ruleCoversMethod(ruleMethod: string, method: string): boolean {
  const named = ruleMethod.trim().toUpperCase();
  return named === method || (named === 'GET' && method === 'HEAD');
}

const GRAPHQL_FIELD = /^[_A-Za-z][_0-9A-Za-z]*\.[_A-Za-z][_0-9A-Za-z]*$/;

function checkRule(rule: RouteRule): void {
  if ('graphqlOperation' in rule) {
    throw new Error('A route rule names `graphqlOperation`: the client chooses an operation\'s name, so it cannot gate. Use `graphqlField: \'Query.field\'`, or a decorator on the resolver.');
  }
  if (rule.graphqlField !== undefined && !GRAPHQL_FIELD.test(rule.graphqlField)) {
    throw new Error(`A route rule's graphqlField "${rule.graphqlField}" is not \`Type.field\`, such as \`Query.catalog\`.`);
  }
  // `path` and `privilege` are the old names of `match` and `public` (naming table D1). Both may come only when they agree.
  if (rule.match !== undefined && rule.path !== undefined && rule.match !== rule.path) {
    throw new Error(`A route rule names \`match\` "${rule.match}" and \`path\` "${rule.path}": \`path\` is the old name of \`match\`; give only \`match\`.`);
  }
  if (rule.public !== undefined && rule.privilege !== undefined && rule.public !== (rule.privilege === 'ANONYMOUS')) {
    throw new Error(`A route rule says \`public: ${String(rule.public)}\` and \`privilege: '${rule.privilege}'\`, which disagree: \`privilege\` is going; give only \`public\`.`);
  }
  if (rule.path !== undefined) deprecated("A route rule's `path`", '`match` (the same route)');
  if (rule.privilege !== undefined) deprecated("A route rule's `privilege`", "`public: true` for 'ANONYMOUS', or no `public` for 'AUTHENTICATED'");
}

/** The route a rule names, by its name or its old name. */
function routeOf(rule: RouteRule): string | undefined {
  return rule.match ?? rule.path;
}

/** Whether a rule opens its route to everyone. */
function isPublicRule(rule: RouteRule): boolean {
  return rule.public === true || rule.privilege === 'ANONYMOUS';
}

/**
 * Checks every request's credential through auth-core's verifier: the
 * signature against the app's key set, the issuer, the audience and the
 * expiry, and the app's revocation list, so a session that ended, a member who
 * was removed or a key that was revoked is refused within seconds. While Bridge
 * cannot be checked it answers 503, never yes.
 *
 * Then the route's flag requirement (`@RequireFlag`, or a rule's
 * `featureFlag`), evaluated by Bridge for the caller. A key is evaluated like
 * a person: it passes a gate when the flag's rule matches the key's
 * privileges. A key is refused on a route with no flag gate unless the route
 * is open (`@Public()`, a `public: true` rule or `defaultAccess: 'public'`).
 */
@Injectable()
export class BridgeAuthGuard implements CanActivate {
  private readonly logger = new Logger('Bridge');
  private readonly rules: { rule: RouteRule; pattern: RegExp | null }[];

  constructor(
    private readonly reflector: Reflector,
    @Inject(BRIDGE_SERVER) private readonly server: BridgeServer,
    @Inject(BRIDGE_OPTIONS) private readonly options: BridgeModuleOptions,
  ) {
    const rules = options.guard?.rules ?? [];
    rules.forEach(checkRule);
    this.rules = rules.map((rule) => {
      const route = routeOf(rule);
      return { rule, pattern: route === undefined ? null : pathPattern(route) };
    });
  }

  private log(message: string, details?: Record<string, unknown>): void {
    if (this.options.debug) this.logger.debug(details === undefined ? message : `${message} ${JSON.stringify(details)}`);
  }

  /**
   * The first rule for this call. A GraphQL call is matched on the resolver
   * it runs (`Type.field`) and only by `graphqlField` rules; an HTTP call on
   * its resolved route and only by `match` rules.
   */
  private findRule(context: ExecutionContext, request: HttpRequestLike): RouteRule | undefined {
    if (context.getType<string>() === 'graphql') {
      // A resolver that cannot be named matches no rule: its decorators and `defaultAccess` decide.
      const field = graphqlFieldOf(context);
      return field === null ? undefined : this.rules.find(({ rule }) => rule.graphqlField === field)?.rule;
    }
    const path = rulePathOf(request);
    const method = (request.method ?? '').trim().toUpperCase();
    return this.rules.find(({ rule, pattern }) => {
      if (pattern === null) return false;
      if (rule.method !== undefined && !ruleCoversMethod(rule.method, method)) return false;
      return pattern.test(path);
    })?.rule;
  }

  private metadata<T>(key: string, context: ExecutionContext): T | undefined {
    return this.reflector.getAllAndOverride<T>(key, [context.getHandler(), context.getClass()]);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = requestOf(context);
    if (request === null) {
      // Another transport carries no credential this guard can check: only a public handler passes.
      if (this.metadata<boolean>(IS_PUBLIC_KEY, context)) return true;
      throw new UnauthorizedException('This handler needs a credential, and its transport carries none.');
    }
    const rule = this.findRule(context, request);
    const open =
      this.metadata<boolean>(IS_PUBLIC_KEY, context) === true ||
      (rule !== undefined && isPublicRule(rule)) ||
      (rule === undefined && (this.options.guard?.defaultAccess ?? BRIDGE_DEFAULTS.defaultAccess) === 'public');

    const accepted = this.metadata<AuthType>(ACCEPT_AUTH_KEY, context) ?? 'both';
    const method = (request.method ?? 'GET').toUpperCase();
    const strict = this.metadata<boolean>(STRICT_KEY, context) ?? ((this.options.guard?.strictWrites ?? BRIDGE_DEFAULTS.strictWrites) && WRITES.has(method));
    // The method lets auth-core refuse a person's write in a workspace that is not active or is locked for payment.
    // A GraphQL query travels in a POST but only reads: only a mutation is a write.
    const mutation = graphqlIsMutation(context);
    const writeMethod = mutation === null ? method : mutation ? 'POST' : 'GET';
    const featureFlag = this.metadata<FeatureFlagRequirement>(REQUIRED_FEATURE_FLAG_KEY, context) ?? rule?.featureFlag;
    const path = pathOf(request);
    const { actor, flags } = await requireCaller(
      this.server,
      this.options,
      request,
      { accepted, open, strict, method: writeMethod, ...(featureFlag === undefined ? {} : { featureFlag }) },
      { setHeader: (name, value) => setHeader(context, name, value), log: (message, details) => this.log(message, { path, ...details }) },
    );
    setBridgeState(request, { actor, flags });
    return true;
  }
}

