/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { LoadingState } from '@discava/common-shadcn/components/loading-state';
import { PendingButton } from '@discava/common-shadcn/components/pending-button';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useInstructorApi } from '../../../../api';
import { formatDate, formatMoney } from './money';
import type { Period } from './period';

/** The orders behind one course's row, 50 at a time, with no buyer shown. */
export function CourseLines({
  courseId,
  courseTitle,
  period,
}: {
  courseId: string;
  courseTitle: string;
  period: Period;
}) {
  const trpc = useInstructorApi();
  const query = useInfiniteQuery(
    trpc.earnings.lines.infiniteQueryOptions(
      { courseId, ...period },
      {
        getNextPageParam: (lastPage) => lastPage.nextCursor,
      },
    ),
  );
  const lines = query.data?.pages.flatMap((page) => page.lines) ?? [];

  if (query.isPending) {
    return <LoadingState label="Loading orders…" />;
  }
  if (query.isError && !query.isFetchNextPageError) {
    return (
      <ErrorAlert
        type="error"
        header="Couldn't load the orders"
        onRetry={() => void query.refetch()}
      >
        {apiErrorMessage(query.error)}
      </ErrorAlert>
    );
  }
  return (
    <div className="space-y-3">
      <div
        role="region"
        tabIndex={0}
        aria-label={`Orders for ${courseTitle}`}
        className="overflow-x-auto rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <table aria-label="Orders" className="w-full text-left text-sm">
          <thead className="border-b text-muted-foreground">
            <tr>
              <th className="px-2 py-2 font-medium">Date</th>
              <th className="px-2 py-2 font-medium">Order reference</th>
              <th className="px-2 py-2 font-medium">Type</th>
              <th className="px-2 py-2 text-right font-medium">Gross</th>
              <th className="px-2 py-2 text-right font-medium">Discount</th>
              <th className="px-2 py-2 text-right font-medium">Refund</th>
              <th className="px-2 py-2 text-right font-medium">Fee</th>
              <th className="px-2 py-2 text-right font-medium">Net</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.entryId} className="border-b last:border-0">
                <td className="whitespace-nowrap px-2 py-2">
                  {formatDate(line.occurredAt)}
                </td>
                <td className="px-2 py-2 font-mono text-xs">{line.orderId}</td>
                <td className="px-2 py-2">
                  {line.kind === 'sale' ? 'Sale' : 'Refund'}
                </td>
                <td className="px-2 py-2 text-right tabular-nums whitespace-nowrap">
                  {formatMoney(line.grossMinor, line.currency)}
                </td>
                <td className="px-2 py-2 text-right tabular-nums whitespace-nowrap">
                  {formatMoney(line.discountMinor, line.currency)}
                </td>
                <td className="px-2 py-2 text-right tabular-nums whitespace-nowrap">
                  {formatMoney(line.refundMinor, line.currency)}
                </td>
                <td className="px-2 py-2 text-right tabular-nums whitespace-nowrap">
                  {formatMoney(line.feeMinor, line.currency)}
                </td>
                <td className="px-2 py-2 text-right tabular-nums whitespace-nowrap">
                  {formatMoney(line.netMinor, line.currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {query.isFetchNextPageError ? (
        <ErrorAlert
          type="error"
          header="Couldn't load more orders"
          onRetry={() => void query.fetchNextPage()}
        >
          {apiErrorMessage(query.error)}
        </ErrorAlert>
      ) : null}
      {query.hasNextPage && !query.isFetchNextPageError ? (
        <PendingButton
          type="button"
          variant="outline"
          size="sm"
          pending={query.isFetchingNextPage}
          pendingLabel="Loading…"
          onClick={() => query.fetchNextPage()}
        >
          Load more
        </PendingButton>
      ) : null}
    </div>
  );
}
