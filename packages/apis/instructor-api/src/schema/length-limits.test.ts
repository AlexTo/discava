/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';
import { CreateModuleInputSchema } from './module.js';

describe('input length limits', () => {
  const valid = { courseId: 'c1', title: 'Intro' };

  it('refuses an over-long id', () => {
    expect(
      CreateModuleInputSchema.safeParse({
        ...valid,
        courseId: 'a'.repeat(3000),
      }).success,
    ).toBe(false);
  });

  it('refuses a description over 2000 characters', () => {
    expect(
      CreateModuleInputSchema.safeParse({
        ...valid,
        description: 'a'.repeat(2001),
      }).success,
    ).toBe(false);
  });

  it('accepts a description of 2000 characters', () => {
    expect(
      CreateModuleInputSchema.safeParse({
        ...valid,
        description: 'a'.repeat(2000),
      }).success,
    ).toBe(true);
  });
});
