/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';
import {
  ArchiveCategoryInputSchema,
  RenameCategoryInputSchema,
} from './category.js';

describe('input length limits', () => {
  const id = 'a'.repeat(2100);

  it('refuses an over-long category id', () => {
    expect(ArchiveCategoryInputSchema.safeParse({ id }).success).toBe(false);
    expect(RenameCategoryInputSchema.safeParse({ id, name: 'x' }).success).toBe(
      false,
    );
  });
});
