/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, expect, it } from 'vitest';
import { AcceptInputSchema } from './discussion.js';
import { EnrolInputSchema } from './enrolment.js';

const id = '01a22c0e-0bdb-75fb-95e7-f0d55b34c1b5';

describe('entity ids in request input', () => {
  it('are lowercased before a procedure can store them', () => {
    expect(EnrolInputSchema.parse({ courseId: id.toUpperCase() })).toEqual({
      courseId: id,
    });
    expect(
      AcceptInputSchema.parse({
        courseId: id.toUpperCase(),
        moduleId: id.toUpperCase(),
        lessonId: id.toUpperCase(),
        threadId: id.toUpperCase(),
        postId: id.toUpperCase(),
      }),
    ).toEqual({
      courseId: id,
      moduleId: id,
      lessonId: id,
      threadId: id,
      postId: id,
    });
  });
});
