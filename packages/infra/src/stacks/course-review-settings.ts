/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import type { CourseReviewSettings } from '@discava/common-infra-config';

/**
 * The `courseReview.Settings` value for a stage: review required unless the
 * stage's config says otherwise.
 */
export const courseReviewSetting = (
  config: CourseReviewSettings | undefined,
) => ({
  required: config?.required ?? true,
});
