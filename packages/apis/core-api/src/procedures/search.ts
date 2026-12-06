/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { Logger } from '@aws-lambda-powertools/logger';
import { type ICourseDocument, resolveIndexName } from '@discava/search';
import { errors as openSearchErrors } from '@opensearch-project/opensearch';
import { TRPCError } from '@trpc/server';
import { readCategories } from '../helpers/category-list.js';
import { buildSearchRequest } from '../helpers/search-query.js';
import { buildSuggestRequest } from '../helpers/suggest-query.js';
import { timed } from '../helpers/timing.js';
import { publicSearchProcedure } from '../init.js';
import {
  DURATION_BANDS,
  type ISearchCoursesInput,
  type ISearchFacets,
  SearchCoursesInputSchema,
  SearchCoursesOutputSchema,
  SuggestCoursesInputSchema,
  SuggestCoursesOutputSchema,
} from '../schema/index.js';

const logger = new Logger();

// A NextGen OpenSearch Serverless collection scales to zero after 10 minutes
// idle and takes 2-5 minutes to wake (#1280). Early in the wake a request can
// hang (#267), and the core-api Lambda's own timeout (10s in
// discava-development, bounding the cost of a flood with WAF off) is shorter
// than that, so without a timeout of its own the call would run the Lambda
// out of time and API Gateway would return a 502 with no useful message.
// Timing the request out first, with room to spare under the Lambda's
// budget, lets this return a clear, retriable error instead.
export const SEARCH_REQUEST_TIMEOUT_MS = 8_000;

// What must stay of the Lambda's time after the search request gives up, to
// build and return the 408. The timer starts when the request is sent, which
// on a cold instance is ~1.6s into the invocation, so a fixed 8s can leave
// only milliseconds before the Lambda's own 10s timeout (#1363).
const SEARCH_TIMEOUT_MARGIN_MS = 1_000;

/**
 * The request timeout for a search call: `maxMs`, or less when the invocation
 * has less time left (minus a margin), so the call always times out into the
 * retriable 408 before the Lambda does. Without a Lambda context (local
 * server, tests) it is `maxMs`.
 */
export const searchRequestTimeout = (
  ctx: { context?: { getRemainingTimeInMillis?: () => number } },
  maxMs: number = SEARCH_REQUEST_TIMEOUT_MS,
) => {
  const remaining = ctx.context?.getRemainingTimeInMillis?.();
  return remaining === undefined
    ? maxMs
    : Math.max(1, Math.min(maxMs, remaining - SEARCH_TIMEOUT_MARGIN_MS));
};

// Suggestions fire on every typing pause, so a cold search collection must
// fail fast and quietly (research R-6) instead of holding the box for 8s.
const SUGGEST_REQUEST_TIMEOUT_MS = 3_000;

// While the collection wakes, AOSS can also answer at once with 503 (or 429
// when it is shedding load) instead of hanging until the timeout.
const isWakingResponse = (error: unknown) =>
  error instanceof openSearchErrors.ResponseError &&
  (error.statusCode === 503 || error.statusCode === 429);

export const mapSearchError = (error: unknown): never => {
  if (
    error instanceof openSearchErrors.TimeoutError ||
    isWakingResponse(error)
  ) {
    logger.warn('Search is starting up', {
      reason: (error as Error).name,
      statusCode: (error as { statusCode?: number }).statusCode,
    });
    throw new TRPCError({
      code: 'TIMEOUT',
      message: 'Search is starting up. Try again in a few seconds.',
      cause: error,
    });
  }
  // OpenSearch answering 400 is rejecting the caller's input (a negative
  // size, a window past the limit), not failing itself.
  if (
    error instanceof openSearchErrors.ResponseError &&
    error.statusCode === 400
  ) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Invalid search request',
    });
  }
  throw error;
};

type Bucket = { key: string | number; doc_count: number };
type Aggregations = Record<
  string,
  { values?: { buckets?: Bucket[] }; selected?: { buckets?: Bucket[] } }
>;

// A facet's values with counts: those with courses, plus every selected value
// even at zero so the caller can still see and clear it.
const valueCounts = (
  buckets: Bucket[] = [],
  selected: string[] = [],
  order?: readonly string[],
) => {
  const counts = new Map(
    buckets
      .filter((bucket) => bucket.doc_count > 0)
      .map((bucket) => [String(bucket.key), bucket.doc_count]),
  );
  for (const value of selected) {
    if (!counts.has(value)) {
      counts.set(value, 0);
    }
  }
  const values = [...counts].map(([value, count]) => ({ value, count }));
  return order
    ? values.sort((a, b) => order.indexOf(a.value) - order.indexOf(b.value))
    : values;
};

// The top buckets plus the exact counts of the selected values, which may sit
// outside the top buckets. A value in both has the same count in each.
const withSelected = (facet?: Aggregations[string]) => [
  ...(facet?.values?.buckets ?? []),
  ...(facet?.selected?.buckets ?? []),
];

const facetsOf = (
  aggregations: Aggregations,
  input: ISearchCoursesInput,
  categories: Awaited<ReturnType<typeof readCategories>>,
): ISearchFacets => {
  const active = new Map(
    categories
      .filter((category) => category.status === 'active')
      .map((category) => [category.categoryId, category]),
  );
  // Archived or unknown categories are dropped, even when selected.
  const categoryCounts = valueCounts(
    aggregations.categories?.values?.buckets,
    input.categoryId ? [input.categoryId] : [],
  ).flatMap(({ value, count }) => {
    const category = active.get(value);
    return category
      ? [{ id: value, name: category.name, slug: category.slug, count }]
      : [];
  });

  return {
    categories: categoryCounts,
    tags: valueCounts(withSelected(aggregations.tags), input.tags),
    levels: valueCounts(aggregations.levels?.values?.buckets, input.levels),
    languages: valueCounts(
      withSelected(aggregations.languages),
      input.languages,
    ),
    durationBands: valueCounts(
      aggregations.durationBands?.values?.buckets,
      input.durationBands,
      DURATION_BANDS,
    ),
  };
};

/**
 * Full-text search and browsing over published courses (#53), narrowed by
 * category, tags, level, language and duration, with counts for every facet.
 * Visibility is enforced twice -- once when a document is indexed
 * (search-indexing.ts never indexes a draft or archived course) and again
 * here, in the query itself, by filtering to `status: 'published'`.
 */
export const publicSearchCourses = publicSearchProcedure
  .input(SearchCoursesInputSchema)
  .output(SearchCoursesOutputSchema)
  .query(async ({ ctx, input }) => {
    const search = ctx.search!;
    const from = input.cursor ?? 0;
    const [{ body }, categories] = await Promise.all([
      timed(
        'course.publicSearch: opensearch',
        search
          .search(
            {
              index: resolveIndexName('courses'),
              // The client's request types don't model every aggregation shape.
              body: buildSearchRequest(input) as never,
            },
            // No retries: the client retries a timeout up to 3 times by
            // default, which would run to ~32 s, past the Lambda's 10 s.
            { requestTimeout: searchRequestTimeout(ctx), maxRetries: 0 },
          )
          .catch(mapSearchError),
      ),
      timed('course.publicSearch: categories', readCategories(ctx.coreTable)),
    ]);

    const byId = new Map(
      categories.map((category) => [category.categoryId, category]),
    );
    const hits = body.hits.hits as { _source: ICourseDocument }[];
    const total =
      typeof body.hits.total === 'number'
        ? body.hits.total
        : (body.hits.total?.value ?? hits.length);

    return {
      items: hits.map(({ _source: doc }) => {
        const category = doc.categoryId ? byId.get(doc.categoryId) : undefined;
        return {
          courseId: doc.courseId,
          title: doc.title,
          ...(doc.description && { description: doc.description }),
          ...(doc.imageKey && { imageKey: doc.imageKey }),
          ...(category && {
            category: {
              id: category.categoryId,
              name: category.name,
              slug: category.slug,
            },
          }),
          tags: doc.tags ?? [],
          ...(doc.level && { level: doc.level }),
          ...(doc.language && { language: doc.language }),
          ...(doc.durationHours !== undefined && {
            durationHours: doc.durationHours,
          }),
          ...(doc.ratingAverage !== undefined && {
            ratingAverage: doc.ratingAverage,
          }),
          ratingCount: doc.ratingCount ?? 0,
          ...(doc.priceAmount !== undefined && {
            priceAmount: doc.priceAmount,
          }),
          ...(doc.priceCurrency && { priceCurrency: doc.priceCurrency }),
        };
      }),
      cursor: from + hits.length < total ? from + hits.length : null,
      total,
      facets: facetsOf(
        (body.aggregations ?? {}) as Aggregations,
        input,
        categories,
      ),
    };
  });

/**
 * Title suggestions for the search box: up to 10 published courses whose title
 * starts with the typed words. Read from the index alone, with no core-table
 * read, so it stays cheap enough to call on every typing pause.
 */
export const publicSuggestCourses = publicSearchProcedure
  .input(SuggestCoursesInputSchema)
  .output(SuggestCoursesOutputSchema)
  .query(async ({ ctx, input }) => {
    const { body } = await ctx
      .search!.search(
        {
          index: resolveIndexName('courses'),
          body: buildSuggestRequest(input) as never,
        },
        {
          requestTimeout: searchRequestTimeout(ctx, SUGGEST_REQUEST_TIMEOUT_MS),
          maxRetries: 0,
        },
      )
      .catch(mapSearchError);

    const hits = body.hits.hits as { _source: ICourseDocument }[];
    return {
      items: hits.map(({ _source: doc }) => ({
        courseId: doc.courseId,
        title: doc.title,
        ...(doc.imageKey && { imageKey: doc.imageKey }),
      })),
    };
  });
