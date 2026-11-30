/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';
import { CreateUploadAssignmentInputSchema } from './assignment.js';
import {
  CreateContentItemTextInputSchema,
  UpdateContentItemTextInputSchema,
} from './content-item.js';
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

describe('text body limits', () => {
  const doc = (text: string) =>
    JSON.stringify({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
    });
  const target = {
    courseId: 'c1',
    moduleId: 'm1',
    lessonId: 'l1',
    title: 'Intro',
  };

  it('accepts an ASCII body under the byte limit', () => {
    expect(
      CreateContentItemTextInputSchema.safeParse({
        ...target,
        body: doc('a'.repeat(150_000)),
      }).success,
    ).toBe(true);
  });

  it('refuses a multi-byte body over the byte limit but under the character limit', () => {
    const body = doc('漢'.repeat(150_000));
    expect(body.length).toBeLessThan(200_000);
    expect(
      CreateContentItemTextInputSchema.safeParse({ ...target, body }).success,
    ).toBe(false);
    expect(
      UpdateContentItemTextInputSchema.safeParse({
        ...target,
        contentItemId: 'i1',
        body,
      }).success,
    ).toBe(false);
    expect(
      CreateUploadAssignmentInputSchema.safeParse({
        courseId: 'c1',
        moduleId: 'm1',
        title: 'Essay',
        body,
        maxPoints: 10,
      }).success,
    ).toBe(false);
  });
});
