/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { PendingButton } from '@discava/common-shadcn/components/pending-button';
import { ResponsivePanel } from '@discava/common-shadcn/components/responsive-panel';
import { Button } from '@discava/common-shadcn/components/ui/button';
import { Spinner } from '@discava/common-shadcn/components/ui/spinner';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import {
  isColdStart,
  retryDelayQuery,
  retryQuery,
} from '@discava/common-web-utils/query-retry';
import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
} from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useCoreApi } from '../api';
import { useFocusNewItems } from '../hooks/use-focus-new-items';
import {
  type CatalogueFilters,
  catalogueFiltersToInput,
  countCatalogueFilters,
  hasCatalogueFilters,
  NO_FILTERS,
} from '../lib/catalogue-filters';
import { toDisplayCourse } from '../lib/course-display';
import { CatalogueFilterPanel } from './catalogue-filters';
import { CourseCard } from './course-card';

const PAGE_SIZE = 12;

/**
 * Courses matching a text query (or none, to browse) and the filters, with
 * the filter panel beside them. Filters live in the caller's address; this
 * only reports changes.
 */
export function CatalogueResults({
  query,
  filters,
  onFiltersChange,
  emptyMessage = 'No courses match. Try fewer or different words, or clear the filters.',
  emptyAction,
  fixedCategoryId,
}: {
  query?: string;
  filters: CatalogueFilters;
  onFiltersChange: (filters: CatalogueFilters) => void;
  emptyMessage?: string;
  // Shown in the empty state beside "Clear filters" (e.g. "Clear search").
  emptyAction?: ReactNode;
  // A landing page's category: results stay inside it and the panel has no
  // category group.
  fixedCategoryId?: string;
}) {
  const trpc = useCoreApi();
  // A category's address names its slug; the API filters by its id.
  const categoriesQuery = useQuery({
    ...trpc.category.list.queryOptions(),
    enabled: !fixedCategoryId,
  });
  const categoryId = fixedCategoryId
    ? fixedCategoryId
    : filters.category
      ? (categoriesQuery.data?.find(({ slug }) => slug === filters.category)
          ?.id ?? filters.category)
      : undefined;

  const searchQuery = useInfiniteQuery(
    trpc.course.publicSearch.infiniteQueryOptions(
      {
        ...(query && { q: query }),
        ...catalogueFiltersToInput(filters, categoryId),
        limit: PAGE_SIZE,
      },
      {
        // Wait for the categories to resolve a slug to its id.
        enabled:
          !!fixedCategoryId || !filters.category || !categoriesQuery.isPending,
        // Keep the last results (and the filter panel, and the focus in it)
        // on screen while a filter change loads.
        placeholderData: keepPreviousData,
        getNextPageParam: (lastPage) => lastPage.cursor,
        // A cold collection answers TIMEOUT for 2-5 minutes while it wakes
        // (#1280); keep asking, with growing delays, while the spinner stays
        // up.
        retry: retryQuery,
        retryDelay: retryDelayQuery,
      },
    ),
  );
  const results = searchQuery.data?.pages.flatMap((page) => page.items) ?? [];
  const { list: resultsList, onLoadMore } = useFocusNewItems<HTMLDivElement>(
    results.length,
    searchQuery.isFetchingNextPage,
  );
  const facets = searchQuery.data?.pages[0]?.facets;
  // A failed search has no data; the panel keeps the last facets so the
  // filters can still be changed or cleared.
  const [lastFacets, setLastFacets] = useState(facets);
  if (facets && facets !== lastFacets) {
    setLastFacets(facets);
  }
  const panelFacets = facets ?? lastFacets;
  const total = searchQuery.data?.pages[0]?.total ?? results.length;
  const activeCount = countCatalogueFilters(filters);
  const coldStart = isColdStart(searchQuery.error ?? searchQuery.failureReason);

  return (
    <div className="mt-6 grid gap-8 lg:grid-cols-[16rem_1fr]">
      {panelFacets && (
        <ResponsivePanel
          label="Filters"
          summary={activeCount > 0 ? `${activeCount} active` : undefined}
        >
          <CatalogueFilterPanel
            facets={panelFacets}
            filters={filters}
            onChange={onFiltersChange}
            showCategory={!fixedCategoryId}
          />
        </ResponsivePanel>
      )}
      <div
        className={[
          'min-w-0',
          !panelFacets && 'lg:col-span-2',
          searchQuery.isPlaceholderData && 'opacity-60',
        ]
          .filter(Boolean)
          .join(' ')}
        aria-busy={searchQuery.isPlaceholderData ? 'true' : undefined}
      >
        {searchQuery.isLoading || searchQuery.isPending ? (
          <div
            role="status"
            className="flex flex-col items-center gap-3 py-16 text-center"
          >
            <Spinner />
            <span className="sr-only">Loading…</span>
            {coldStart && (
              <p className="text-sm text-muted-foreground">
                Search is starting up. This can take a minute or two.
              </p>
            )}
          </div>
        ) : searchQuery.isError ? (
          <ErrorAlert
            type="error"
            header={
              coldStart ? 'Search is starting up' : "Couldn't search courses"
            }
            onRetry={() => searchQuery.refetch()}
          >
            <p>{apiErrorMessage(searchQuery.error)}</p>
            {!panelFacets && hasCatalogueFilters(filters) && (
              <Button
                className="mt-3"
                type="button"
                variant="outline"
                onClick={() => onFiltersChange(NO_FILTERS)}
              >
                Clear filters
              </Button>
            )}
          </ErrorAlert>
        ) : results.length === 0 ? (
          <div className="rounded-2xl border border-dashed px-6 py-14 text-center">
            <Search className="mx-auto size-8 text-muted-foreground" />
            <h2 className="mt-4 font-semibold">No courses match</h2>
            <p className="mt-2 break-words text-sm text-muted-foreground">
              {emptyMessage}
            </p>
            {(emptyAction || hasCatalogueFilters(filters)) && (
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {emptyAction}
                {hasCatalogueFilters(filters) && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => onFiltersChange(NO_FILTERS)}
                  >
                    Clear filters
                  </Button>
                )}
              </div>
            )}
          </div>
        ) : (
          <>
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {results.length < total ? `${results.length} of ${total}` : total}{' '}
              {total === 1 ? 'course' : 'courses'}
            </p>
            <div
              ref={resultsList}
              className="mt-4 grid gap-6 md:grid-cols-2 xl:grid-cols-3"
            >
              {results.map((course) => (
                <CourseCard
                  key={course.courseId}
                  course={toDisplayCourse(course)}
                />
              ))}
            </div>
            {searchQuery.hasNextPage && (
              <div className="mt-6 flex justify-center">
                <PendingButton
                  type="button"
                  variant="outline"
                  pending={searchQuery.isFetchingNextPage}
                  pendingLabel="Loading…"
                  onClick={() => {
                    onLoadMore();
                    void searchQuery.fetchNextPage();
                  }}
                >
                  Load more results
                </PendingButton>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
