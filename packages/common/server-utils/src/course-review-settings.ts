/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { isLocalDev, LOCAL_COURSE_REVIEW } from './local-dev.js';
import { readSetting, settingEnvName } from './settings.js';

export interface CourseReviewSettings {
  /** Whether a course is submitted for review rather than published directly. */
  required: boolean;
}

const parseFlag = (name: string, raw: string): boolean => {
  if (raw !== 'true' && raw !== 'false') {
    throw new Error(`Invalid deploy-time setting ${name}`);
  }
  return raw === 'true';
};

/**
 * The stage's course review settings, from the `courseReview.Settings`
 * deploy-time setting. Under `LOCAL_DEV=true` there is none, so review is
 * required unless `DISCAVA_COURSE_REVIEW_SETTINGS_REQUIRED` is set (a
 * reviewer running `pnpm dev` with review off). Throws when the deployed
 * setting is missing or malformed.
 */
export const readCourseReviewSettings = (): CourseReviewSettings => {
  const name = settingEnvName('courseReview', 'Settings', 'required');
  if (isLocalDev()) {
    const raw = process.env[name];
    return raw === undefined || raw === ''
      ? { ...LOCAL_COURSE_REVIEW }
      : { required: parseFlag(name, raw) };
  }
  return {
    required: parseFlag(
      name,
      readSetting('courseReview', 'Settings', ['required']).required,
    ),
  };
};
