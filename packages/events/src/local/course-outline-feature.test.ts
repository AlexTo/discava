/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
// @vitest-environment node
import { STREAM_FEATURES } from '@discava/core-table';
import type { DynamoDBRecord } from 'aws-lambda';
import { describe, expect, it, vi } from 'vitest';

const { rebuild } = vi.hoisted(() => ({ rebuild: vi.fn() }));

vi.mock('@discava/core-table', async (importActual) => {
  const actual = await importActual<typeof import('@discava/core-table')>();
  return {
    ...actual,
    createCoreTableService: async () => ({}),
    rebuildCourseOutline: rebuild,
  };
});

const { createStreamRouter } = await import('../router/stream-router.js');
const { HANDLERS } = await import('../router/handlers.js');
const { createFeatureRunner } = await import('./feature-runner.js');
const { createInProcessQueue } = await import('./in-process-queue.js');

describe('the course-outline feature locally', () => {
  const feature = STREAM_FEATURES.find((f) => f.name === 'course-outline')!;

  const image = (entity: string, order: number) => ({
    __edb_e__: { S: entity },
    courseId: { S: 'c1' },
    visibility: { S: 'visible' },
    order: { N: String(order) },
  });
  const record = (entity: string, eventName: string): DynamoDBRecord =>
    ({
      eventID: `e-${entity}-${eventName}`,
      eventName,
      eventSource: 'aws:dynamodb',
      eventVersion: '1.1',
      awsRegion: 'local',
      eventSourceARN: 'arn:aws:dynamodb:local:000000000000:table/t/stream/1',
      dynamodb: {
        Keys: { pk: { S: 'x' }, sk: { S: 'y' } },
        SequenceNumber: '1',
        SizeBytes: 1,
        StreamViewType: 'NEW_AND_OLD_IMAGES',
        OldImage: image(entity, 1),
        NewImage: image(entity, 2),
      },
    }) as unknown as DynamoDBRecord;

  const setup = () => {
    let time = 0;
    const queue = createInProcessQueue({
      visibilityTimeoutMs: 10_000,
      now: () => time,
    });
    const route = createStreamRouter({
      queue,
      queueFor: (name) => `q-${name}`,
      failureQueue: 'router-failures',
    });
    const runner = createFeatureRunner({
      feature,
      queue,
      queueName: 'q-course-outline',
      failureQueueName: 'f-course-outline',
      run: async (event) => {
        await HANDLERS['course-outline'](
          event as never,
          {
            functionName: 'course-outline',
            awsRequestId: 'local',
            getRemainingTimeInMillis: () => 60_000,
          } as never,
        );
      },
      log: () => {},
      sleep: async (ms) => {
        time += ms;
      },
      now: () => time,
    });
    return { queue, route, runner };
  };

  it('is registered with the contract settings', () => {
    expect(feature).toMatchObject({
      handler: 'course-outline',
      batch: { maxRecords: 100, windowSeconds: 5 },
      maxReceiveCount: 5,
      maxConcurrency: 2,
    });
  });

  it('routes a lesson MODIFY through its queue to a rebuild of the course', async () => {
    rebuild.mockResolvedValue(undefined);
    const { queue, route, runner } = setup();

    await route({ Records: [record('lesson', 'MODIFY')] });
    expect(await queue.depth('q-course-outline')).toEqual({
      waiting: 1,
      inFlight: 0,
    });
    expect(await runner.runOnce()).toBe(true);

    expect(rebuild).toHaveBeenCalledTimes(1);
    expect(rebuild.mock.calls[0][1]).toBe('c1');
  });

  it('routes a course MODIFY, and an outline write, to no queue', async () => {
    const { queue, route } = setup();

    await route({
      Records: [record('course', 'MODIFY'), record('courseOutline', 'MODIFY')],
    });

    expect(await queue.depth('q-course-outline')).toEqual({
      waiting: 0,
      inFlight: 0,
    });
  });
});
