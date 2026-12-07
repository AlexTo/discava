/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { Button } from '@discava/common-shadcn/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@discava/common-shadcn/components/ui/card';
import { usePageTitle } from '@discava/common-shadcn/hooks/use-page-title';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useAdminApi } from '../api';

export const Route = createFileRoute('/')({
  component: AdminHome,
});

const MINUTE = 60_000;
const DURATIONS: [string, number][] = [
  ['day', 24 * 60 * MINUTE],
  ['hour', 60 * MINUTE],
  ['minute', MINUTE],
];

// "3 days", "1 hour", or "less than a minute".
const durationInWords = (since: string, now = Date.now()): string => {
  const elapsed = now - new Date(since).getTime();
  for (const [unit, size] of DURATIONS) {
    if (elapsed >= size) {
      const count = Math.floor(elapsed / size);
      return `${count} ${unit}${count === 1 ? '' : 's'}`;
    }
  }
  return 'less than a minute';
};

const areaId = (to: string) => `area${to.replace(/\//g, '-')}`;

function AdminHome() {
  usePageTitle('Home');
  const trpc = useAdminApi();
  const categories = useQuery(trpc.category.list.queryOptions());

  const queue = useQuery(trpc.course.queueSummary.queryOptions());

  // A figure shows once its query has answered; a failed one shows none.
  const activeCategories = categories.data?.filter(
    (category) => category.status === 'active',
  ).length;

  const areas = [
    {
      to: '/categories',
      title: 'Categories',
      description: 'Add, rename and archive the categories courses sit in.',
      figure:
        activeCategories === undefined
          ? undefined
          : `${activeCategories} active ${activeCategories === 1 ? 'category' : 'categories'}`,
    },
    {
      to: '/reviews',
      title: 'Reviews',
      description: 'Read course reviews and remove ones that break the rules.',
      // No admin-api procedure totals the reviews, so no figure.
      figure: undefined,
    },
    {
      to: '/certificates',
      title: 'Certificates',
      description: 'Look up a certificate to revoke or restore it.',
      figure: undefined,
    },
    {
      to: '/payments',
      title: 'Payments',
      description: 'Connect the Stripe account students pay into.',
      figure: undefined,
    },
    {
      to: '/settings/branding',
      title: 'Branding',
      description: "Set the platform's name, logo, icon and colour.",
      figure: undefined,
    },
    {
      to: '/settings/notifications',
      title: 'Notification settings',
      description: 'Choose which notifications also reach you by email.',
      figure: undefined,
    },
  ];

  return (
    <section className="max-w-3xl space-y-6">
      <h1 className="text-balance text-2xl font-bold tracking-tight">Admin</h1>
      <p className="text-sm text-muted-foreground">
        Manage the catalogue and moderate what learners post.
      </p>
      <Card>
        <CardHeader>
          <CardTitle>Course review</CardTitle>
          {queue.data ? (
            <CardDescription>
              {queue.data.waiting === 0 || !queue.data.oldestSubmittedAt
                ? 'No courses are waiting for review.'
                : `${queue.data.waiting} ${queue.data.waiting === 1 ? 'course' : 'courses'} waiting for review. The oldest has waited ${durationInWords(queue.data.oldestSubmittedAt)}.`}
            </CardDescription>
          ) : null}
        </CardHeader>
        <CardContent>
          {queue.isError ? (
            <ErrorAlert
              type="error"
              header="Couldn't load the review queue"
              onRetry={() => queue.refetch()}
            >
              {apiErrorMessage(queue.error)}
            </ErrorAlert>
          ) : (
            <Button asChild variant="outline">
              <Link to="/courses" search={{ state: 'in_review' }}>
                Review courses
              </Link>
            </Button>
          )}
        </CardContent>
      </Card>
      <ul className="grid gap-4 sm:grid-cols-2">
        {areas.map((area) => (
          <li key={area.to}>
            <Link
              to={area.to}
              className="block h-full"
              aria-labelledby={`${areaId(area.to)}-title`}
              aria-describedby={`${areaId(area.to)}-description`}
            >
              <Card className="h-full transition-colors hover:bg-accent">
                <CardHeader>
                  <CardTitle id={`${areaId(area.to)}-title`}>
                    {area.title}
                  </CardTitle>
                  <CardDescription id={`${areaId(area.to)}-description`}>
                    {area.description}
                  </CardDescription>
                  {area.figure ? (
                    <p className="pt-2 text-sm font-medium">{area.figure}</p>
                  ) : null}
                </CardHeader>
              </Card>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
