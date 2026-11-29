/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readCourseReviewSettings } from './course-review-settings.js';

const NAME = 'DISCAVA_COURSE_REVIEW_SETTINGS_REQUIRED';

afterEach(() => {
  vi.unstubAllEnvs();
  delete process.env.LOCAL_DEV;
});

describe('readCourseReviewSettings', () => {
  it('requires review under LOCAL_DEV by default', () => {
    process.env.LOCAL_DEV = 'true';
    expect(readCourseReviewSettings()).toEqual({ required: true });
  });

  it('honours the variable under LOCAL_DEV when it is set', () => {
    process.env.LOCAL_DEV = 'true';
    vi.stubEnv(NAME, 'false');
    expect(readCourseReviewSettings()).toEqual({ required: false });
  });

  it('throws under LOCAL_DEV when the variable is not a boolean', () => {
    process.env.LOCAL_DEV = 'true';
    vi.stubEnv(NAME, 'off');
    expect(() => readCourseReviewSettings()).toThrow(
      `Invalid deploy-time setting ${NAME}`,
    );
  });

  it.each([
    ['true', true],
    ['false', false],
  ])('reads the deployed value %s', (raw, required) => {
    vi.stubEnv(NAME, raw);
    expect(readCourseReviewSettings()).toEqual({ required });
  });

  it('ignores the local default when deployed', () => {
    vi.stubEnv(NAME, 'false');
    expect(readCourseReviewSettings().required).toBe(false);
  });

  it('throws naming the variable when the setting is absent', () => {
    expect(() => readCourseReviewSettings()).toThrow(
      `Missing deploy-time setting ${NAME}`,
    );
  });

  it('throws when the value does not parse', () => {
    vi.stubEnv(NAME, 'yes');
    expect(() => readCourseReviewSettings()).toThrow(
      `Invalid deploy-time setting ${NAME}`,
    );
  });
});
