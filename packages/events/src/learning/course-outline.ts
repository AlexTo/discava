/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { Logger } from '@aws-lambda-powertools/logger';
import { injectLambdaContext } from '@aws-lambda-powertools/logger/middleware';
import { Metrics, MetricUnit } from '@aws-lambda-powertools/metrics';
import { logMetrics } from '@aws-lambda-powertools/metrics/middleware';
import { parser } from '@aws-lambda-powertools/parser/middleware';
import { DynamoDBStreamSchema } from '@aws-lambda-powertools/parser/schemas';
import { Tracer } from '@aws-lambda-powertools/tracer';
import { captureLambdaHandler } from '@aws-lambda-powertools/tracer/middleware';
import {
  changesCourseOutline,
  createCoreTableService,
  rebuildCourseOutline,
} from '@discava/core-table';
import middy from '@middy/core';
import type { z } from 'zod';
import { sqsToStreamRecords } from '../router/sqs-stream-records.js';

process.env.POWERTOOLS_METRICS_NAMESPACE = 'CourseOutline';
process.env.POWERTOOLS_SERVICE_NAME = 'CourseOutline';

const tracer = new Tracer();
const logger = new Logger();
const metrics = new Metrics();

// Memoized across invocations on a warm Lambda, as in the other handlers.
let coreTablePromise: ReturnType<typeof createCoreTableService> | undefined;
const getCoreTable = () => {
  if (!coreTablePromise) {
    coreTablePromise = createCoreTableService();
  }
  return coreTablePromise;
};

type StreamRecord = z.infer<typeof DynamoDBStreamSchema>['Records'][number];

// The distinct courses whose outline a batch of records can change.
// Courses are read from whichever image the record has: a REMOVE has only an
// old one.
export const coursesToRebuild = (records: StreamRecord[]): string[] => {
  const courseIds = new Set<string>();
  for (const record of records) {
    if (!changesCourseOutline(record)) {
      continue;
    }
    const image = record.dynamodb.NewImage ?? record.dynamodb.OldImage;
    if (typeof image?.courseId === 'string') {
      courseIds.add(image.courseId);
    }
  }
  return [...courseIds];
};

// The single runner of `rebuildCourseOutline` from the stream. A rebuild reads
// the course as it is, so it is idempotent and indifferent to the order of
// records; one failing course doesn't stop the others, but fails the batch so
// the feature's queue retries all of it (the local runner deletes every
// message when a handler returns, so there are no partial failures).
export const courseOutline = async (
  event: z.infer<typeof DynamoDBStreamSchema>,
): Promise<void> => {
  const courseIds = coursesToRebuild(event.Records);
  if (courseIds.length === 0) {
    return;
  }
  const coreTable = await getCoreTable();
  const failures: { courseId: string; error: unknown }[] = [];
  for (const courseId of courseIds) {
    try {
      await rebuildCourseOutline(coreTable, courseId);
    } catch (error) {
      logger.error('Could not rebuild the course outline', {
        courseId,
        error,
      });
      failures.push({ courseId, error });
    }
  }
  logger.info('Rebuilt course outlines', {
    records: event.Records.length,
    courses: courseIds.length,
    failed: failures.length,
  });
  metrics.addMetric(
    'OutlinesRebuilt',
    MetricUnit.Count,
    courseIds.length - failures.length,
  );
  if (failures.length > 0) {
    throw new Error(
      `Could not rebuild the outline of ${failures.length} of ${courseIds.length} courses: ${failures
        .map(({ courseId }) => courseId)
        .join(', ')}`,
      { cause: failures[0].error },
    );
  }
};

export const handler = middy()
  .use(captureLambdaHandler(tracer))
  .use(injectLambdaContext(logger))
  .use(logMetrics(metrics))
  .use(sqsToStreamRecords())
  .use(parser({ schema: DynamoDBStreamSchema }))
  .handler(courseOutline);
