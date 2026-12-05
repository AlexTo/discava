/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import { useQuery } from '@tanstack/react-query';
import { useInstructorApi } from '../../../../../../api';

type EventType =
  | 'submitted'
  | 'withdrawn'
  | 'approved'
  | 'changes_requested'
  | 'taken_down'
  | 'restored'
  | 'published';

// Exhaustive: a new event type is a type error here, not a blank row.
const eventLabels: Record<EventType, string> = {
  submitted: 'Submitted for review',
  withdrawn: 'Withdrawn from review',
  approved: 'Approved',
  changes_requested: 'Changes requested',
  taken_down: 'Taken down',
  restored: 'Restored',
  published: 'Published',
};

/**
 * The course's review history, newest first: who did what and when, with the
 * feedback or reason. Absent until the course has some.
 */
export function CourseReviewHistory({ courseId }: { courseId: string }) {
  const trpc = useInstructorApi();
  const query = useQuery(trpc.course.reviewHistory.queryOptions({ courseId }));

  if (query.isError) {
    return (
      <ErrorAlert
        type="error"
        header="Couldn't load the review history"
        onRetry={() => void query.refetch()}
      >
        {apiErrorMessage(query.error)}
      </ErrorAlert>
    );
  }
  const history = query.data?.history ?? [];
  if (history.length === 0) {
    return null;
  }
  return (
    <section aria-labelledby="review-history" className="space-y-3">
      <h2
        id="review-history"
        tabIndex={-1}
        className="scroll-mt-20 text-xl font-semibold"
      >
        Review history
      </h2>
      <ol className="space-y-3">
        {history.map((event) => (
          <li key={event.eventId} className="rounded-md border p-3 text-sm">
            <p className="[overflow-wrap:anywhere] font-medium">
              {eventLabels[event.type]}
              <span className="font-normal text-muted-foreground">
                {' '}
                by {event.actorName} on{' '}
                <time dateTime={event.occurredAt}>
                  {new Date(event.occurredAt).toLocaleString(undefined, {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </time>
              </span>
            </p>
            {event.message && (
              <p className="mt-1 whitespace-pre-line [overflow-wrap:anywhere]">
                {event.message}
              </p>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
