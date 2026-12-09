/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { PendingButton } from '@discava/common-shadcn/components/pending-button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@discava/common-shadcn/components/ui/card';
import { Skeleton } from '@discava/common-shadcn/components/ui/skeleton';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Check, Circle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useCoreApi } from '../../../../api';
import {
  CertificateActions,
  revokedText,
} from '../../../../components/certificate-actions';

// How often, and for how long, to look again for a certificate that is
// being issued.
const PREPARING_REFETCH_MS = 5_000;
const PREPARING_GIVE_UP_MS = 60_000;

const QUIZ_STATE_TEXT = {
  passed: 'Passed',
  'not-attempted': 'Not attempted',
  'not-passed': 'Not passed yet',
  'no-attempts-left':
    'Not passed, no attempts left. Ask your instructor for another attempt.',
} as const;

const UPLOAD_STATE_TEXT = {
  met: 'Done',
  'not-submitted': 'Not submitted',
  'awaiting-grade': 'Waiting to be graded',
  'resubmission-requested': 'Resubmission requested',
} as const;

const requirementLabel = (requirement: {
  kind: string;
  minScorePercent?: number;
}) =>
  requirement.kind === 'complete-items'
    ? 'Complete every item'
    : requirement.kind === 'pass-quizzes'
      ? 'Pass every quiz'
      : `Graded assignments returned with at least ${requirement.minScorePercent}%`;

// The state of one unmet item, in words.
const itemStateText = (
  requirement: { kind: string; minScorePercent?: number },
  item: { state: string; scorePercent?: number },
) =>
  requirement.kind === 'pass-quizzes'
    ? QUIZ_STATE_TEXT[item.state as keyof typeof QUIZ_STATE_TEXT]
    : item.state === 'below-score'
      ? `Returned with ${item.scorePercent ?? 0}%; ${requirement.minScorePercent}% needed`
      : UPLOAD_STATE_TEXT[item.state as keyof typeof UPLOAD_STATE_TEXT];

// What a student still needs for the course's certificate, and the
// certificate once they have it. Its own errors stay in the card, so the rest
// of the course home keeps working. Shows nothing when certificates are off.
export function CertificateRequirements({
  courseId,
  courseTitle,
  completedAt,
}: {
  courseId: string;
  courseTitle: string;
  completedAt?: string;
}) {
  const trpc = useCoreApi();
  const startedAt = useRef(Date.now());
  const query = useQuery(
    trpc.certificate.requirements.queryOptions(
      { courseId },
      {
        refetchInterval: ({ state }) =>
          state.data?.allMet &&
          !state.data.certificate &&
          Date.now() - startedAt.current < PREPARING_GIVE_UP_MS
            ? PREPARING_REFETCH_MS
            : false,
      },
    ),
  );

  // Once the polling window has passed without a certificate, say so and
  // offer a way to look again, rather than promising it for ever.
  const waiting = !!query.data?.allMet && !query.data.certificate;
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    if (!waiting || gaveUp) return;
    const left = Math.max(
      0,
      PREPARING_GIVE_UP_MS - (Date.now() - startedAt.current),
    );
    const timer = setTimeout(() => setGaveUp(true), left);
    return () => clearTimeout(timer);
  }, [waiting, gaveUp]);

  // The course home catches up on progress recalculation, which runs a few
  // seconds after the last completion and is what can meet "Complete every
  // item". When it lands with the course completed, look again, and give the
  // certificate its full time to be issued from then.
  const { refetch } = query;
  const seenCompletedAt = useRef(completedAt);
  useEffect(() => {
    if (completedAt === seenCompletedAt.current) {
      return;
    }
    seenCompletedAt.current = completedAt;
    startedAt.current = Date.now();
    void refetch();
  }, [completedAt, refetch]);

  if (query.data && !query.data.certificatesEnabled) {
    return null;
  }

  const data = query.data;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 className="text-lg font-semibold">Certificate</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {query.isPending ? (
          <div className="space-y-3" aria-busy="true">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-4 w-1/3" />
          </div>
        ) : query.isError || !data ? (
          <ErrorAlert
            type="error"
            header="Couldn't load your certificate requirements."
            onRetry={() => void query.refetch()}
          >
            {apiErrorMessage(query.error)}
          </ErrorAlert>
        ) : data.certificate?.status === 'revoked' &&
          data.certificate.revokedAt ? (
          <p className="text-sm text-muted-foreground">
            {revokedText(
              data.certificate.revokedAt,
              data.certificate.revocationReason,
            )}
          </p>
        ) : data.certificate ? (
          <div className="space-y-3">
            <p className="text-sm font-medium">You earned a certificate</p>
            <CertificateActions
              courseId={courseId}
              certificateId={data.certificate.certificateId}
              courseTitle={courseTitle}
              completedAt={completedAt ?? ''}
            />
          </div>
        ) : data.allMet && gaveUp ? (
          <div className="space-y-3 text-sm" role="status">
            <p className="text-muted-foreground">
              Your certificate is taking longer than expected. It will appear
              here once it is ready.
            </p>
            <PendingButton
              type="button"
              variant="outline"
              size="sm"
              pending={query.isFetching}
              pendingLabel="Checking…"
              onClick={() => {
                startedAt.current = Date.now();
                void query.refetch();
              }}
            >
              Check again
            </PendingButton>
          </div>
        ) : data.allMet ? (
          <p className="text-sm text-muted-foreground" role="status">
            Your certificate is being prepared.
          </p>
        ) : (
          <ul className="space-y-3 text-sm">
            {data.requirements.map((requirement) => (
              <li key={requirement.kind} className="space-y-2">
                <p className="flex items-center gap-2">
                  {requirement.met ? (
                    <Check
                      className="size-4 shrink-0 text-emerald-600"
                      aria-label="Met"
                    />
                  ) : (
                    <Circle
                      className="size-4 shrink-0 text-muted-foreground"
                      aria-label="Not met"
                    />
                  )}
                  <span>
                    {requirementLabel(requirement)}: {requirement.done} of{' '}
                    {requirement.total}
                  </span>
                </p>
                {requirement.kind !== 'complete-items' && !requirement.met ? (
                  <ul className="ml-6 space-y-1">
                    {requirement.items
                      .filter(
                        (item) =>
                          item.state !== 'passed' && item.state !== 'met',
                      )
                      .map((item) => (
                        <li key={item.contentItemId}>
                          <Link
                            to="/learn/$courseId/lesson/$lessonId"
                            params={{ courseId, lessonId: item.lessonId }}
                            className="font-medium underline-offset-4 hover:underline"
                          >
                            {item.title}
                          </Link>
                          <span className="text-muted-foreground">
                            {' '}
                            · {itemStateText(requirement, item)}
                          </span>
                        </li>
                      ))}
                  </ul>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
