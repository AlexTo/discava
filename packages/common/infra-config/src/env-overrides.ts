/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import type { StageComponents, StageConfig } from './stages.types.js';

type FieldKind =
  | 'boolean'
  | 'string'
  | 'string[]'
  | 'number'
  | 'logLevel'
  | 'rateLimitMode';

const RATE_LIMIT_MODES = ['count', 'block'];
const LOG_LEVELS = ['DEBUG', 'INFO', 'WARN', 'ERROR'];

/**
 * Every env-var-overridable field, keyed by component then field name. The
 * type checks only the component keys, so add a line here by hand when a
 * component config type in stages.types.ts gains a field.
 *
 * `credentials` is deliberately not overridable: it decides which IAM
 * identity a deploy assumes, too sensitive for this mechanism.
 */
const COMPONENT_FIELDS: Record<
  keyof StageComponents,
  Record<string, FieldKind>
> = {
  identity: {
    enableWaf: 'boolean',
    enableMfa: 'boolean',
    enableDeletionProtection: 'boolean',
    retainOnDelete: 'boolean',
    enableSelfSignUp: 'boolean',
  },
  coreApi: {
    enableWaf: 'boolean',
    enableKmsEncryption: 'boolean',
    enableKeyRotation: 'boolean',
    domainName: 'string',
    certificateArn: 'string',
    retainOnDelete: 'boolean',
    throttleRateLimit: 'number',
    throttleBurstLimit: 'number',
    reservedConcurrency: 'number',
    timeoutSeconds: 'number',
    logLevel: 'logLevel',
    enableTracing: 'boolean',
    publicThrottleRateLimit: 'number',
    publicThrottleBurstLimit: 'number',
    publicSuggestThrottleRateLimit: 'number',
    publicSuggestThrottleBurstLimit: 'number',
    publicRateLimitPerIp: 'number',
    publicSuggestRateLimitPerIp: 'number',
    rateLimitMode: 'rateLimitMode',
  },
  instructorApi: {
    enableWaf: 'boolean',
    enableKmsEncryption: 'boolean',
    enableKeyRotation: 'boolean',
    domainName: 'string',
    certificateArn: 'string',
    retainOnDelete: 'boolean',
    throttleRateLimit: 'number',
    throttleBurstLimit: 'number',
    reservedConcurrency: 'number',
    timeoutSeconds: 'number',
    logLevel: 'logLevel',
    enableTracing: 'boolean',
  },
  adminApi: {
    enableWaf: 'boolean',
    enableKmsEncryption: 'boolean',
    enableKeyRotation: 'boolean',
    domainName: 'string',
    certificateArn: 'string',
    retainOnDelete: 'boolean',
    throttleRateLimit: 'number',
    throttleBurstLimit: 'number',
    reservedConcurrency: 'number',
    timeoutSeconds: 'number',
    logLevel: 'logLevel',
    enableTracing: 'boolean',
  },
  payments: {
    enableWaf: 'boolean',
    enableKmsEncryption: 'boolean',
    enableKeyRotation: 'boolean',
    domainName: 'string',
    certificateArn: 'string',
    retainOnDelete: 'boolean',
    throttleRateLimit: 'number',
    throttleBurstLimit: 'number',
    reservedConcurrency: 'number',
    timeoutSeconds: 'number',
    logLevel: 'logLevel',
    enableTracing: 'boolean',
  },
  coreTable: {
    enableKmsEncryption: 'boolean',
    enableKeyRotation: 'boolean',
    enableDeletionProtection: 'boolean',
    retainOnDelete: 'boolean',
    maxReadRequestUnits: 'number',
    maxWriteRequestUnits: 'number',
  },
  streamRouter: {
    enableKmsEncryption: 'boolean',
    enableKeyRotation: 'boolean',
  },
  studentPortal: {
    enableWaf: 'boolean',
    enableKmsEncryption: 'boolean',
    enableKeyRotation: 'boolean',
    domainNames: 'string[]',
    certificateArn: 'string',
    allowSearchEngineIndexing: 'boolean',
    linkedInOrganizationId: 'string',
    pageRendererReservedConcurrency: 'number',
  },
  instructorPortal: {
    enableWaf: 'boolean',
    enableKmsEncryption: 'boolean',
    enableKeyRotation: 'boolean',
    domainNames: 'string[]',
    certificateArn: 'string',
  },
  adminPortal: {
    enableWaf: 'boolean',
    enableKmsEncryption: 'boolean',
    enableKeyRotation: 'boolean',
    domainNames: 'string[]',
    certificateArn: 'string',
  },
  lessonMedia: {
    enableWaf: 'boolean',
    enableKmsEncryption: 'boolean',
    enableKeyRotation: 'boolean',
    retainOnDelete: 'boolean',
    domainNames: 'string[]',
    certificateArn: 'string',
    cookieDomain: 'string',
  },
  publicMedia: {
    enableWaf: 'boolean',
    enableKmsEncryption: 'boolean',
    enableKeyRotation: 'boolean',
    retainOnDelete: 'boolean',
    domainNames: 'string[]',
    certificateArn: 'string',
  },
  search: {
    enableKmsEncryption: 'boolean',
    enableKeyRotation: 'boolean',
    minIndexingCapacityInOcu: 'number',
    minSearchCapacityInOcu: 'number',
    maxIndexingCapacityInOcu: 'number',
    maxSearchCapacityInOcu: 'number',
    retainOnDelete: 'boolean',
  },
  notifications: {
    fromAddress: 'string',
    sesIdentity: 'string',
  },
};

// Stage-level settings that sit beside `infra`: <STAGE>_<SETTING>_<FIELD>.
const CAPTION_TRANSLATION_FIELDS: Record<string, FieldKind> = {
  enabled: 'boolean',
  maxLanguagesPerCourse: 'number',
};

const COURSE_REVIEW_FIELDS: Record<string, FieldKind> = {
  required: 'boolean',
  notifyEmails: 'string[]',
};

// Component settings live under `infra` in a stage's config, so their
// variables carry that segment too: <STAGE>_INFRA_<COMPONENT>_<FIELD>. It
// keeps them apart from any other kind of per-stage setting added beside
// `infra`.
const INFRA_SEGMENT = 'INFRA';

/**
 * Converts a stage name or camelCase identifier into the SCREAMING_SNAKE_CASE
 * segment used in override env var names, e.g. `'studentPortal'` ->
 * `'STUDENT_PORTAL'`, `'discava-development'` -> `'DISCAVA_DEVELOPMENT'`.
 */
function toEnvSegment(value: string): string {
  return value
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toUpperCase();
}

function parseEnvValue(
  raw: string,
  kind: FieldKind,
  envKey: string,
): boolean | string | string[] | number {
  switch (kind) {
    case 'boolean':
      if (raw !== 'true' && raw !== 'false') {
        throw new Error(
          `Invalid value for ${envKey}: expected "true" or "false", got "${raw}"`,
        );
      }
      return raw === 'true';
    case 'string':
      return raw;
    case 'string[]':
      return raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    case 'number': {
      // A whole, non-negative number: every numeric setting is a count or a
      // rate, so anything else is a typo that should fail the deploy.
      if (!/^\d+$/.test(raw.trim())) {
        throw new Error(
          `Invalid value for ${envKey}: expected a whole number, got "${raw}"`,
        );
      }
      return Number(raw.trim());
    }
    case 'logLevel':
      if (!LOG_LEVELS.includes(raw)) {
        throw new Error(
          `Invalid value for ${envKey}: expected one of ${LOG_LEVELS.join(', ')}, got "${raw}"`,
        );
      }
      return raw;
    case 'rateLimitMode':
      if (!RATE_LIMIT_MODES.includes(raw)) {
        throw new Error(
          `Invalid value for ${envKey}: expected one of ${RATE_LIMIT_MODES.join(', ')}, got "${raw}"`,
        );
      }
      return raw;
  }
}

/**
 * Overrides `base` with any matching `<STAGE>_INFRA_<COMPONENT>_<FIELD>` (or
 * `<STAGE>_REGION` / `<STAGE>_ACCOUNT`) environment variables, each segment
 * SCREAMING_SNAKE_CASE. Env overrides take priority over `base`.
 *
 * `@discava/infra`'s `synth` target (packages/infra/project.json) hashes
 * matching env vars into its cache key so a changed override busts the
 * cache -- its grep pattern lists stage names by hand and needs updating
 * alongside any new entry in stages.config.ts.
 */
export function applyEnvOverrides(
  stageName: string,
  base: StageConfig,
): StageConfig {
  const stageSegment = toEnvSegment(stageName);

  const region = process.env[`${stageSegment}_REGION`];
  const account = process.env[`${stageSegment}_ACCOUNT`];

  // A plain record, cast once at the end: TS can't narrow a write through a
  // `keyof StageComponents` index, since each component has its own type.
  const components: Record<
    string,
    Record<string, boolean | string | string[] | number>
  > = { ...base.infra };
  for (const [component, fields] of Object.entries(COMPONENT_FIELDS)) {
    const componentSegment = toEnvSegment(component);
    let overrides:
      | Record<string, boolean | string | string[] | number>
      | undefined;
    for (const [field, kind] of Object.entries(fields)) {
      const envKey = `${stageSegment}_${INFRA_SEGMENT}_${componentSegment}_${toEnvSegment(field)}`;
      const raw = process.env[envKey];
      if (raw === undefined) continue;
      overrides ??= {};
      overrides[field] = parseEnvValue(raw, kind, envKey);
    }
    if (overrides) {
      components[component] = { ...components[component], ...overrides };
    }
  }

  let captionTranslation: Record<string, boolean | number> | undefined;
  for (const [field, kind] of Object.entries(CAPTION_TRANSLATION_FIELDS)) {
    const envKey = `${stageSegment}_CAPTION_TRANSLATION_${toEnvSegment(field)}`;
    const raw = process.env[envKey];
    if (raw === undefined) continue;
    captionTranslation ??= {};
    captionTranslation[field] = parseEnvValue(raw, kind, envKey) as
      | boolean
      | number;
  }

  let courseReview: Record<string, boolean | string[]> | undefined;
  for (const [field, kind] of Object.entries(COURSE_REVIEW_FIELDS)) {
    const envKey = `${stageSegment}_COURSE_REVIEW_${toEnvSegment(field)}`;
    const raw = process.env[envKey];
    if (raw === undefined) continue;
    courseReview ??= {};
    courseReview[field] = parseEnvValue(raw, kind, envKey) as
      | boolean
      | string[];
  }

  return {
    ...base,
    ...(courseReview
      ? { courseReview: { ...base.courseReview, ...courseReview } }
      : {}),
    ...(captionTranslation
      ? {
          captionTranslation: {
            ...base.captionTranslation,
            ...captionTranslation,
          },
        }
      : {}),
    ...(region ? { region } : {}),
    ...(account ? { account } : {}),
    ...(Object.keys(components).length
      ? { infra: components as StageComponents }
      : {}),
  };
}
