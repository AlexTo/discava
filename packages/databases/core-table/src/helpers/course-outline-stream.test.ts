/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';
import {
  changesCourseOutline,
  matchesCourseOutlineStreamFilters,
  type ParsedStreamRecord,
} from './course-outline-stream.js';

const raw = (
  eventName: string,
  image: 'NewImage' | 'OldImage',
  entity: string,
) => ({ eventName, dynamodb: { [image]: { __edb_e__: { S: entity } } } });

describe('matchesCourseOutlineStreamFilters', () => {
  it.each([
    ['a new course', raw('INSERT', 'NewImage', 'course')],
    ['a new module', raw('INSERT', 'NewImage', 'module')],
    ['an edited lesson', raw('MODIFY', 'NewImage', 'lesson')],
    ['a removed content item', raw('REMOVE', 'OldImage', 'contentItem')],
  ])('takes %s', (_name, record) => {
    expect(matchesCourseOutlineStreamFilters(record)).toBe(true);
  });

  it.each([
    ['an edited course', raw('MODIFY', 'NewImage', 'course')],
    ['an item completion', raw('INSERT', 'NewImage', 'itemCompletion')],
    ['an outline written', raw('INSERT', 'NewImage', 'courseOutline')],
    ['an outline changed', raw('MODIFY', 'NewImage', 'courseOutline')],
    ['an outline removed', raw('REMOVE', 'OldImage', 'courseOutline')],
  ])('leaves out %s', (_name, record) => {
    expect(matchesCourseOutlineStreamFilters(record)).toBe(false);
  });
});

const shown = { visibility: 'visible' };
const modify = (
  entity: string,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): ParsedStreamRecord => ({
  eventName: 'MODIFY',
  dynamodb: {
    OldImage: { __edb_e__: entity, ...before },
    NewImage: { __edb_e__: entity, ...after },
  },
});
const insert = (
  entity: string,
  image: Record<string, unknown>,
): ParsedStreamRecord => ({
  eventName: 'INSERT',
  dynamodb: { NewImage: { __edb_e__: entity, ...image } },
});
const remove = (
  entity: string,
  image: Record<string, unknown>,
): ParsedStreamRecord => ({
  eventName: 'REMOVE',
  dynamodb: { OldImage: { __edb_e__: entity, ...image } },
});

describe('changesCourseOutline', () => {
  it('is true for a course inserted or removed, false for one edited', () => {
    expect(changesCourseOutline(insert('course', {}))).toBe(true);
    expect(changesCourseOutline(remove('course', {}))).toBe(true);
    expect(changesCourseOutline(modify('course', {}, { title: 'x' }))).toBe(
      false,
    );
  });

  it('is true for a shown record inserted or removed, false for a hidden one', () => {
    expect(changesCourseOutline(insert('lesson', shown))).toBe(true);
    expect(
      changesCourseOutline(insert('lesson', { visibility: 'hidden' })),
    ).toBe(false);
    expect(
      changesCourseOutline(
        insert('lesson', { ...shown, archivedAt: '2026-01-01' }),
      ),
    ).toBe(false);
    expect(changesCourseOutline(remove('contentItem', shown))).toBe(true);
    expect(
      changesCourseOutline(remove('contentItem', { visibility: 'hidden' })),
    ).toBe(false);
  });

  it('is false when an item changes only its body, captions or activity count', () => {
    expect(
      changesCourseOutline(
        modify(
          'contentItem',
          { ...shown, order: 1, body: 'a', captionTracks: [], title: 'a' },
          {
            ...shown,
            order: 1,
            body: 'b',
            captionTracks: [{ language: 'en' }],
            studentActivityCount: 9,
            title: 'b',
          },
        ),
      ),
    ).toBe(false);
  });

  it('is true when a lesson only changes its order, or loses archivedAt', () => {
    expect(
      changesCourseOutline(
        modify('lesson', { ...shown, order: 1 }, { ...shown, order: 2 }),
      ),
    ).toBe(true);
    expect(
      changesCourseOutline(
        modify(
          'lesson',
          { ...shown, order: 1, archivedAt: '2026-01-01' },
          { ...shown, order: 1 },
        ),
      ),
    ).toBe(true);
  });

  it('is true when a module or lesson is renamed, by value', () => {
    expect(
      changesCourseOutline(
        modify('module', { ...shown, title: 'a' }, { ...shown, title: 'b' }),
      ),
    ).toBe(true);
    // Equal values in different objects are not a change.
    expect(
      changesCourseOutline(
        modify('lesson', { ...shown, title: 'a' }, { ...shown, title: 'a' }),
      ),
    ).toBe(false);
  });

  it('is true when visibility changes', () => {
    expect(
      changesCourseOutline(
        modify('contentItem', { visibility: 'hidden' }, shown),
      ),
    ).toBe(true);
  });
});
