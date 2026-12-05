/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';
import { SubmitInputSchema, UploadUrlInputSchema } from './assignment.js';

const ref = {
  courseId: 'c1',
  moduleId: 'm1',
  lessonId: 'l1',
  contentItemId: 'i1',
};

describe('assignment file names', () => {
  it('refuses a lone surrogate for an upload URL', () => {
    const input = { ...ref, fileName: '\ud800.pdf', fileSize: 4 };
    expect(UploadUrlInputSchema.safeParse(input).success).toBe(false);
  });

  it('refuses a lone surrogate on submit', () => {
    const input = { ...ref, objectKey: 'k/file.pdf', fileName: '\ud800.pdf' };
    expect(SubmitInputSchema.safeParse(input).success).toBe(false);
  });

  it('accepts a name with a whole emoji', () => {
    const input = { ...ref, objectKey: 'k/file.pdf', fileName: '📄.pdf' };
    expect(SubmitInputSchema.safeParse(input).success).toBe(true);
  });
});
