/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { AppRouter, appRouter, PUBLIC_OPERATIONS } from '@discava/core-api';
import { Aspects, Duration, RemovalPolicy } from 'aws-cdk-lib';
import {
  AuthorizationType,
  CognitoUserPoolsAuthorizer,
  LambdaIntegration,
  ResponseTransferMode,
  type ThrottleSettings,
} from 'aws-cdk-lib/aws-apigateway';
import { ICertificate } from 'aws-cdk-lib/aws-certificatemanager';
import { Distribution } from 'aws-cdk-lib/aws-cloudfront';
import { IUserPool } from 'aws-cdk-lib/aws-cognito';
import {
  AnyPrincipal,
  Effect,
  PolicyDocument,
  PolicyStatement,
} from 'aws-cdk-lib/aws-iam';
import {
  Architecture,
  Code,
  Function,
  FunctionProps,
  Runtime,
  Tracing,
} from 'aws-cdk-lib/aws-lambda';
import type { CfnWebACL } from 'aws-cdk-lib/aws-wafv2';
import { Construct } from 'constructs';
import * as url from 'url';
import {
  type ApiFunctionOptions,
  apiFunctionProps,
} from '../../core/api/function-options.js';
import { AddCorsPreflightAspect, RestApi } from '../../core/api/rest-api.js';
import { Procedures, routerToOperations } from '../../core/api/trpc-utils.js';
import {
  ApiIntegrations,
  IntegrationBuilder,
  RestApiIntegration,
} from '../../core/api/utils.js';
import { suppressRules } from '../../core/checkov.js';
import {
  findCloudFrontDomainNames,
  findCloudFrontPrimaryDomainName,
} from '../../core/cloudfront.js';

type Operations = Procedures<AppRouter>;

// Operations callable without a Cognito token: the method skips the API's
// Cognito authorizer. core-api declares them next to its router, where a test
// checks the list against how each procedure treats an anonymous caller.
const PUBLIC: ReadonlySet<Operations> = new Set<Operations>(PUBLIC_OPERATIONS);
// Has a throttle of its own, `publicSuggestThrottle`.
const SUGGEST_OPERATION = 'course.publicSuggest' satisfies Operations;

// What a visitor over the per-IP limit gets: tRPC's error shape, so the
// portals show their "Too many requests" message and retry.
const RATE_LIMITED_BODY_KEY = 'RateLimited';
const RATE_LIMITED_BODY = JSON.stringify({
  error: {
    message: 'Too many requests. Wait a moment and try again.',
    code: -32029,
    data: { code: 'TOO_MANY_REQUESTS', httpStatus: 429 },
  },
});
// WAF's rate-based rules count over a window of 60, 120, 300 or 600 seconds.
const RATE_LIMIT_WINDOW_SECONDS = 300;

/**
 * Per-client-IP limits on the public operations, enforced by WAF (so only
 * where `enableWaf` is on).
 */
export interface CoreApiPerIpRateLimit {
  /**
   * Requests one IP may make in 5 minutes to the public operations and routes
   * other than `course.publicSuggest`. WAF's minimum is 10.
   */
  publicLimit: number;
  /** The same, for `course.publicSuggest`. */
  suggestLimit: number;
  /**
   * `count` only records what would be blocked (WAF metrics and logs); `block`
   * answers 429.
   */
  mode: 'count' | 'block';
}

/**
 * Operations served by a dedicated function instead of the shared router,
 * keyed by function name. The infra stack grants these functions the
 * permissions their procedures need beyond the table, which keeps those
 * permissions off the router that serves every other procedure.
 */
export const CORE_API_DEDICATED_FUNCTIONS = {
  // Core-api's only holder of the CloudFront signing key: video playback and
  // file download links, for enrolled students, administrators reviewing a
  // course and free preview lessons
  MediaUrl: [
    'contentItem.videoUrl',
    'course.previewVideoUrl',
    'course.reviewPreviewVideoUrl',
    'contentItem.fileUrl',
    'assignment.submissionFileUrl',
    'freePreview.videoUrl',
    'freePreview.fileUrl',
  ],
  // A student's submission to an upload assignment (#102): holds S3 and
  // Scheduler rights, to hand out upload links and copy the file into the
  // lesson media bucket
  AssignmentSubmit: ['assignment.uploadUrl', 'assignment.submit'],
  // Starts a paid checkout and asks for a student's refund: the only core-api
  // function that reads the Stripe API key
  PaymentsCheckout: ['payment.checkout', 'payment.requestRefund'],
} as const satisfies Record<string, readonly Operations[]>;

/**
 * Dedicated functions with a timeout of their own, set after the stage's
 * options so a stage's `timeoutSeconds` can't raise it. AssignmentSubmit
 * copies a file of up to 100 MB inside the request: it stays below API
 * Gateway's 29 s, so a request never commits after the gateway has already
 * answered for it.
 */
const DEDICATED_FUNCTION_TIMEOUTS: Readonly<Record<string, Duration>> = {
  AssignmentSubmit: Duration.seconds(25),
};

const functionNameFor = (op: Operations | '$router'): string =>
  Object.entries(CORE_API_DEDICATED_FUNCTIONS).find(([, ops]) =>
    (ops as readonly string[]).includes(op),
  )?.[0] ?? 'Router';

/**
 * A route beside the tRPC router's operations, such as a link opened from an
 * email that no tRPC client calls.
 */
export interface CoreApiExtraRoute {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** The path below the API's root, without a leading slash, e.g. `unsubscribe/{token}`. */
  path: string;
  integration: RestApiIntegration;
  /**
   * Whether anyone may call it: it skips the Cognito authorizer and gets the
   * API's `publicThrottle`. Otherwise it needs a signed-in user like the
   * router's operations.
   */
  public: boolean;
}

export interface CoreApiProps<
  TIntegrations extends ApiIntegrations<Operations, RestApiIntegration>,
> {
  integrations: TIntegrations;
  identity: {
    userPool: IUserPool;
  };
  /**
   * Whether to enable AWS WAFv2 with the default managed ruleset on the API's default stage.
   *
   * @default true
   */
  enableWaf?: boolean;
  /**
   * Whether to encrypt the API access log group with a customer-managed KMS key.
   * When disabled, CloudWatch Logs still encrypts log data at rest using an
   * AWS-owned key.
   *
   * @default true
   */
  enableKmsEncryption?: boolean;
  /**
   * Whether to enable automatic key rotation on the KMS key used to encrypt
   * the access log group. Only used when `enableKmsEncryption` is `true`.
   *
   * @default true
   */
  enableKeyRotation?: boolean;
  /**
   * What happens to the access log group (and its KMS key, if any) when it's
   * removed from the stack or the stack is deleted.
   *
   * @default RemovalPolicy.RETAIN
   */
  removalPolicy?: RemovalPolicy;
  /**
   * Custom domain name for the API Gateway REST API. Requires `certificate`.
   */
  domainName?: string;
  /**
   * ACM certificate for the custom domain name. Must be in the same region as the API.
   */
  certificate?: ICertificate;
  /**
   * Requests per second (and burst) API Gateway lets through to each method
   * (it throttles every method separately); above it callers get 429 before
   * any Lambda runs.
   *
   * @default RestApi's default
   */
  throttle?: ThrottleSettings;
  /**
   * Trace requests through the API Gateway stage with AWS X-Ray.
   *
   * @default true
   */
  enableTracing?: boolean;
  /**
   * Requests per second (and burst) API Gateway lets through to each
   * operation callable without signing in (PUBLIC_OPERATIONS), tighter than
   * `throttle` since they're the only ones open to anyone.
   *
   * @default `throttle`
   */
  publicThrottle?: ThrottleSettings;
  /**
   * Requests per second (and burst) API Gateway lets through to
   * `course.publicSuggest`, the search box's suggestions, which fire on every
   * typing pause. Every other public operation keeps `publicThrottle`.
   *
   * @default `publicThrottle`
   */
  publicSuggestThrottle?: ThrottleSettings;
  /**
   * Per-client-IP limits on the public operations and public extra routes,
   * as WAF rate-based rules. Needs `enableWaf`.
   *
   * @default none
   */
  publicPerIpRateLimit?: CoreApiPerIpRateLimit;
  /**
   * Routes beside the router's operations. CORS is restricted like the rest
   * of the API's.
   *
   * @default none
   */
  extraRoutes?: readonly CoreApiExtraRoute[];
}

const pathMatch = (
  searchString: string,
  positionalConstraint: 'EXACTLY' | 'STARTS_WITH',
): CfnWebACL.StatementProperty => ({
  byteMatchStatement: {
    searchString,
    positionalConstraint,
    fieldToMatch: { uriPath: {} },
    textTransformations: [{ priority: 0, type: 'NONE' }],
  },
});

/**
 * The two rate-based rules, matched on the request path rather than on a
 * missing `authorization` header, which a caller could add to dodge a rule.
 * An extra route with a `{param}` matches on the path before it, e.g.
 * `/unsubscribe/`.
 */
const perIpRateLimitRules = (
  operations: Record<Operations, { path: string }>,
  extraRoutes: readonly CoreApiExtraRoute[],
  { publicLimit, suggestLimit, mode }: CoreApiPerIpRateLimit,
  responseHeaders: CfnWebACL.CustomHTTPHeaderProperty[],
): CfnWebACL.RuleProperty[] => {
  const slash = (path: string) => (path.startsWith('/') ? path : `/${path}`);
  const exact = [...PUBLIC]
    .filter((op) => op !== SUGGEST_OPERATION)
    .map((op) => pathMatch(slash(operations[op].path), 'EXACTLY'));
  // GET and POST on one path share a match.
  const routes = [
    ...new Set(
      extraRoutes
        .filter((route) => route.public)
        .map((route) => {
          const prefix = route.path.split('{')[0];
          return prefix === route.path
            ? `${slash(route.path)}|EXACTLY`
            : `${slash(prefix)}|STARTS_WITH`;
        }),
    ),
  ].map((key) => {
    const [path, constraint] = key.split('|');
    return pathMatch(path, constraint as 'EXACTLY' | 'STARTS_WITH');
  });
  const rule = (
    name: string,
    priority: number,
    limit: number,
    scopeDownStatement: CfnWebACL.StatementProperty,
  ): CfnWebACL.RuleProperty => ({
    name,
    priority,
    statement: {
      rateBasedStatement: {
        limit,
        aggregateKeyType: 'IP',
        evaluationWindowSec: RATE_LIMIT_WINDOW_SECONDS,
        scopeDownStatement,
      },
    },
    action:
      mode === 'block'
        ? {
            block: {
              customResponse: {
                responseCode: 429,
                customResponseBodyKey: RATE_LIMITED_BODY_KEY,
                responseHeaders,
              },
            },
          }
        : { count: {} },
    visibilityConfig: {
      cloudWatchMetricsEnabled: true,
      metricName: `CoreApiWebAcl-${name}`,
      sampledRequestsEnabled: true,
    },
  });
  return [
    // Priorities 0 and 1 are the managed rule groups.
    rule('PublicPerIpRateLimit', 2, publicLimit, {
      orStatement: { statements: [...exact, ...routes] },
    }),
    rule(
      'PublicSuggestPerIpRateLimit',
      3,
      suggestLimit,
      pathMatch(slash(operations[SUGGEST_OPERATION].path), 'EXACTLY'),
    ),
  ];
};

/**
 * A CDK construct that creates and configures an AWS API Gateway REST API
 * specifically for CoreApi.
 */
export class CoreApi<
  TIntegrations extends ApiIntegrations<Operations, RestApiIntegration>,
> extends RestApi<Operations, TIntegrations> {
  private allowedOrigins: readonly string[] = ['*'];
  private readonly extraRoutes: readonly CoreApiExtraRoute[];
  private readonly rateLimitHeaders: CfnWebACL.CustomHTTPHeaderProperty[];

  /**
   * Whether `op` is served by a function of its own (see
   * CORE_API_DEDICATED_FUNCTIONS) rather than the shared router function.
   */
  public static hasDedicatedFunction(op: string): boolean {
    return functionNameFor(op as Operations) !== 'Router';
  }

  /**
   * Creates default integrations for all operations. Operations listed in
   * CORE_API_DEDICATED_FUNCTIONS are served by their group's function; every
   * other operation shares a single router function. Each operation still
   * gets its own integration entry, so per-operation method options (e.g. the
   * public operations' auth) and grants keep working.
   *
   * @param functionOptions - The stage's timeout, reserved concurrency, log
   *   level and tracing for the API's functions
   */
  public static defaultIntegrations = (
    scope: Construct,
    functionOptions?: ApiFunctionOptions,
  ) => {
    const handlers = new Map<string, Function>();
    return IntegrationBuilder.rest({
      pattern: 'isolated',
      operations: routerToOperations(appRouter),
      defaultIntegrationOptions: {
        runtime: Runtime.NODEJS_24_X,
        architecture: Architecture.ARM_64,
        handler: 'index.handler',
        code: Code.fromAsset(
          url.fileURLToPath(
            new URL(
              '../../../../../../dist/packages/apis/core-api/bundle',
              import.meta.url,
            ),
          ),
        ),
        // 512 MB, not 256: Lambda's CPU share scales with memory, and the
        // router loads the whole tRPC bundle plus the DynamoDB and
        // OpenSearch clients on cold start. A mitigation for the public
        // catalogue timeouts in #1146, whose cause isn't established yet.
        // Applies to every stage.
        memorySize: 512,
        timeout: Duration.seconds(30),
        tracing: Tracing.ACTIVE,
        ...apiFunctionProps(functionOptions),
      } as FunctionProps,
      buildDefaultIntegration: (op, props: FunctionProps) => {
        // Procedures needing only the table share one function: fewer cold
        // starts and resources, at no cost to least privilege. The bundle is
        // the whole tRPC router either way.
        const functionName = functionNameFor(op);
        let handler = handlers.get(functionName);
        if (!handler) {
          const timeout = DEDICATED_FUNCTION_TIMEOUTS[functionName];
          handler = new Function(
            scope,
            `CoreApi${functionName}Handler`,
            timeout ? { ...props, timeout } : props,
          );
          handlers.set(functionName, handler);
        }
        return {
          handler,
          integration: new LambdaIntegration(handler, {
            responseTransferMode: ResponseTransferMode.STREAM,
            // As in @aws/nx-plugin's shared pattern: one Lambda::Permission
            // per function for the whole API, instead of one per method
            // (each method would otherwise add its own). allowTestInvoke is
            // ignored in this mode, so it isn't set.
            scopePermissionToMethod: false,
          }),
          options: PUBLIC.has(op)
            ? { authorizationType: AuthorizationType.NONE }
            : undefined,
        };
      },
    });
  };

  constructor(
    scope: Construct,
    id: string,
    {
      domainName,
      certificate,
      enableTracing = true,
      publicThrottle,
      publicSuggestThrottle,
      publicPerIpRateLimit,
      extraRoutes = [],
      ...props
    }: CoreApiProps<TIntegrations>,
  ) {
    const operations = routerToOperations(appRouter);
    // The headers of WAF's 429, shared with the rules: `allowRateLimitResponseFrom`
    // adds to it before synth.
    const rateLimitHeaders: CfnWebACL.CustomHTTPHeaderProperty[] = [
      {
        name: 'Retry-After',
        value: String(RATE_LIMIT_WINDOW_SECONDS / 5),
      },
    ];
    super(scope, id, {
      apiName: 'CoreApi',
      ...(domainName && certificate
        ? { domainName: { domainName, certificate } }
        : {}),
      defaultMethodOptions: {
        authorizationType: AuthorizationType.COGNITO,
        authorizer: new CognitoUserPoolsAuthorizer(scope, 'CoreApiAuthorizer', {
          cognitoUserPools: [props.identity.userPool],
        }),
        // Accept access tokens from both sign-in flows: 'openid' (Cognito hosted UI)
        // and 'aws.cognito.signin.user.admin' (Cognito admin/SRP auth APIs).
        authorizationScopes: ['openid', 'aws.cognito.signin.user.admin'],
      },
      deployOptions: {
        tracingEnabled: enableTracing,
        // Stage method settings for the public operations, on top of the
        // default (/*/*) that RestApi sets from `throttle`.
        ...(publicThrottle && {
          methodOptions: Object.fromEntries(
            [
              ...[...PUBLIC].map((op) => `/${op}/${operations[op].method}`),
              ...extraRoutes
                .filter((route) => route.public)
                .map((route) => `/${route.path}/${route.method}`),
            ].map((key) => {
              const throttle =
                key ===
                `/${SUGGEST_OPERATION}/${operations[SUGGEST_OPERATION].method}`
                  ? (publicSuggestThrottle ?? publicThrottle)
                  : publicThrottle;
              return [
                key,
                {
                  throttlingRateLimit: throttle.rateLimit,
                  throttlingBurstLimit: throttle.burstLimit,
                },
              ];
            }),
          ),
        }),
      },
      policy: new PolicyDocument({
        statements: [
          // Allow all callers to invoke the API in the resource policy, since auth is handled by Cognito
          new PolicyStatement({
            effect: Effect.ALLOW,
            principals: [new AnyPrincipal()],
            actions: ['execute-api:Invoke'],
            resources: ['execute-api:/*'],
          }),
        ],
      }),
      operations,
      ...(publicPerIpRateLimit && {
        extraWafRules: perIpRateLimitRules(
          operations,
          extraRoutes,
          publicPerIpRateLimit,
          rateLimitHeaders,
        ),
        wafCustomResponseBodies: {
          [RATE_LIMITED_BODY_KEY]: {
            contentType: 'APPLICATION_JSON',
            content: RATE_LIMITED_BODY,
          },
        },
      }),
      ...props,
    });
    this.extraRoutes = extraRoutes;
    this.rateLimitHeaders = rateLimitHeaders;
    for (const route of extraRoutes) this.addExtraRoute(route);
    Aspects.of(this).add(new AddCorsPreflightAspect(() => this.allowedOrigins));
  }

  private addExtraRoute({
    method,
    path,
    integration,
    public: isPublic,
  }: CoreApiExtraRoute) {
    const added = this.api.root
      .resourceForPath(path)
      .addMethod(method, integration.integration, {
        ...integration.options,
        ...(isPublic && { authorizationType: AuthorizationType.NONE }),
      });
    if (isPublic) {
      suppressRules(
        added,
        ['CKV_AWS_59'],
        'Intentionally public route - see the extra route declared with public: true',
      );
    }
  }

  /**
   * Lets a browser on `origin` read the 429 WAF answers over the per-IP limit.
   * The Lambda adds CORS headers to its own responses, but WAF answers before
   * it runs, so without these the browser hides the 429 from the page and
   * shows a network error. WAF's headers are fixed, so this takes one origin:
   * the student portal, where the public pages and the unsubscribe page live.
   * A public call from another portal's origin still can't read the 429.
   * Does nothing without `publicPerIpRateLimit`.
   */
  public allowRateLimitResponseFrom(origin: string) {
    this.rateLimitHeaders.push(
      { name: 'Access-Control-Allow-Origin', value: origin },
      { name: 'Access-Control-Allow-Credentials', value: 'true' },
    );
  }

  /**
   * Configures the provided CloudFront distribution domains or origin strings
   * as the only permitted CORS origins in API Gateway preflight responses and the
   * AWS Lambda integrations. Any custom domain names (aliases) configured on a
   * CloudFront distribution are included automatically alongside its default
   * `*.cloudfront.net` domain.
   */
  public restrictCorsTo(
    ...origins: (
      | string
      | Distribution
      | { cloudFrontDistribution: Distribution }
    )[]
  ) {
    const allowedOrigins = origins.flatMap((origin) =>
      typeof origin === 'string'
        ? [origin]
        : findCloudFrontDomainNames(
            'cloudFrontDistribution' in origin
              ? origin.cloudFrontDistribution
              : origin,
          ).map((domain) => `https://${domain}`),
    );

    this.allowedOrigins = allowedOrigins;
    // The first origin is the API's own portal; see allowGatewayResponsesFrom.
    // A distribution's primary domain is the one users load it from, not
    // its default cloudfront.net domain.
    const [first] = origins;
    this.allowGatewayResponsesFrom(
      first === undefined || typeof first === 'string'
        ? first
        : `https://${findCloudFrontPrimaryDomainName(
            'cloudFrontDistribution' in first
              ? first.cloudFrontDistribution
              : first,
          )}`,
    );

    [
      ...Object.values(this.integrations),
      ...this.extraRoutes.map((route) => route.integration),
    ].forEach((integration) => {
      if ('handler' in integration && integration.handler instanceof Function) {
        integration.handler.addEnvironment(
          'ALLOWED_ORIGINS',
          allowedOrigins.join(','),
        );
      }
    });
  }
}
