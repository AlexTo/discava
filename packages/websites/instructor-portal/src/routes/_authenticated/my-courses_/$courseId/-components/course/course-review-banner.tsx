/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AlertDescription,
  AlertTitle,
  Alert as ShadcnAlert,
} from '@discava/common-shadcn/components/ui/alert';
import { Info } from 'lucide-react';

type LatestDecision = {
  type: 'approved' | 'changes_requested' | 'taken_down' | 'restored';
  at: string;
  byName: string;
  message?: string;
};

// What an administrator told the instructor: the feedback of a request for
// changes, until the course is submitted again, or the reason of a takedown,
// while it is down. The message is plain text with its line breaks kept.
export function CourseReviewBanner({
  state,
  latestDecision,
}: {
  state: 'draft' | 'in_review' | 'published' | 'taken_down' | 'archived';
  latestDecision?: LatestDecision;
}) {
  if (!latestDecision) {
    return null;
  }
  const changes =
    latestDecision.type === 'changes_requested' && state !== 'in_review';
  const takenDown =
    latestDecision.type === 'taken_down' && state === 'taken_down';
  if (!changes && !takenDown) {
    return null;
  }
  return (
    <ShadcnAlert role="status" data-testid="course-review-banner">
      <Info className="shrink-0" />
      {/* The shared title is clamped to one line, which cuts off the date at
          375px; the whole sentence wraps instead. */}
      <AlertTitle className="line-clamp-none [overflow-wrap:anywhere]">
        {changes ? 'Changes requested' : 'This course was taken down'} by{' '}
        {latestDecision.byName} on{' '}
        {new Date(latestDecision.at).toLocaleDateString(undefined, {
          dateStyle: 'medium',
        })}
      </AlertTitle>
      {latestDecision.message && (
        <AlertDescription>
          {/* Up to 5,000 characters: scrolls inside the banner, reachable by keyboard. */}
          <p
            tabIndex={0}
            aria-label={changes ? 'Feedback' : 'Reason'}
            className="max-h-60 overflow-y-auto whitespace-pre-line [overflow-wrap:anywhere]"
          >
            {latestDecision.message}
          </p>
        </AlertDescription>
      )}
    </ShadcnAlert>
  );
}
