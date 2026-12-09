/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { PendingButton } from '@discava/common-shadcn/components/pending-button';
import { Spinner } from '@discava/common-shadcn/components/ui/spinner';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@discava/common-shadcn/components/ui/tabs';
import { usePageTitle } from '@discava/common-shadcn/hooks/use-page-title';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import type { IMyEnrolment } from '@discava/core-api';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { useCoreApi } from '../../api';
import { CertificateActions } from '../../components/certificate-actions';
import { CourseProgressCard } from '../../components/course-progress-card';
import { PageBreadcrumbs } from '../../components/page-breadcrumbs';
import { PageContainer } from '../../components/page-container';
import { requireSignIn } from '../../lib/require-sign-in';

// The student's courses, in progress and completed, as on Coursera's
// /my-learning: each with its progress and what's next.
export const Route = createFileRoute('/my-learning/')({
  beforeLoad: requireSignIn,
  // The open tab lives in the address, so Back from a completed course
  // returns to the Completed tab.
  validateSearch: (search: Record<string, unknown>): { tab?: 'completed' } =>
    search.tab === 'completed' ? { tab: 'completed' } : {},
  component: MyLearning,
});

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed px-6 py-12 text-center text-sm text-muted-foreground">
      {children}
    </div>
  );
}

// Cards shown so far, with a course that a later page repeats (its activity
// moved it between pages) dropped.
const dedupe = (courses: IMyEnrolment[]) => {
  const seen = new Set<string>();
  return courses.filter((course) => {
    if (seen.has(course.courseId)) {
      return false;
    }
    seen.add(course.courseId);
    return true;
  });
};

type EnrolmentsQuery = ReturnType<typeof useEnrolmentsQuery>;

// One infinite query per tab: a page of cards at a time, with exact counts.
function useEnrolmentsQuery(status: 'active' | 'completed', enabled: boolean) {
  const trpc = useCoreApi();
  return useInfiniteQuery(
    trpc.course.myEnrolments.infiniteQueryOptions(
      { status },
      {
        enabled,
        getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
      },
    ),
  );
}

function ShowMore({
  query,
  onShowMore,
}: {
  query: EnrolmentsQuery;
  onShowMore: () => void;
}) {
  return (
    <>
      {query.isFetchNextPageError ? (
        <ErrorAlert
          type="error"
          header="Couldn't load more courses"
          onRetry={() => query.fetchNextPage()}
        >
          {apiErrorMessage(query.error)}
        </ErrorAlert>
      ) : null}
      {query.hasNextPage && !query.isFetchNextPageError ? (
        <PendingButton
          type="button"
          variant="outline"
          className="w-full sm:mx-auto sm:block sm:w-auto"
          pending={query.isFetchingNextPage}
          pendingLabel="Loading…"
          onClick={onShowMore}
        >
          Show more
        </PendingButton>
      ) : null}
    </>
  );
}

function TabBody({
  query,
  empty,
  renderCard,
}: {
  query: EnrolmentsQuery;
  empty: React.ReactNode;
  renderCard: (course: IMyEnrolment) => React.ReactNode;
}) {
  // The cards that arrive after Show more start at this index; focus moves to
  // the first of them once they are in, since the button may go with the last
  // page.
  const grid = useRef<HTMLDivElement>(null);
  const firstNew = useRef<number | undefined>(undefined);
  const loaded = query.data?.pages.flatMap((page) => page.items).length ?? 0;
  useEffect(() => {
    if (firstNew.current === undefined || query.isFetchingNextPage) return;
    const target = grid.current?.children[firstNew.current];
    firstNew.current = undefined;
    target
      ?.querySelector<HTMLElement>('a, button')
      ?.focus({ preventScroll: false });
  }, [loaded, query.isFetchingNextPage]);

  if (query.isPending) {
    return (
      <div
        role="status"
        className="flex items-center justify-center gap-3 py-16 text-muted-foreground"
      >
        <Spinner />
        <span>Loading…</span>
      </div>
    );
  }
  if (query.isError && !query.data) {
    return (
      <ErrorAlert
        type="error"
        header="Couldn't load your courses"
        onRetry={() => query.refetch()}
      >
        {apiErrorMessage(query.error)}
      </ErrorAlert>
    );
  }
  const courses = dedupe(query.data?.pages.flatMap((page) => page.items) ?? []);
  if (courses.length === 0 && !query.hasNextPage) {
    return <Empty>{empty}</Empty>;
  }
  return (
    <div className="space-y-6">
      <div ref={grid} className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {courses.map(renderCard)}
      </div>
      <ShowMore
        query={query}
        onShowMore={() => {
          firstNew.current = courses.length;
          void query.fetchNextPage();
        }}
      />
    </div>
  );
}

function MyLearning() {
  usePageTitle('My Learning');
  const trpc = useCoreApi();
  const navigate = useNavigate({ from: Route.fullPath });
  const tab = Route.useSearch().tab ?? 'in-progress';
  // The Completed tab's first page loads when it is first opened.
  const activeQuery = useEnrolmentsQuery('active', true);
  const completedQuery = useEnrolmentsQuery('completed', tab === 'completed');
  // Counts are exact before every card is loaded: the latest page of
  // either tab has both.
  // The Completed query keeps its cached pages while disabled, so take the
  // counts from whichever query was updated last.
  const latest = (query: EnrolmentsQuery) =>
    query.data?.pages[query.data.pages.length - 1]?.counts;
  const counts =
    completedQuery.dataUpdatedAt > activeQuery.dataUpdatedAt
      ? latest(completedQuery)
      : latest(activeQuery);
  // A failed read just means no Certificate controls: the rest of the page
  // doesn't depend on it.
  const certificatesQuery = useQuery(
    trpc.certificate.myCertificates.queryOptions(),
  );
  const certificatesByCourse = new Map(
    (certificatesQuery.data ?? []).map((c) => [c.courseId, c]),
  );

  return (
    <PageContainer className="space-y-6">
      <PageBreadcrumbs crumbs={[{ label: 'My Learning' }]} />
      <h1 className="text-balance text-2xl font-bold tracking-tight sm:text-3xl">
        My Learning
      </h1>
      {activeQuery.isPending ? (
        <div
          role="status"
          className="flex items-center justify-center gap-3 py-16 text-muted-foreground"
        >
          <Spinner />
          <span>Loading…</span>
        </div>
      ) : activeQuery.isError && !activeQuery.data ? (
        <ErrorAlert
          type="error"
          header="Couldn't load your courses"
          onRetry={() => activeQuery.refetch()}
        >
          {apiErrorMessage(activeQuery.error)}
        </ErrorAlert>
      ) : (
        <Tabs
          value={tab}
          onValueChange={(value) =>
            void navigate({
              search: value === 'completed' ? { tab: 'completed' } : {},
            })
          }
        >
          <TabsList>
            <TabsTrigger value="in-progress">
              In progress ({counts?.active ?? 0})
            </TabsTrigger>
            <TabsTrigger value="completed">
              Completed ({counts?.completed ?? 0})
            </TabsTrigger>
          </TabsList>
          <TabsContent value="in-progress" className="pt-4">
            <TabBody
              query={activeQuery}
              empty={
                <>
                  No courses in progress.{' '}
                  <Link
                    to="/courses"
                    search={{}}
                    className="font-medium text-foreground underline"
                  >
                    Find one to start
                  </Link>
                  .
                </>
              }
              renderCard={(course) => (
                <CourseProgressCard
                  key={course.courseId}
                  course={course}
                  headingLevel="h2"
                />
              )}
            />
          </TabsContent>
          <TabsContent value="completed" className="pt-4">
            <TabBody
              query={completedQuery}
              empty="Courses you complete show up here."
              renderCard={(course) => {
                const certificate = certificatesByCourse.get(course.courseId);
                return (
                  <div key={course.courseId} className="flex flex-col gap-3">
                    <CourseProgressCard
                      course={course}
                      className="flex-1"
                      headingLevel="h2"
                    />
                    {certificate ? (
                      <CertificateActions
                        courseId={course.courseId}
                        certificateId={certificate.certificateId}
                        courseTitle={certificate.courseTitle}
                        completedAt={certificate.completedAt}
                        revokedAt={certificate.revokedAt}
                        revocationReason={certificate.revocationReason}
                      />
                    ) : null}
                  </div>
                );
              }}
            />
          </TabsContent>
        </Tabs>
      )}
    </PageContainer>
  );
}
