/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import type { StagesConfig } from './stages.types.js';

// Custom domains and their ACM certificates are account-specific, so they
// aren't committed here. Set them as <STAGE>_INFRA_<COMPONENT>_<FIELD> env vars
// instead (see env-overrides.ts); deploy.yml forwards any such variable set
// on the stage's GitHub environment, and scripts/setup-stage.sh prompts for
// them and sets them there. For discava-development, each component
// takes a DISCAVA_DEVELOPMENT_INFRA_<COMPONENT>_CERTIFICATE_ARN plus:
//
//   APIs (API Gateway; certificate in the stage's region), one domain each,
//   each with a certificate of its own naming exactly that domain -- not a
//   wildcard or one shared with another API, or browsers can reuse one
//   connection for several APIs and get 403s from the wrong one (#224):
//     DISCAVA_DEVELOPMENT_INFRA_CORE_API_DOMAIN_NAME            api.example.com
//     DISCAVA_DEVELOPMENT_INFRA_INSTRUCTOR_API_DOMAIN_NAME      instructor-api.example.com
//     DISCAVA_DEVELOPMENT_INFRA_ADMIN_API_DOMAIN_NAME           admin-api.example.com
//     DISCAVA_DEVELOPMENT_INFRA_PAYMENTS_DOMAIN_NAME            payments.example.com   (the Stripe webhook API)
//
//   CloudFront (certificate in us-east-1), comma-separated domains:
//     DISCAVA_DEVELOPMENT_INFRA_STUDENT_PORTAL_DOMAIN_NAMES     example.com,www.example.com
//     DISCAVA_DEVELOPMENT_INFRA_INSTRUCTOR_PORTAL_DOMAIN_NAMES  instructor.example.com
//     DISCAVA_DEVELOPMENT_INFRA_ADMIN_PORTAL_DOMAIN_NAMES       admin.example.com
//     DISCAVA_DEVELOPMENT_INFRA_LESSON_MEDIA_DOMAIN_NAMES       lesson-media.example.com
//     DISCAVA_DEVELOPMENT_INFRA_PUBLIC_MEDIA_DOMAIN_NAMES       media.example.com
//
// A domain is only applied when its certificate ARN is also set. Portal
// domains are picked up automatically as API CORS origins and Cognito
// callback/logout URLs. DNS records pointing each domain at its API Gateway /
// CloudFront target aren't managed by the stack and need creating separately.
//
// Notification emails go out through SES. The sender address and the verified
// SES identity (a domain or an address) it belongs to are account-specific too:
//     DISCAVA_DEVELOPMENT_INFRA_NOTIFICATIONS_FROM_ADDRESS      notifications@example.com
//     DISCAVA_DEVELOPMENT_INFRA_NOTIFICATIONS_SES_IDENTITY      example.com
// With neither set, no email is sent and each one is recorded as skipped.
//
// HLS video playback additionally needs a shared parent domain for signed
// cookies, independent of the certificate/domainNames above:
//     DISCAVA_DEVELOPMENT_INFRA_LESSON_MEDIA_COOKIE_DOMAIN      example.com
export default {
  projects: {
    'packages/infra': {
      stages: {
        // No credentials/region set yet — deploys use your active AWS CLI
        // credentials and CDK_DEFAULT_REGION until these are configured.
        'discava-development': {
          // A short hold so a tester sees earnings become payable in days.
          payouts: {
            platformFeeBasisPoints: 2000,
            holdDays: 1,
            minimumPayoutMinor: 1000,
          },
          // A tester's course can pick three caption languages, which keeps
          // the Amazon Translate bill of a trial small.
          captionTranslation: { maxLanguagesPerCourse: 3 },
          // Review is on, so a trial runs the production flow. Set
          // DISCAVA_DEVELOPMENT_COURSE_REVIEW_REQUIRED=false to turn it off.
          courseReview: { required: true },
          // With WAF off, these limits are what bound the cost of a flood of
          // requests. Sized for a handful of testers:
          // - API Gateway throttles each method (one per procedure)
          //   separately, so an API's ceiling is its rate limit times its
          //   method count, and grows with every procedure added. Anonymous
          //   callers reach only core-api's public methods, at the public rate.
          //   Suggestions have their own throttle because they fire on every
          //   typing pause.
          // - Reserved concurrency caps how many requests each function
          //   runs at once. core-api serves most operations from one router
          //   function, and a page fires several queries at once, so not
          //   lower than 10.
          // - The table's maximum throughput caps DynamoDB.
          // - Self sign-up is off, so a bot can't create an account to reach
          //   the signed-in methods; add testers in the Cognito console.
          infra: {
            identity: {
              enableWaf: false,
              enableMfa: false,
              enableDeletionProtection: false,
              retainOnDelete: false,
              enableSelfSignUp: false,
            },
            coreApi: {
              enableWaf: false,
              enableKmsEncryption: false,
              retainOnDelete: false,
              throttleRateLimit: 2,
              throttleBurstLimit: 5,
              publicThrottleRateLimit: 1,
              publicThrottleBurstLimit: 3,
              publicSuggestThrottleRateLimit: 5,
              publicSuggestThrottleBurstLimit: 10,
              reservedConcurrency: 10,
              timeoutSeconds: 10,
              logLevel: 'WARN',
              enableTracing: false,
            },
            instructorApi: {
              enableWaf: false,
              enableKmsEncryption: false,
              retainOnDelete: false,
              throttleRateLimit: 2,
              throttleBurstLimit: 5,
              reservedConcurrency: 10,
              logLevel: 'WARN',
              enableTracing: false,
            },
            adminApi: {
              enableWaf: false,
              enableKmsEncryption: false,
              retainOnDelete: false,
              throttleRateLimit: 2,
              throttleBurstLimit: 5,
              reservedConcurrency: 10,
              logLevel: 'WARN',
              enableTracing: false,
            },
            payments: {
              enableWaf: false,
              enableKmsEncryption: false,
              retainOnDelete: false,
              throttleRateLimit: 2,
              throttleBurstLimit: 5,
              reservedConcurrency: 10,
              logLevel: 'WARN',
              enableTracing: false,
            },
            coreTable: {
              enableKmsEncryption: false,
              enableDeletionProtection: false,
              retainOnDelete: false,
              maxReadRequestUnits: 100,
              maxWriteRequestUnits: 50,
            },
            streamRouter: { enableKmsEncryption: false },
            studentPortal: {
              enableWaf: false,
              enableKmsEncryption: false,
              allowSearchEngineIndexing: false,
              pageRendererReservedConcurrency: 5,
            },
            instructorPortal: { enableWaf: false, enableKmsEncryption: false },
            adminPortal: { enableWaf: false, enableKmsEncryption: false },
            lessonMedia: {
              enableWaf: false,
              enableKmsEncryption: false,
              retainOnDelete: false,
            },
            publicMedia: {
              enableWaf: false,
              enableKmsEncryption: false,
              retainOnDelete: false,
            },
            // Scales to zero between testers using it: no cost while idle,
            // a 2-5 minute cold start on the first search after a quiet spell.
            search: {
              enableKmsEncryption: false,
              minIndexingCapacityInOcu: 0,
              minSearchCapacityInOcu: 0,
              maxIndexingCapacityInOcu: 2,
              maxSearchCapacityInOcu: 2,
              retainOnDelete: false,
            },
          },
        },
        'discava-production': {
          // 20% platform fee, earnings held 14 days (the refund window) and
          // payouts of at least 10.00 in the currency's major unit.
          payouts: {
            platformFeeBasisPoints: 2000,
            holdDays: 14,
            minimumPayoutMinor: 1000,
          },
          // The defaults: translation on, up to nine languages a course.
          captionTranslation: { enabled: true, maxLanguagesPerCourse: 9 },
          // Every course is reviewed by an administrator before learners see it.
          courseReview: { required: true },
          // Limits with room for real traffic, still well short of AWS's
          // defaults (10,000 requests/s, unbounded concurrency and
          // throughput). Throttles apply to each method separately, so an
          // API's ceiling is its rate limit times its method count. Raise
          // them as usage grows. Suggestions have their own throttle because
          // they fire on every typing pause.
          infra: {
            identity: {
              enableWaf: true,
              enableMfa: true,
              enableDeletionProtection: true,
              retainOnDelete: true,
              enableSelfSignUp: true,
            },
            coreApi: {
              enableWaf: true,
              enableKmsEncryption: true,
              enableKeyRotation: true,
              retainOnDelete: true,
              throttleRateLimit: 50,
              throttleBurstLimit: 100,
              publicThrottleRateLimit: 20,
              publicThrottleBurstLimit: 40,
              publicSuggestThrottleRateLimit: 100,
              publicSuggestThrottleBurstLimit: 200,
              // 300 per 5 minutes is about one request a second sustained;
              // a course page is about 5 calls. Count only at first: check
              // the per-IP peaks in the WAF metrics (shared campus and
              // office IPs), then set the numbers and switch to 'block'.
              publicRateLimitPerIp: 300,
              publicSuggestRateLimitPerIp: 600,
              rateLimitMode: 'count',
              reservedConcurrency: 50,
              timeoutSeconds: 10,
              logLevel: 'INFO',
              enableTracing: true,
            },
            instructorApi: {
              enableWaf: true,
              enableKmsEncryption: true,
              enableKeyRotation: true,
              retainOnDelete: true,
              throttleRateLimit: 20,
              throttleBurstLimit: 50,
              reservedConcurrency: 25,
              logLevel: 'INFO',
              enableTracing: true,
            },
            adminApi: {
              enableWaf: true,
              enableKmsEncryption: true,
              enableKeyRotation: true,
              retainOnDelete: true,
              throttleRateLimit: 10,
              throttleBurstLimit: 20,
              reservedConcurrency: 10,
              logLevel: 'INFO',
              enableTracing: true,
            },
            coreTable: {
              enableKmsEncryption: true,
              enableKeyRotation: true,
              enableDeletionProtection: true,
              retainOnDelete: true,
              maxReadRequestUnits: 4000,
              maxWriteRequestUnits: 2000,
            },
            studentPortal: {
              enableWaf: true,
              enableKmsEncryption: true,
              enableKeyRotation: true,
              allowSearchEngineIndexing: true,
            },
            instructorPortal: {
              enableWaf: true,
              enableKmsEncryption: true,
              enableKeyRotation: true,
            },
            adminPortal: {
              enableWaf: true,
              enableKmsEncryption: true,
              enableKeyRotation: true,
            },
            lessonMedia: {
              enableWaf: true,
              enableKmsEncryption: true,
              enableKeyRotation: true,
              retainOnDelete: true,
            },
            publicMedia: {
              enableWaf: true,
              enableKmsEncryption: true,
              enableKeyRotation: true,
              retainOnDelete: true,
            },
            // Scales to zero like development: no cost while idle. The
            // first search after a quiet spell waits 2-5 minutes for the wake
            // (#1280), which the portals cover by retrying with a "starting
            // up" message.
            search: {
              enableKmsEncryption: true,
              enableKeyRotation: true,
              minIndexingCapacityInOcu: 0,
              minSearchCapacityInOcu: 0,
              maxIndexingCapacityInOcu: 8,
              maxSearchCapacityInOcu: 8,
              retainOnDelete: true,
            },
          },
        },
      },
    },
  },
  shared: {
    stages: {
      // Example: shared sandbox stage available to all projects
      // 'sandbox': {
      //   credentials: { type: 'profile', profile: 'sandbox-profile' },
      //   region: 'us-east-1',
      // },
    },
  },
} as const satisfies StagesConfig;
