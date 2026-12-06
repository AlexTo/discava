/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';
import { UpdateCourseCatalogueInputSchema } from './course-catalogue.js';

describe('UpdateCourseCatalogueInputSchema', () => {
  it('lowercases the category id', () => {
    expect(
      UpdateCourseCatalogueInputSchema.parse({
        courseId: 'ABC',
        categoryId: '01A20B9F-BE41',
      }),
    ).toMatchObject({ courseId: 'abc', categoryId: '01a20b9f-be41' });
  });
});
