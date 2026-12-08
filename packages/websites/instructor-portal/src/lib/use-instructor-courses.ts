/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ListCoursesByInstructorOutputSchema } from '@discava/core-api';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useAuth } from 'react-oidc-context';
import type { z } from 'zod';
import { useCoreApi } from '../api';

const PAGE_SIZE = 100;

type ListedCourse = z.output<
  typeof ListCoursesByInstructorOutputSchema
>['items'][number];

interface InstructorCourses {
  items: ListedCourse[];
  isPending: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => Promise<unknown>;
}

// Every course the signed-in instructor teaches, most recently updated first.
// listByInstructor returns a page at a time, so this follows the cursor until
// it runs out; `isPending` stays true, and `items` partial, until the last
// page is in. A failed page stops the paging and surfaces as `isError`, with
// `refetch` retrying from the page that failed.
export const useInstructorCourses = (): InstructorCourses => {
  const instructorId = useAuth().user?.profile.sub;
  const trpc = useCoreApi();
  const query = useInfiniteQuery(
    trpc.course.listByInstructor.infiniteQueryOptions(
      { instructorId: instructorId ?? '', limit: PAGE_SIZE },
      {
        enabled: Boolean(instructorId),
        getNextPageParam: (lastPage) => lastPage.cursor ?? undefined,
      },
    ),
  );

  const { hasNextPage, isFetchingNextPage, isError, fetchNextPage } = query;
  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage && !isError) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, isError, fetchNextPage]);

  return {
    items: query.data?.pages.flatMap((page) => page.items) ?? [],
    isPending: !isError && (!instructorId || query.isPending || hasNextPage),
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
};
