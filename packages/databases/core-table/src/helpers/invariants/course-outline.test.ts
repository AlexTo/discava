/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { buildCourseOutline } from '../course-outline.js';
import { checkTableInvariants as checkAllInvariants } from './index.js';
import type { TableSnapshot } from './snapshot.js';
import { consistentTable, ids, shown } from './test-fixture.js';

const RULE = 'course-outline-matches-curriculum';

// The outlines the table's curriculum builds, set by hand as the stream
// handler would have left them.
const withOutlines = (table: TableSnapshot): TableSnapshot => ({
  ...table,
  courseOutlines: table.courses.map(({ courseId }) => ({
    courseId,
    modules: buildCourseOutline({
      modules: table.modules.filter((r) => r.courseId === courseId),
      lessons: table.lessons.filter((r) => r.courseId === courseId),
      contentItems: table.contentItems.filter((r) => r.courseId === courseId),
    }),
  })),
});

const violations = (table: TableSnapshot) =>
  checkAllInvariants(table).filter(({ invariant }) => invariant === RULE);

let table: TableSnapshot;
beforeEach(() => {
  table = withOutlines(consistentTable());
});

describe(RULE, () => {
  it('accepts a table whose outlines match', () => {
    expect(violations(table)).toEqual([]);
  });

  it('accepts an empty table', () => {
    expect(
      violations({
        ...consistentTable(),
        courses: [],
        modules: [],
        lessons: [],
        contentItems: [],
        courseOutlines: [],
      }),
    ).toEqual([]);
  });

  it('accepts a course with an empty curriculum and no modules in its outline', () => {
    table.modules = [];
    table.lessons = [];
    table.contentItems = [];
    table.courseOutlines = [{ courseId: 'c1', modules: [] }];
    expect(violations(table)).toEqual([]);
  });

  it('reports a course with no outline', () => {
    table.courseOutlines = [];
    expect(violations(table)).toMatchObject([{ record: { courseId: 'c1' } }]);
  });

  it('reports two outlines for one course', () => {
    table.courseOutlines = [...table.courseOutlines, ...table.courseOutlines];
    expect(violations(table)).toHaveLength(1);
  });

  it('reports an outline whose course is missing', () => {
    table.courseOutlines = [
      ...table.courseOutlines,
      { courseId: 'gone', modules: [] },
    ];
    expect(violations(table)).toMatchObject([{ record: { courseId: 'gone' } }]);
  });

  it('reports an outline missing a newly visible lesson', () => {
    table.lessons = [
      ...table.lessons,
      {
        ...ids,
        ...shown,
        lessonId: 'l2',
        title: 'New',
        kind: 'lesson',
        order: 2,
        lastChildOrder: 0,
      },
    ];
    expect(violations(table)).toHaveLength(1);
  });

  it('reports an outline still listing a hidden item', () => {
    table.contentItems[0].visibility = 'hidden';
    expect(violations(table)).toHaveLength(1);
  });

  it('reports an outline with two lessons in the wrong order', () => {
    table.lessons = [
      ...table.lessons,
      {
        ...ids,
        ...shown,
        lessonId: 'l2',
        title: 'Second',
        kind: 'lesson',
        order: 2,
        lastChildOrder: 0,
      },
    ];
    table = withOutlines(table);
    table.courseOutlines[0].modules[0].lessons.reverse();
    expect(violations(table)).toHaveLength(1);
  });

  it('reports an outline with a stale lesson title', () => {
    table.lessons[0].title = 'Renamed';
    expect(violations(table)).toHaveLength(1);
  });
});
