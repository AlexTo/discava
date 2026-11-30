/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import {
  Alert,
  AlertDescription,
} from '@discava/common-shadcn/components/ui/alert';

// Shown at the top of every course page an administrator reads to review the
// course (course.view's `viewer: 'reviewer'`).
export function ReviewerBanner() {
  return (
    <Alert role="status">
      <AlertDescription className="font-medium text-foreground">
        You're reviewing this course as an administrator. Nothing you do here is
        saved.
      </AlertDescription>
    </Alert>
  );
}
