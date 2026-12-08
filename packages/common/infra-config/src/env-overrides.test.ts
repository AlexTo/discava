/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { afterEach, describe, expect, it } from 'vitest';
import { applyEnvOverrides } from './env-overrides.js';
import type { StageConfig } from './stages.types.js';

const STAGE = 'discava-test-stage';

const ENV_KEYS = [
  'DISCAVA_TEST_STAGE_INFRA_STUDENT_PORTAL_LINKED_IN_ORGANIZATION_ID',
  'DISCAVA_TEST_STAGE_REGION',
  'DISCAVA_TEST_STAGE_ACCOUNT',
  'DISCAVA_TEST_STAGE_INFRA_STUDENT_PORTAL_ENABLE_WAF',
  'DISCAVA_TEST_STAGE_INFRA_STUDENT_PORTAL_DOMAIN_NAMES',
  'DISCAVA_TEST_STAGE_INFRA_STUDENT_PORTAL_CERTIFICATE_ARN',
  'DISCAVA_TEST_STAGE_INFRA_STUDENT_PORTAL_ALLOW_SEARCH_ENGINE_INDEXING',
  'DISCAVA_TEST_STAGE_INFRA_STUDENT_PORTAL_PAGE_RENDERER_RESERVED_CONCURRENCY',
  'DISCAVA_TEST_STAGE_INFRA_CORE_API_ENABLE_WAF',
  'DISCAVA_TEST_STAGE_INFRA_CORE_API_DOMAIN_NAME',
  'DISCAVA_TEST_STAGE_INFRA_CORE_API_CERTIFICATE_ARN',
  'DISCAVA_TEST_STAGE_INFRA_INSTRUCTOR_PORTAL_DOMAIN_NAMES',
  'DISCAVA_TEST_STAGE_INFRA_ADMIN_PORTAL_CERTIFICATE_ARN',
  'DISCAVA_TEST_STAGE_INFRA_LESSON_MEDIA_DOMAIN_NAMES',
  'DISCAVA_TEST_STAGE_INFRA_UNKNOWN_FIELD',
  'DISCAVA_TEST_STAGE_INFRA_CORE_API_THROTTLE_RATE_LIMIT',
  'DISCAVA_TEST_STAGE_INFRA_CORE_API_PUBLIC_SUGGEST_THROTTLE_RATE_LIMIT',
  'DISCAVA_TEST_STAGE_INFRA_CORE_API_LOG_LEVEL',
  'DISCAVA_TEST_STAGE_INFRA_CORE_API_PUBLIC_RATE_LIMIT_PER_IP',
  'DISCAVA_TEST_STAGE_INFRA_CORE_API_RATE_LIMIT_MODE',
  'DISCAVA_TEST_STAGE_INFRA_INSTRUCTOR_API_RESERVED_CONCURRENCY',
  'DISCAVA_TEST_STAGE_INFRA_CORE_TABLE_MAX_READ_REQUEST_UNITS',
  'DISCAVA_TEST_STAGE_INFRA_IDENTITY_ENABLE_SELF_SIGN_UP',
  'DISCAVA_TEST_STAGE_INFRA_STREAM_ROUTER_ENABLE_KMS_ENCRYPTION',
  'DISCAVA_TEST_STAGE_INFRA_STREAM_ROUTER_ENABLE_KEY_ROTATION',
  'DISCAVA_TEST_STAGE_INFRA_NOTIFICATIONS_FROM_ADDRESS',
  'DISCAVA_TEST_STAGE_INFRA_NOTIFICATIONS_SES_IDENTITY',
  'DISCAVA_TEST_STAGE_INFRA_PAYMENTS_DOMAIN_NAME',
  'DISCAVA_TEST_STAGE_INFRA_PAYMENTS_ENABLE_WAF',
  'DISCAVA_TEST_STAGE_CAPTION_TRANSLATION_ENABLED',
  'DISCAVA_TEST_STAGE_CAPTION_TRANSLATION_MAX_LANGUAGES_PER_COURSE',
  'DISCAVA_TEST_STAGE_COURSE_REVIEW_REQUIRED',
  'DISCAVA_TEST_STAGE_COURSE_REVIEW_NOTIFY_EMAILS',
];

afterEach(() => {
  for (const key of ENV_KEYS) delete process.env[key];
});

describe('applyEnvOverrides', () => {
  it('overrides the course review setting', () => {
    process.env.DISCAVA_TEST_STAGE_COURSE_REVIEW_REQUIRED = 'false';

    expect(
      applyEnvOverrides(STAGE, { courseReview: { required: true } })
        .courseReview,
    ).toEqual({ required: false });
  });

  it('overrides the addresses told of a submission', () => {
    process.env.DISCAVA_TEST_STAGE_COURSE_REVIEW_NOTIFY_EMAILS =
      'a@example.com, b@example.com';

    expect(
      applyEnvOverrides(STAGE, { courseReview: { required: true } })
        .courseReview,
    ).toEqual({
      required: true,
      notifyEmails: ['a@example.com', 'b@example.com'],
    });
  });

  it('rejects a course review value that is not a boolean', () => {
    process.env.DISCAVA_TEST_STAGE_COURSE_REVIEW_REQUIRED = 'yes';

    expect(() => applyEnvOverrides(STAGE, {})).toThrow(
      /DISCAVA_TEST_STAGE_COURSE_REVIEW_REQUIRED/,
    );
  });

  it('leaves courseReview unset without overrides', () => {
    expect(applyEnvOverrides(STAGE, {}).courseReview).toBeUndefined();
  });

  it('overrides the caption translation settings', () => {
    process.env.DISCAVA_TEST_STAGE_CAPTION_TRANSLATION_ENABLED = 'false';
    process.env.DISCAVA_TEST_STAGE_CAPTION_TRANSLATION_MAX_LANGUAGES_PER_COURSE =
      '4';

    expect(
      applyEnvOverrides(STAGE, { captionTranslation: { enabled: true } })
        .captionTranslation,
    ).toEqual({ enabled: false, maxLanguagesPerCourse: 4 });
  });

  it('leaves captionTranslation unset without overrides', () => {
    expect(applyEnvOverrides(STAGE, {}).captionTranslation).toBeUndefined();
  });

  it('overrides the payments (Stripe webhook) component', () => {
    process.env.DISCAVA_TEST_STAGE_INFRA_PAYMENTS_DOMAIN_NAME =
      'payments.example.com';
    process.env.DISCAVA_TEST_STAGE_INFRA_PAYMENTS_ENABLE_WAF = 'false';

    expect(applyEnvOverrides(STAGE, {}).infra?.payments).toEqual({
      domainName: 'payments.example.com',
      enableWaf: false,
    });
  });

  it('returns base config unchanged when no override env vars are set', () => {
    const base: StageConfig = {
      region: 'ap-southeast-2',
      infra: { studentPortal: { enableWaf: true } },
    };

    expect(applyEnvOverrides(STAGE, base)).toEqual(base);
  });

  it('ignores unrelated env vars', () => {
    process.env.DISCAVA_TEST_STAGE_INFRA_UNKNOWN_FIELD = 'true';
    const base: StageConfig = {};

    expect(applyEnvOverrides(STAGE, base)).toEqual({});
  });

  it('overrides a boolean component field, taking priority over the base value', () => {
    process.env.DISCAVA_TEST_STAGE_INFRA_STUDENT_PORTAL_ENABLE_WAF = 'false';
    const base: StageConfig = {
      infra: { studentPortal: { enableWaf: true } },
    };

    expect(applyEnvOverrides(STAGE, base)).toEqual({
      infra: { studentPortal: { enableWaf: false } },
    });
  });

  it('throws a clear error for an invalid boolean value', () => {
    process.env.DISCAVA_TEST_STAGE_INFRA_CORE_API_ENABLE_WAF = 'nope';

    expect(() => applyEnvOverrides(STAGE, {})).toThrow(
      /DISCAVA_TEST_STAGE_INFRA_CORE_API_ENABLE_WAF/,
    );
  });

  it('overrides the stream router settings', () => {
    process.env.DISCAVA_TEST_STAGE_INFRA_STREAM_ROUTER_ENABLE_KMS_ENCRYPTION =
      'false';
    process.env.DISCAVA_TEST_STAGE_INFRA_STREAM_ROUTER_ENABLE_KEY_ROTATION =
      'true';

    expect(
      applyEnvOverrides(STAGE, {
        infra: { streamRouter: { enableKmsEncryption: true } },
      }),
    ).toEqual({
      infra: {
        streamRouter: { enableKmsEncryption: false, enableKeyRotation: true },
      },
    });
  });

  it('overrides the notification sender and SES identity', () => {
    process.env.DISCAVA_TEST_STAGE_INFRA_NOTIFICATIONS_FROM_ADDRESS =
      'notifications@example.com';
    process.env.DISCAVA_TEST_STAGE_INFRA_NOTIFICATIONS_SES_IDENTITY =
      'example.com';

    expect(
      applyEnvOverrides(STAGE, {
        infra: { notifications: { fromAddress: 'old@example.com' } },
      }),
    ).toEqual({
      infra: {
        notifications: {
          fromAddress: 'notifications@example.com',
          sesIdentity: 'example.com',
        },
      },
    });
  });

  it('overrides the limit settings: numbers, log levels and self sign-up', () => {
    process.env.DISCAVA_TEST_STAGE_INFRA_CORE_API_THROTTLE_RATE_LIMIT = ' 25 ';
    process.env.DISCAVA_TEST_STAGE_INFRA_CORE_API_PUBLIC_SUGGEST_THROTTLE_RATE_LIMIT =
      '7';
    process.env.DISCAVA_TEST_STAGE_INFRA_CORE_API_LOG_LEVEL = 'WARN';
    process.env.DISCAVA_TEST_STAGE_INFRA_INSTRUCTOR_API_RESERVED_CONCURRENCY =
      '5';
    process.env.DISCAVA_TEST_STAGE_INFRA_CORE_TABLE_MAX_READ_REQUEST_UNITS =
      '100';
    process.env.DISCAVA_TEST_STAGE_INFRA_IDENTITY_ENABLE_SELF_SIGN_UP = 'false';

    expect(
      applyEnvOverrides(STAGE, {
        infra: { coreApi: { throttleRateLimit: 100, enableTracing: false } },
      }),
    ).toEqual({
      infra: {
        coreApi: {
          throttleRateLimit: 25,
          publicSuggestThrottleRateLimit: 7,
          logLevel: 'WARN',
          enableTracing: false,
        },
        instructorApi: { reservedConcurrency: 5 },
        coreTable: { maxReadRequestUnits: 100 },
        identity: { enableSelfSignUp: false },
      },
    });
  });

  it.each([
    [
      'a negative number',
      'DISCAVA_TEST_STAGE_INFRA_CORE_API_THROTTLE_RATE_LIMIT',
      '-5',
    ],
    [
      'a fraction',
      'DISCAVA_TEST_STAGE_INFRA_CORE_API_THROTTLE_RATE_LIMIT',
      '2.5',
    ],
    [
      'not a number',
      'DISCAVA_TEST_STAGE_INFRA_CORE_TABLE_MAX_READ_REQUEST_UNITS',
      'lots',
    ],
    [
      'an unknown rate limit mode',
      'DISCAVA_TEST_STAGE_INFRA_CORE_API_RATE_LIMIT_MODE',
      'maybe',
    ],
    [
      'an unknown log level',
      'DISCAVA_TEST_STAGE_INFRA_CORE_API_LOG_LEVEL',
      'verbose',
    ],
  ])('throws a clear error for %s', (_, key, value) => {
    process.env[key] = value;

    expect(() => applyEnvOverrides(STAGE, {})).toThrow(new RegExp(key));
  });

  it('overrides the per-IP rate limit settings', () => {
    process.env.DISCAVA_TEST_STAGE_INFRA_CORE_API_PUBLIC_RATE_LIMIT_PER_IP =
      '10';
    process.env.DISCAVA_TEST_STAGE_INFRA_CORE_API_RATE_LIMIT_MODE = 'block';

    expect(applyEnvOverrides(STAGE, {})).toEqual({
      infra: { coreApi: { publicRateLimitPerIp: 10, rateLimitMode: 'block' } },
    });
  });

  it('overrides a string[] field as a comma-separated, trimmed list', () => {
    process.env.DISCAVA_TEST_STAGE_INFRA_STUDENT_PORTAL_DOMAIN_NAMES =
      'learn.example.com, www.learn.example.com ,,';

    expect(applyEnvOverrides(STAGE, {})).toEqual({
      infra: {
        studentPortal: {
          domainNames: ['learn.example.com', 'www.learn.example.com'],
        },
      },
    });
  });

  it('overrides a string field', () => {
    const arn = 'arn:aws:acm:us-east-1:123456789012:certificate/abc-123';
    process.env.DISCAVA_TEST_STAGE_INFRA_STUDENT_PORTAL_CERTIFICATE_ARN = arn;

    expect(applyEnvOverrides(STAGE, {})).toEqual({
      infra: { studentPortal: { certificateArn: arn } },
    });
  });

  it('overrides the student portal page renderer settings', () => {
    process.env.DISCAVA_TEST_STAGE_INFRA_STUDENT_PORTAL_ALLOW_SEARCH_ENGINE_INDEXING =
      'true';
    process.env.DISCAVA_TEST_STAGE_INFRA_STUDENT_PORTAL_PAGE_RENDERER_RESERVED_CONCURRENCY =
      '7';

    expect(applyEnvOverrides(STAGE, {})).toEqual({
      infra: {
        studentPortal: {
          allowSearchEngineIndexing: true,
          pageRendererReservedConcurrency: 7,
        },
      },
    });
  });

  it('overrides the student portal LinkedIn organisation ID', () => {
    process.env.DISCAVA_TEST_STAGE_INFRA_STUDENT_PORTAL_LINKED_IN_ORGANIZATION_ID =
      '12345';

    expect(applyEnvOverrides(STAGE, {})).toEqual({
      infra: { studentPortal: { linkedInOrganizationId: '12345' } },
    });
  });

  it('overrides top-level region and account', () => {
    process.env.DISCAVA_TEST_STAGE_REGION = 'us-east-1';
    process.env.DISCAVA_TEST_STAGE_ACCOUNT = 'test-account-id';

    expect(applyEnvOverrides(STAGE, {})).toEqual({
      region: 'us-east-1',
      account: 'test-account-id',
    });
  });

  it('merges multiple field overrides for the same component alongside unrelated base fields', () => {
    process.env.DISCAVA_TEST_STAGE_INFRA_STUDENT_PORTAL_ENABLE_WAF = 'false';
    process.env.DISCAVA_TEST_STAGE_INFRA_STUDENT_PORTAL_CERTIFICATE_ARN =
      'arn:aws:acm:us-east-1:123456789012:certificate/abc';
    const base: StageConfig = {
      infra: {
        studentPortal: { enableWaf: true, enableKmsEncryption: true },
        coreApi: { enableWaf: true },
      },
    };

    expect(applyEnvOverrides(STAGE, base)).toEqual({
      infra: {
        studentPortal: {
          enableWaf: false,
          enableKmsEncryption: true,
          certificateArn: 'arn:aws:acm:us-east-1:123456789012:certificate/abc',
        },
        coreApi: { enableWaf: true },
      },
    });
  });

  it('overrides the singular domainName/certificateArn fields on an API component', () => {
    process.env.DISCAVA_TEST_STAGE_INFRA_CORE_API_DOMAIN_NAME =
      'api.example.com';
    process.env.DISCAVA_TEST_STAGE_INFRA_CORE_API_CERTIFICATE_ARN =
      'arn:aws:acm:ap-southeast-2:123456789012:certificate/abc';

    expect(applyEnvOverrides(STAGE, {})).toEqual({
      infra: {
        coreApi: {
          domainName: 'api.example.com',
          certificateArn:
            'arn:aws:acm:ap-southeast-2:123456789012:certificate/abc',
        },
      },
    });
  });

  it('overrides domain/certificate fields on the instructor/admin portals and lesson media bucket', () => {
    process.env.DISCAVA_TEST_STAGE_INFRA_INSTRUCTOR_PORTAL_DOMAIN_NAMES =
      'instruct.example.com';
    process.env.DISCAVA_TEST_STAGE_INFRA_ADMIN_PORTAL_CERTIFICATE_ARN =
      'arn:aws:acm:us-east-1:123456789012:certificate/def';
    process.env.DISCAVA_TEST_STAGE_INFRA_LESSON_MEDIA_DOMAIN_NAMES =
      'media.example.com';

    expect(applyEnvOverrides(STAGE, {})).toEqual({
      infra: {
        instructorPortal: { domainNames: ['instruct.example.com'] },
        adminPortal: {
          certificateArn: 'arn:aws:acm:us-east-1:123456789012:certificate/def',
        },
        lessonMedia: { domainNames: ['media.example.com'] },
      },
    });
  });
});
