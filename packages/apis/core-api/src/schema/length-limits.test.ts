/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';
import { PreviewVideoUrlInputSchema } from './content-item.js';

describe('input length limits', () => {
  it('refuses an over-long course id for a preview video', () => {
    expect(
      PreviewVideoUrlInputSchema.safeParse({ courseId: 'a'.repeat(2100) })
        .success,
    ).toBe(false);
  });
});
