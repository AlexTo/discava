/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { createFileRoute } from '@tanstack/react-router';
import { CourseReviewScreen } from './-components/course-review-screen';

export const Route = createFileRoute('/courses/$courseId')({
  component: CourseReviewScreen,
});
