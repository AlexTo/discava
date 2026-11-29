/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

// DynamoDB's BatchGetItem takes at most 100 keys.
const BATCH_SIZE = 100;
const MAX_RETRIES = 3;
const BACKOFF_MS = 50;

interface CourseKey {
  courseId: string;
}

// An entity's batch get, as ElectroDB's `entity.get([...])` has it.
type BatchGet<T> = (keys: CourseKey[]) => {
  go: () => Promise<{ data: T[]; unprocessed: CourseKey[] }>;
};

/**
 * Reads one record per course by key, in chunks of at most 100. DynamoDB may
 * return some keys unprocessed and returns results unordered, so results are
 * matched by `courseId` and unprocessed keys are retried, with backoff, up
 * to 3 times. It throws if any remain, so no card silently loses its course
 * or outline. A course with no record is simply absent from the result.
 */
export const batchGetByCourse = async <T extends CourseKey>(
  get: BatchGet<T>,
  courseIds: string[],
  sleep: (ms: number) => Promise<void> = (ms) =>
    new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<Map<string, T>> => {
  const found = new Map<string, T>();
  const unique = [...new Set(courseIds)];
  for (let start = 0; start < unique.length; start += BATCH_SIZE) {
    let keys: CourseKey[] = unique
      .slice(start, start + BATCH_SIZE)
      .map((courseId) => ({ courseId }));
    for (let attempt = 0; keys.length > 0; attempt++) {
      if (attempt > MAX_RETRIES) {
        throw new Error(
          `Could not read ${keys.length} records after ${MAX_RETRIES} retries`,
        );
      }
      if (attempt > 0) {
        await sleep(BACKOFF_MS * 2 ** (attempt - 1));
      }
      const { data, unprocessed } = await get(keys).go();
      for (const record of data) {
        found.set(record.courseId, record);
      }
      keys = unprocessed;
    }
  }
  return found;
};

/** Runs `task` over `items`, at most `limit` at a time; results in order. */
export const mapLimited = async <T, R>(
  items: T[],
  limit: number,
  task: (item: T) => Promise<R>,
): Promise<R[]> => {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await task(items[index]);
      }
    }),
  );
  return results;
};
