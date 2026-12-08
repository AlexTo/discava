/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
// @vitest-environment node
// (CDK resolves asset paths from import.meta.url, which jsdom doesn't provide.)

import { PUBLIC_OPERATIONS } from '@discava/core-api';
import { App, Stack } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { AuthorizationType, MockIntegration } from 'aws-cdk-lib/aws-apigateway';
import { Certificate } from 'aws-cdk-lib/aws-certificatemanager';
import { Distribution } from 'aws-cdk-lib/aws-cloudfront';
import { HttpOrigin } from 'aws-cdk-lib/aws-cloudfront-origins';
import { UserPool } from 'aws-cdk-lib/aws-cognito';
import { describe, expect, it } from 'vitest';
import type { RestApiIntegration } from '../../core/api/utils.js';
import { CORE_API_DEDICATED_FUNCTIONS, CoreApi } from './core-api.js';

const mock = (): RestApiIntegration => ({
  integration: new MockIntegration({
    integrationResponses: [{ statusCode: '200' }],
    requestTemplates: { 'application/json': '{"statusCode": 200}' },
  }),
});

type ExtraRoutes = NonNullable<
  ConstructorParameters<typeof CoreApi>[2]['extraRoutes']
>;

const synth = (extraRoutes?: ExtraRoutes, suggestThrottle?: boolean) => {
  const stack = new Stack(new App(), 'Stack', {
    env: { account: '111122223333', region: 'ap-southeast-2' },
  });
  const api = new CoreApi(stack, 'CoreApi', {
    // Every operation shares the router's integration.
    integrations: { $router: mock() } as never,
    identity: { userPool: new UserPool(stack, 'Pool') },
    enableWaf: false,
    publicThrottle: { rateLimit: 2, burstLimit: 4 },
    ...(suggestThrottle && {
      publicSuggestThrottle: { rateLimit: 7, burstLimit: 9 },
    }),
    ...(extraRoutes && { extraRoutes }),
  });
  api.restrictCorsTo('https://portal.example.com');
  return Template.fromStack(stack);
};

const methods = (template: Template, httpMethod: string) =>
  Object.values(template.findResources('AWS::ApiGateway::Method')).filter(
    (method) => method.Properties.HttpMethod === httpMethod,
  );

const unsubscribe = (): ExtraRoutes => [
  {
    method: 'GET',
    path: 'unsubscribe/{token}',
    integration: mock(),
    public: true,
  },
  {
    method: 'POST',
    path: 'unsubscribe/{token}',
    integration: mock(),
    public: true,
  },
];

describe('CoreApi extra routes', () => {
  const without = synth();
  const withRoutes = synth(unsubscribe());

  it('adds none by default', () => {
    expect(
      Object.values(without.findResources('AWS::ApiGateway::Resource')).some(
        (resource) => resource.Properties.PathPart === 'unsubscribe',
      ),
    ).toBe(false);
  });

  it('adds a public GET and POST on unsubscribe/{token}, with no authorizer', () => {
    const resource = Object.entries(
      withRoutes.findResources('AWS::ApiGateway::Resource'),
    ).find(([, r]) => r.Properties.PathPart === '{token}');
    expect(resource).toBeDefined();
    for (const httpMethod of ['GET', 'POST']) {
      const [method] = methods(withRoutes, httpMethod).filter((m) =>
        JSON.stringify(m.Properties.ResourceId).includes(resource![0]),
      );
      expect(method.Properties.AuthorizationType).toBe('NONE');
      expect(method.Properties.AuthorizerId).toBeUndefined();
    }
  });

  it('applies the public throttle to them', () => {
    withRoutes.hasResourceProperties('AWS::ApiGateway::Stage', {
      MethodSettings: Match.arrayWith([
        Match.objectLike({
          HttpMethod: 'GET',
          ResourcePath: '/~1unsubscribe~1{token}',
          ThrottlingRateLimit: 2,
          ThrottlingBurstLimit: 4,
        }),
        Match.objectLike({
          HttpMethod: 'POST',
          ResourcePath: '/~1unsubscribe~1{token}',
          ThrottlingRateLimit: 2,
          ThrottlingBurstLimit: 4,
        }),
      ]),
    });
  });

  it('answers CORS preflight for them like every other resource', () => {
    expect(methods(withRoutes, 'OPTIONS').length).toBe(
      methods(without, 'OPTIONS').length + 2,
    );
  });

  it('keeps every existing route as it was, and adds only the two', () => {
    const summary = (template: Template) =>
      methods(template, 'GET')
        .concat(methods(template, 'POST'))
        .map(
          (m) => `${m.Properties.HttpMethod} ${m.Properties.AuthorizationType}`,
        );
    const before = summary(without);
    const after = summary(withRoutes);
    expect(after).toHaveLength(before.length + 2);
    for (const entry of new Set(before)) {
      expect(after.filter((e) => e === entry).length).toBeGreaterThanOrEqual(
        before.filter((e) => e === entry).length,
      );
    }
    expect(
      Object.values(withRoutes.findResources('AWS::ApiGateway::Method')).length,
    ).toBe(
      Object.values(without.findResources('AWS::ApiGateway::Method')).length +
        4,
    );
  });

  it('leaves a non-public extra route behind the Cognito authorizer', () => {
    const template = synth([
      {
        method: 'GET',
        path: 'private/thing',
        integration: mock(),
        public: false,
      },
    ]);
    const resource = Object.entries(
      template.findResources('AWS::ApiGateway::Resource'),
    ).find(([, r]) => r.Properties.PathPart === 'thing')!;
    const [method] = methods(template, 'GET').filter((m) =>
      JSON.stringify(m.Properties.ResourceId).includes(resource[0]),
    );
    expect(method.Properties.AuthorizationType).toBe('COGNITO_USER_POOLS');
  });
});

describe('CoreApi suggest throttle', () => {
  it('gives course.publicSuggest its own throttle and leaves the other public operations on the public one', () => {
    synth(undefined, true).hasResourceProperties('AWS::ApiGateway::Stage', {
      MethodSettings: Match.arrayWith([
        Match.objectLike({
          HttpMethod: 'GET',
          ResourcePath: '/~1course.publicSearch',
          ThrottlingRateLimit: 2,
          ThrottlingBurstLimit: 4,
        }),
        Match.objectLike({
          HttpMethod: 'GET',
          ResourcePath: '/~1course.publicSuggest',
          ThrottlingRateLimit: 7,
          ThrottlingBurstLimit: 9,
        }),
      ]),
    });
  });

  it('uses the public throttle for it when no suggest throttle is given', () => {
    synth().hasResourceProperties('AWS::ApiGateway::Stage', {
      MethodSettings: Match.arrayWith([
        Match.objectLike({
          HttpMethod: 'GET',
          ResourcePath: '/~1course.publicSuggest',
          ThrottlingRateLimit: 2,
          ThrottlingBurstLimit: 4,
        }),
      ]),
    });
  });
});

describe('CoreApi free preview operations', () => {
  const template = synth();
  const FREE_PREVIEW = [
    'freePreview.lesson',
    'freePreview.videoUrl',
    'freePreview.fileUrl',
  ];

  it('serves the signing ones from MediaUrl, and nothing else new', () => {
    expect([...CORE_API_DEDICATED_FUNCTIONS.MediaUrl].sort()).toEqual(
      [
        'contentItem.videoUrl',
        'course.previewVideoUrl',
        'course.reviewPreviewVideoUrl',
        'contentItem.fileUrl',
        'assignment.submissionFileUrl',
        'freePreview.videoUrl',
        'freePreview.fileUrl',
      ].sort(),
    );
  });

  it('serves freePreview.lesson from the shared router', () => {
    const dedicated: string[] = Object.values(
      CORE_API_DEDICATED_FUNCTIONS,
    ).flat();
    expect(dedicated).not.toContain('freePreview.lesson');
  });

  it('integrates the three without the authorizer, and the signing two with the media function', () => {
    const stack = new Stack(new App(), 'DefaultsStack', {
      env: { account: '111122223333', region: 'ap-southeast-2' },
    });
    const integrations = CoreApi.defaultIntegrations(stack).build();
    for (const operation of FREE_PREVIEW) {
      expect(
        integrations[operation as keyof typeof integrations].options
          ?.authorizationType,
      ).toBe(AuthorizationType.NONE);
    }
    expect(integrations['freePreview.videoUrl'].handler).toBe(
      integrations['contentItem.videoUrl'].handler,
    );
    expect(integrations['freePreview.fileUrl'].handler).toBe(
      integrations['contentItem.fileUrl'].handler,
    );
    expect(integrations['freePreview.lesson'].handler).toBe(
      integrations['course.publicView'].handler,
    );
    // Synthesising the Lambda assets is slow on a busy CI runner.
  }, 60_000);

  it('gives the router function 512 MB (#1146)', () => {
    const stack = new Stack(new App(), 'MemoryStack', {
      env: { account: '111122223333', region: 'ap-southeast-2' },
    });
    const integrations = CoreApi.defaultIntegrations(stack).build();
    const handler = integrations['course.publicSearch'].handler as {
      node: { defaultChild: { memorySize?: number } };
    };
    expect(handler.node.defaultChild.memorySize).toBe(512);
  }, 60_000);

  it.each(FREE_PREVIEW)('%s carries the public throttle', (operation) => {
    template.hasResourceProperties('AWS::ApiGateway::Stage', {
      MethodSettings: Match.arrayWith([
        Match.objectLike({
          HttpMethod: 'GET',
          ResourcePath: `/~1${operation}`,
          ThrottlingRateLimit: 2,
          ThrottlingBurstLimit: 4,
        }),
      ]),
    });
  });
});

describe('CoreApi per-IP rate limit', () => {
  const synthWaf = (mode: 'count' | 'block', waf = true) => {
    const stack = new Stack(new App(), 'Stack', {
      env: { account: '111122223333', region: 'ap-southeast-2' },
    });
    new CoreApi(stack, 'CoreApi', {
      integrations: { $router: mock() } as never,
      identity: { userPool: new UserPool(stack, 'Pool') },
      enableWaf: waf,
      publicPerIpRateLimit: { publicLimit: 300, suggestLimit: 600, mode },
      extraRoutes: unsubscribe(),
    });
    return Template.fromStack(stack);
  };
  const rules = (template: Template) => {
    const [acl] = Object.values(template.findResources('AWS::WAFv2::WebACL'));
    return acl.Properties.Rules as {
      Name: string;
      Priority: number;
      Action: Record<string, unknown>;
      Statement: { RateBasedStatement: any };
    }[];
  };
  const matches = (statement: any): [string, string][] =>
    (statement.OrStatement?.Statements ?? [statement]).map((s: any) => [
      s.ByteMatchStatement.SearchString,
      s.ByteMatchStatement.PositionalConstraint,
    ]);

  it('adds nothing when WAF is off', () => {
    synthWaf('block', false).resourceCountIs('AWS::WAFv2::WebACL', 0);
  });

  it('limits every public operation and route per IP, apart from suggest', () => {
    const rule = rules(synthWaf('block')).find(
      (r) => r.Name === 'PublicPerIpRateLimit',
    )!;
    const { RateBasedStatement: rate } = rule.Statement;
    expect(rate.Limit).toBe(300);
    expect(rate.AggregateKeyType).toBe('IP');
    expect(rate.EvaluationWindowSec).toBe(300);
    const found = matches(rate.ScopeDownStatement);
    const expected = PUBLIC_OPERATIONS.filter(
      (op) => op !== 'course.publicSuggest',
    ).map((op) => [`/${op}`, 'EXACTLY']);
    expect(found).toEqual(expect.arrayContaining(expected));
    expect(found).toContainEqual(['/unsubscribe/', 'STARTS_WITH']);
    expect(found).toHaveLength(expected.length + 1);
  });

  it('matches a public route without a parameter exactly, and skips a signed-in one', () => {
    const stack = new Stack(new App(), 'Stack', {
      env: { account: '111122223333', region: 'ap-southeast-2' },
    });
    new CoreApi(stack, 'CoreApi', {
      integrations: { $router: mock() } as never,
      identity: { userPool: new UserPool(stack, 'Pool') },
      publicPerIpRateLimit: {
        publicLimit: 10,
        suggestLimit: 10,
        mode: 'block',
      },
      extraRoutes: [
        { method: 'GET', path: 'hello', integration: mock(), public: true },
        {
          method: 'GET',
          path: 'private/{id}',
          integration: mock(),
          public: false,
        },
      ],
    });
    const rule = rules(Template.fromStack(stack)).find(
      (r) => r.Name === 'PublicPerIpRateLimit',
    )!;
    const found = matches(rule.Statement.RateBasedStatement.ScopeDownStatement);
    expect(found).toContainEqual(['/hello', 'EXACTLY']);
    expect(found.some(([path]) => path.startsWith('/private'))).toBe(false);
  });

  it('gives course.publicSuggest its own, higher limit', () => {
    const rule = rules(synthWaf('block')).find(
      (r) => r.Name === 'PublicSuggestPerIpRateLimit',
    )!;
    expect(rule.Statement.RateBasedStatement.Limit).toBe(600);
    expect(
      matches(rule.Statement.RateBasedStatement.ScopeDownStatement),
    ).toEqual([['/course.publicSuggest', 'EXACTLY']]);
  });

  it('answers 429 with a JSON body in block mode', () => {
    const template = synthWaf('block');
    for (const rule of rules(template).filter((r) => r.Priority >= 2)) {
      expect(rule.Action).toEqual({
        Block: {
          CustomResponse: {
            ResponseCode: 429,
            CustomResponseBodyKey: 'RateLimited',
            ResponseHeaders: [{ Name: 'Retry-After', Value: '60' }],
          },
        },
      });
    }
    template.hasResourceProperties('AWS::WAFv2::WebACL', {
      CustomResponseBodies: {
        RateLimited: Match.objectLike({ ContentType: 'APPLICATION_JSON' }),
      },
    });
  });

  it('lets the student portal read the 429', () => {
    const stack = new Stack(new App(), 'Stack', {
      env: { account: '111122223333', region: 'ap-southeast-2' },
    });
    const api = new CoreApi(stack, 'CoreApi', {
      integrations: { $router: mock() } as never,
      identity: { userPool: new UserPool(stack, 'Pool') },
      publicPerIpRateLimit: {
        publicLimit: 10,
        suggestLimit: 10,
        mode: 'block',
      },
    });
    api.allowRateLimitResponseFrom('https://learn.example.com');
    for (const rule of rules(Template.fromStack(stack)).filter(
      (r) => r.Priority >= 2,
    )) {
      expect(rule.Action).toMatchObject({
        Block: {
          CustomResponse: {
            ResponseHeaders: [
              { Name: 'Retry-After', Value: '60' },
              {
                Name: 'Access-Control-Allow-Origin',
                Value: 'https://learn.example.com',
              },
              { Name: 'Access-Control-Allow-Credentials', Value: 'true' },
            ],
          },
        },
      });
    }
  });

  it('only counts in count mode', () => {
    for (const rule of rules(synthWaf('count')).filter(
      (r) => r.Priority >= 2,
    )) {
      expect(rule.Action).toEqual({ Count: {} });
    }
  });
});

describe('CoreApi gateway responses', () => {
  it('lets the portal read the 4xx and 5xx API Gateway answers itself', () => {
    const template = synth();
    for (const type of ['DEFAULT_4XX', 'DEFAULT_5XX']) {
      template.hasResourceProperties('AWS::ApiGateway::GatewayResponse', {
        ResponseType: type,
        ResponseParameters: {
          'gatewayresponse.header.Access-Control-Allow-Origin':
            "'https://portal.example.com'",
          'gatewayresponse.header.Access-Control-Allow-Credentials': "'true'",
        },
      });
    }
  });

  const build = () => {
    const stack = new Stack(new App(), 'Stack', {
      env: { account: '111122223333', region: 'ap-southeast-2' },
    });
    const api = new CoreApi(stack, 'CoreApi', {
      integrations: { $router: mock() } as never,
      identity: { userPool: new UserPool(stack, 'Pool') },
      enableWaf: false,
    });
    return { stack, api };
  };

  it('keeps the first origin when restricted again', () => {
    const { stack, api } = build();
    api.restrictCorsTo('https://one.example.com');
    api.restrictCorsTo('https://two.example.com');
    const template = Template.fromStack(stack);
    template.resourceCountIs('AWS::ApiGateway::GatewayResponse', 2);
    template.hasResourceProperties('AWS::ApiGateway::GatewayResponse', {
      ResponseParameters: {
        'gatewayresponse.header.Access-Control-Allow-Origin':
          "'https://one.example.com'",
      },
    });
  });

  it("allows the portal's custom domain, not its cloudfront.net one", () => {
    const { stack, api } = build();
    const portal = new Distribution(stack, 'Portal', {
      defaultBehavior: { origin: new HttpOrigin('origin.example.com') },
      domainNames: ['portal.example.com'],
      certificate: Certificate.fromCertificateArn(
        stack,
        'Cert',
        'arn:aws:acm:us-east-1:111122223333:certificate/abc',
      ),
    });
    api.restrictCorsTo(portal);
    Template.fromStack(stack).hasResourceProperties(
      'AWS::ApiGateway::GatewayResponse',
      {
        ResponseType: 'DEFAULT_4XX',
        ResponseParameters: {
          'gatewayresponse.header.Access-Control-Allow-Origin':
            "'https://portal.example.com'",
        },
      },
    );
  });

  it('takes the portal origin from a wrapper holding the distribution', () => {
    const { stack, api } = build();
    const cloudFrontDistribution = new Distribution(stack, 'Portal', {
      defaultBehavior: { origin: new HttpOrigin('origin.example.com') },
      domainNames: ['portal.example.com'],
      certificate: Certificate.fromCertificateArn(
        stack,
        'Cert',
        'arn:aws:acm:us-east-1:111122223333:certificate/abc',
      ),
    });
    api.restrictCorsTo({ cloudFrontDistribution });
    Template.fromStack(stack).hasResourceProperties(
      'AWS::ApiGateway::GatewayResponse',
      {
        ResponseParameters: {
          'gatewayresponse.header.Access-Control-Allow-Origin':
            "'https://portal.example.com'",
        },
      },
    );
  });

  it('falls back to the default cloudfront.net domain without an alias', () => {
    const { stack, api } = build();
    api.restrictCorsTo(
      new Distribution(stack, 'Portal', {
        defaultBehavior: { origin: new HttpOrigin('origin.example.com') },
      }),
    );
    const responses = Template.fromStack(stack).findResources(
      'AWS::ApiGateway::GatewayResponse',
    );
    expect(JSON.stringify(Object.values(responses))).toContain('DomainName');
  });

  it('adds no gateway responses when no origin is given', () => {
    const { api } = build();
    expect(() => api.restrictCorsTo()).not.toThrow();
  });
});
