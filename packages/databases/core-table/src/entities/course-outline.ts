/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { Entity } from 'electrodb';
import { getDynamoDBClient, resolveTableName } from '../client.js';

// What learners can see of a course's structure, in course order: one record
// per course, in the course's partition but not in the `curriculum`
// collection, so no curriculum read returns it. It is a pure function of the
// curriculum (helpers/course-outline.ts), and `rebuildCourseOutline` is its
// only writer.
export const createCourseOutlineEntity = async () =>
  new Entity(
    {
      model: {
        entity: 'courseOutline',
        version: '1',
        service: 'CoreTable',
      },
      attributes: {
        courseId: {
          type: 'string',
          required: true,
        },
        modules: {
          type: 'list',
          required: true,
          items: {
            type: 'map',
            properties: {
              moduleId: { type: 'string', required: true },
              title: { type: 'string', required: true },
              lessons: {
                type: 'list',
                required: true,
                items: {
                  type: 'map',
                  properties: {
                    lessonId: { type: 'string', required: true },
                    title: { type: 'string', required: true },
                    itemIds: {
                      type: 'list',
                      required: true,
                      items: { type: 'string' },
                    },
                  },
                },
              },
            },
          },
        },
        builtAt: {
          type: 'string',
          required: true,
        },
      },
      indexes: {
        primary: {
          pk: {
            field: 'pk',
            composite: ['courseId'],
          },
          sk: {
            field: 'sk',
            composite: [],
          },
        },
      },
    },
    { client: getDynamoDBClient(), table: await resolveTableName() },
  );
