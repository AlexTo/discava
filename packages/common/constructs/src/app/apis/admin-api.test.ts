/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
// @vitest-environment node
// (CDK resolves asset paths from import.meta.url, which jsdom doesn't provide.)
import { appRouter } from '@discava/admin-api';
import { App, Stack } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { Certificate } from 'aws-cdk-lib/aws-certificatemanager';
import { Distribution } from 'aws-cdk-lib/aws-cloudfront';
import { HttpOrigin } from 'aws-cdk-lib/aws-cloudfront-origins';
import { UserPool } from 'aws-cdk-lib/aws-cognito';
import { describe, expect, it } from 'vitest';
import { routerToOperations } from '../../core/api/trpc-utils.js';
import { ADMIN_API_DEDICATED_FUNCTIONS, AdminApi } from './admin-api.js';

describe('ADMIN_API_DEDICATED_FUNCTIONS', () => {
  it('serves the two payment writes and the two brand image writes from their own functions', () => {
    expect(ADMIN_API_DEDICATED_FUNCTIONS).toEqual({
      PaymentsConnect: ['payment.connect', 'payment.disconnect'],
      Branding: ['branding.createUploadUrl', 'branding.save'],
    });
  });

  it('names only operations the router has', () => {
    const operations = Object.keys(routerToOperations(appRouter));
    for (const ops of Object.values(ADMIN_API_DEDICATED_FUNCTIONS)) {
      for (const op of ops) expect(operations).toContain(op);
    }
  });

  it('keeps every other operation, payment.status included, on the shared router', () => {
    expect(AdminApi.hasDedicatedFunction('payment.connect')).toBe(true);
    expect(AdminApi.hasDedicatedFunction('payment.disconnect')).toBe(true);
    expect(AdminApi.hasDedicatedFunction('payment.status')).toBe(false);
    expect(AdminApi.hasDedicatedFunction('branding.save')).toBe(true);
    expect(AdminApi.hasDedicatedFunction('branding.createUploadUrl')).toBe(
      true,
    );
    expect(AdminApi.hasDedicatedFunction('branding.get')).toBe(false);
    expect(AdminApi.hasDedicatedFunction('category.list')).toBe(false);
    expect(AdminApi.hasDedicatedFunction('review.remove')).toBe(false);
  });

  it('builds one function per group, plus the router', () => {
    const stack = new Stack(new App(), 'Stack', {
      env: { account: '111122223333', region: 'ap-southeast-2' },
    });
    const integrations = AdminApi.defaultIntegrations(stack).build();
    expect(integrations['payment.connect'].handler).toBe(
      integrations['payment.disconnect'].handler,
    );
    expect(integrations['payment.connect'].handler).not.toBe(
      integrations['payment.status'].handler,
    );
    expect(integrations['payment.status'].handler).toBe(
      integrations['category.list'].handler,
    );
    expect(integrations['branding.save'].handler).toBe(
      integrations['branding.createUploadUrl'].handler,
    );
    expect(integrations['branding.get'].handler).toBe(
      integrations['category.list'].handler,
    );
    expect(
      Object.keys(
        Template.fromStack(stack).findResources('AWS::Lambda::Function'),
      ),
    ).toHaveLength(3);
    // Synthesising the Lambda assets is slow on a busy CI runner.
  }, 60_000);
});

describe('AdminApi gateway responses', () => {
  it('lets the portal read the 4xx and 5xx API Gateway answers itself', () => {
    const stack = new Stack(new App(), 'Stack', {
      env: { account: '111122223333', region: 'ap-southeast-2' },
    });
    const api = new AdminApi(stack, 'AdminApi', {
      integrations: AdminApi.defaultIntegrations(stack).build(),
      identity: { userPool: new UserPool(stack, 'Pool') },
      enableWaf: false,
    });
    api.restrictCorsTo('https://admin.example.com');
    const template = Template.fromStack(stack);
    for (const type of ['DEFAULT_4XX', 'DEFAULT_5XX']) {
      template.hasResourceProperties('AWS::ApiGateway::GatewayResponse', {
        ResponseType: type,
        ResponseParameters: {
          'gatewayresponse.header.Access-Control-Allow-Origin':
            "'https://admin.example.com'",
          'gatewayresponse.header.Access-Control-Allow-Credentials': "'true'",
        },
      });
    }
  });

  it("allows the portal distribution's custom domain", () => {
    const stack = new Stack(new App(), 'Stack', {
      env: { account: '111122223333', region: 'ap-southeast-2' },
    });
    const api = new AdminApi(stack, 'AdminApi', {
      integrations: AdminApi.defaultIntegrations(stack).build(),
      identity: { userPool: new UserPool(stack, 'Pool') },
      enableWaf: false,
    });
    api.restrictCorsTo(
      new Distribution(stack, 'Portal', {
        defaultBehavior: { origin: new HttpOrigin('origin.example.com') },
        domainNames: ['admin.example.com'],
        certificate: Certificate.fromCertificateArn(
          stack,
          'Cert',
          'arn:aws:acm:us-east-1:111122223333:certificate/abc',
        ),
      }),
    );
    Template.fromStack(stack).hasResourceProperties(
      'AWS::ApiGateway::GatewayResponse',
      {
        ResponseParameters: {
          'gatewayresponse.header.Access-Control-Allow-Origin':
            "'https://admin.example.com'",
        },
      },
    );
  });
});
