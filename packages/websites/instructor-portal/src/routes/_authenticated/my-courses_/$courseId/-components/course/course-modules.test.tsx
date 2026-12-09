/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { act, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  renderWithInstructorApi,
} from '../../../../../../test/render-with-instructor-api';
import { CourseModules } from './course-modules';

// Link needs a router context this test doesn't set up: a plain anchor
// pointing at the route it would link to.
vi.mock('@tanstack/react-router', async (importOriginal) => {
  const { mockRouter } = await import('@discava/common-web-utils/testing');
  return mockRouter(importOriginal, {
    Link: ({
      to,
      params,
      children,
      ...props
    }: {
      to: string;
      params: Record<string, string>;
      children: React.ReactNode;
    } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
      <a
        href={Object.entries(params).reduce(
          (path, [key, value]) => path.replace(`$${key}`, value),
          to,
        )}
        {...props}
      >
        {children}
      </a>
    ),
  });
});

// Dragging needs real layout, which jsdom doesn't have (the deployed portal is
// checked in a browser for that). Here dnd-kit's provider is replaced by one
// that hands each sortable row its own list's drop handler, so a drop can be
// simulated with the event dnd-kit would send, in whichever of the nested lists
// (modules, a module's lessons, a lesson's content items) owns the row; the
// real move() helper and the component's saving still run.
const dnd = vi.hoisted(() => ({
  onDragEndById: new Map<string, (event: unknown) => void>(),
  Context: undefined as unknown,
}));
vi.mock('@dnd-kit/react', async () => {
  const { createContext, createElement } = await import('react');
  const Context = createContext<((event: unknown) => void) | undefined>(
    undefined,
  );
  dnd.Context = Context;
  return {
    DragDropProvider: ({
      children,
      onDragEnd,
    }: {
      children: React.ReactNode;
      onDragEnd: (event: unknown) => void;
    }) => createElement(Context.Provider, { value: onDragEnd }, children),
  };
});
vi.mock('@dnd-kit/react/sortable', async () => {
  const { useContext } = await import('react');
  return {
    isSortable: () => true,
    useSortable: ({ id }: { id: string }) => {
      const onDragEnd = useContext(dnd.Context as React.Context<unknown>);
      dnd.onDragEndById.set(id, onDragEnd as (event: unknown) => void);
      return { ref: () => {}, handleRef: () => {}, isDragging: false };
    },
  };
});

// The event dnd-kit sends when `id` is dropped at position `to` (0-based),
// over the row that was there, or over nothing (released past the last row).
const drop = (id: string, from: number, to: number, overId: string | null) =>
  act(() => {
    dnd.onDragEndById.get(id)?.({
      canceled: false,
      operation: {
        canceled: false,
        source: { id, initialIndex: from, index: to },
        target: overId === null ? null : { id: overId },
      },
    });
  });

const COURSE_ID = 'course-1';
const lesson = (id: string, title: string) => ({
  lessonId: id,
  kind: 'lesson' as const,
  title,
  visibility: 'visible' as const,
  contentItems: [],
});
const module = (id: string, title: string, lessons = [] as unknown[]) => ({
  moduleId: id,
  title,
  visibility: 'visible' as const,
  lessons: lessons as ReturnType<typeof lesson>[],
});
const modules = [
  module('m1', 'Module A', [
    lesson('l1', 'Lesson A1'),
    lesson('l2', 'Lesson A2'),
    lesson('l3', 'Lesson A3'),
  ]),
  module('m2', 'Module B', [lesson('l4', 'Lesson B1')]),
  module('m3', 'Module C'),
];

const renderModules = (
  props: Partial<Parameters<typeof CourseModules>[0]> = {},
  handlers = {},
) =>
  renderWithInstructorApi(
    <CourseModules
      courseId={COURSE_ID}
      modules={modules}
      archive={false}
      readOnly={false}
      draft={false}
      {...props}
    />,
    { handlers },
  );

const reorderHandles = () =>
  screen
    .queryAllByRole('button', { name: /^Reorder / })
    .map((handle) => handle.getAttribute('aria-label'));

const moduleTitles = () =>
  screen.getAllByText(/^Module [ABC]$/).map((node) => node.textContent);
const lessonTitles = () =>
  screen.getAllByText(/^Lesson A\d$/).map((node) => node.textContent);

describe('CourseModules', () => {
  it('gives every module, and every lesson of a module with more than one, a reorder handle labelled with its title', () => {
    renderModules();

    expect(reorderHandles()).toEqual([
      'Reorder Module A',
      'Reorder Lesson A1',
      'Reorder Lesson A2',
      'Reorder Lesson A3',
      'Reorder Module B',
      'Reorder Module C',
    ]);
  });

  it('moves focus to the next lesson when the focused one goes, else the previous', async () => {
    let drop: (...ids: string[]) => void = () => {};
    function Harness() {
      const [gone, setGone] = useState<string[]>([]);
      drop = (...ids) => setGone(ids);
      return (
        <CourseModules
          courseId={COURSE_ID}
          archive={false}
          readOnly={false}
          draft={false}
          modules={[
            module(
              'm1',
              'Module A',
              modules[0].lessons.filter(
                (item) => !gone.includes(item.lessonId),
              ),
            ),
            modules[1],
            modules[2],
          ]}
        />
      );
    }
    renderWithInstructorApi(<Harness />, { handlers: {} });
    const rowOf = (title: string) =>
      screen.getByText(title).closest('article') as HTMLElement;

    screen.getByRole('button', { name: 'Remove lesson Lesson A2' }).focus();
    (document.activeElement as HTMLElement).blur();
    act(() => drop('l2'));
    await waitFor(() =>
      expect(rowOf('Lesson A3').contains(document.activeElement)).toBe(true),
    );

    (document.activeElement as HTMLElement).blur();
    act(() => drop('l2', 'l3'));
    await waitFor(() =>
      expect(rowOf('Lesson A1').contains(document.activeElement)).toBe(true),
    );
  });

  it('moves focus to "New lesson" when the last lesson of a module goes', async () => {
    let drop: () => void = () => {};
    function Harness() {
      const [gone, setGone] = useState(false);
      drop = () => setGone(true);
      return (
        <CourseModules
          courseId={COURSE_ID}
          archive={false}
          readOnly={false}
          draft={false}
          modules={[
            modules[0],
            module('m2', 'Module B', gone ? [] : modules[1].lessons),
            modules[2],
          ]}
        />
      );
    }
    renderWithInstructorApi(<Harness />, { handlers: {} });

    screen.getByRole('button', { name: 'Remove lesson Lesson B1' }).focus();
    (document.activeElement as HTMLElement).blur();
    act(() => drop());

    const empty = (await screen.findAllByText('No lessons yet'))[0].closest(
      'div',
    ) as HTMLElement;
    await waitFor(() =>
      expect(document.activeElement).toBe(
        within(empty).getByRole('button', { name: 'New lesson' }),
      ),
    );
    expect(document.activeElement).not.toBe(document.body);
  });

  it.each(['lesson', 'assignment'] as const)(
    'moves focus into the new %s when the first one appears in an empty module',
    async (kind) => {
      let create: () => void = () => {};
      function Harness() {
        const [created, setCreated] = useState(false);
        create = () => setCreated(true);
        return (
          <CourseModules
            courseId={COURSE_ID}
            archive={false}
            readOnly={false}
            draft={false}
            modules={[
              module(
                'm1',
                'Empty module',
                created ? [{ ...lesson('new', 'First one'), kind }] : [],
              ),
            ]}
          />
        );
      }
      renderWithInstructorApi(<Harness />, { handlers: {} });

      // The dialog's trigger unmounts with the empty state, leaving the body.
      screen.getByRole('button', { name: 'New lesson' }).focus();
      (document.activeElement as HTMLElement).blur();
      act(() => create());

      const row = (await screen.findByText('First one')).closest('article');
      await waitFor(() =>
        expect(row?.contains(document.activeElement)).toBe(true),
      );
      expect(document.activeElement).not.toBe(document.body);
    },
  );

  it('has no module handle when there is only one module', () => {
    renderModules({ modules: [modules[0]] });

    expect(reorderHandles()).not.toContain('Reorder Module A');
  });

  // An archived course is read-only.
  it('in an archived course, shows modules and lessons with no handles', () => {
    renderModules({ readOnly: true });

    expect(moduleTitles()).toEqual(['Module A', 'Module B', 'Module C']);
    expect(lessonTitles()).toEqual(['Lesson A1', 'Lesson A2', 'Lesson A3']);
    expect(reorderHandles()).toEqual([]);
  });

  it('saves the whole new module order when a module is dropped, showing it and its numbering straight away', async () => {
    const { calls } = renderModules({}, { 'module.reorder': () => [] });

    await drop('m3', 2, 0, 'm1');

    expect(moduleTitles()).toEqual(['Module C', 'Module A', 'Module B']);
    expect(
      screen.getByRole('button', { name: `Edit module Module C` }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(calls).toContainEqual({
        path: 'module.reorder',
        input: { courseId: COURSE_ID, moduleIds: ['m3', 'm1', 'm2'] },
      }),
    );
  });

  it('saves the whole new lesson order of the module when a lesson is dropped', async () => {
    const { calls } = renderModules({}, { 'lesson.reorder': () => [] });

    await drop('l1', 0, 2, 'l3');

    expect(lessonTitles()).toEqual(['Lesson A2', 'Lesson A3', 'Lesson A1']);
    await waitFor(() =>
      expect(calls).toContainEqual({
        path: 'lesson.reorder',
        input: {
          courseId: COURSE_ID,
          moduleId: 'm1',
          lessonIds: ['l2', 'l3', 'l1'],
        },
      }),
    );
    expect(calls.some(({ path }) => path === 'module.reorder')).toBe(false);
  });

  // dnd-kit has already moved the row on screen; the drop still counts.
  it('saves a drop released over no row, where dnd-kit sorted it to', async () => {
    const { calls } = renderModules({}, { 'lesson.reorder': () => [] });

    await drop('l1', 0, 2, null);

    expect(lessonTitles()).toEqual(['Lesson A2', 'Lesson A3', 'Lesson A1']);
    await waitFor(() =>
      expect(calls).toContainEqual({
        path: 'lesson.reorder',
        input: {
          courseId: COURSE_ID,
          moduleId: 'm1',
          lessonIds: ['l2', 'l3', 'l1'],
        },
      }),
    );
  });

  it('on CONFLICT reordering modules, puts the order back, says the course changed and reloads it', async () => {
    const { queryClient, optionsProxy } = renderModules(
      {},
      {
        'module.reorder': () => {
          throw new ApiError('CONFLICT', "The course's modules changed");
        },
      },
    );
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    await drop('m1', 0, 2, 'm3');

    expect(
      await screen.findByText(
        'This course changed while you were reordering its modules. It has been reloaded, so try again.',
      ),
    ).toBeInTheDocument();
    expect(moduleTitles()).toEqual(['Module A', 'Module B', 'Module C']);
    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({
        queryKey: optionsProxy.course.view.queryKey({ courseId: COURSE_ID }),
      }),
    );
  });

  it('on CONFLICT reordering lessons, puts the order back and says the module changed', async () => {
    renderModules(
      {},
      {
        'lesson.reorder': () => {
          throw new ApiError('CONFLICT', "The module's lessons changed");
        },
      },
    );

    await drop('l3', 2, 0, 'l1');

    expect(
      await screen.findByText(
        'This module changed while you were reordering its lessons. It has been reloaded, so try again.',
      ),
    ).toBeInTheDocument();
    expect(lessonTitles()).toEqual(['Lesson A1', 'Lesson A2', 'Lesson A3']);
  });

  it('shows any other failure as it came from the API', async () => {
    renderModules(
      {},
      {
        'lesson.reorder': () => {
          throw new ApiError('PRECONDITION_FAILED', 'Restore the module first');
        },
      },
    );

    await drop('l2', 1, 0, 'l1');

    const alert = (await screen.findByText('Restore the module first')).closest(
      '[role="alert"]',
    ) as HTMLElement | null;
    expect(
      alert ? within(alert).getByText("Couldn't reorder the lessons") : null,
    ).toBeInTheDocument();
  });

  describe('an assignment', () => {
    const assignmentModules = [
      module('m1', 'Module A', [
        {
          ...lesson('l1', 'Lesson A1'),
        },
        {
          lessonId: 'l2',
          kind: 'assignment' as const,
          title: 'Essay',
          visibility: 'hidden' as const,
          contentItems: [
            {
              contentItemId: 'ci2',
              type: 'assignment',
              title: 'Essay',
              body: '{"type":"doc","content":[{"type":"paragraph"}]}',
              maxPoints: 10,
              status: 'ready',
              visibility: 'visible' as const,
            },
          ],
        },
      ]),
    ];

    it('says Assignment, and names the assignment in its controls', () => {
      renderModules({ modules: assignmentModules });

      const row = screen.getByText('Essay').closest('article') as HTMLElement;
      expect(within(row).getByText('Assignment')).toBeInTheDocument();
      expect(within(row).queryByText('Lesson')).not.toBeInTheDocument();
      expect(
        within(row).getByRole('button', { name: 'Publish assignment Essay' }),
      ).toBeInTheDocument();
      expect(
        within(row).getByRole('button', { name: 'Edit assignment Essay' }),
      ).toBeInTheDocument();
      expect(
        within(row).getByRole('button', { name: 'Remove assignment Essay' }),
      ).toBeInTheDocument();
      expect(
        within(row).queryByRole('button', { name: /lesson Essay/ }),
      ).not.toBeInTheDocument();
    });

    it('links an upload assignment to its submissions', () => {
      renderModules({ modules: assignmentModules });

      expect(
        screen.getByRole('link', { name: 'Submissions for Essay' }),
      ).toHaveAttribute(
        'href',
        '/my-courses/course-1/assignments/ci2/submissions',
      );
    });

    it('has no submissions link on a quiz assignment or a lesson', () => {
      const [mod] = assignmentModules;
      renderModules({
        modules: [
          {
            ...mod,
            lessons: [
              mod.lessons[0],
              {
                ...mod.lessons[1],
                contentItems: [
                  { ...mod.lessons[1].contentItems[0], type: 'quiz' },
                ],
              },
            ],
          },
        ],
      });

      expect(screen.queryByRole('link', { name: /Submissions/ })).toBeNull();
    });

    it('offers no add-item buttons, nor a control for its item as text', () => {
      renderModules({ modules: assignmentModules });

      const row = screen.getByText('Essay').closest('article') as HTMLElement;
      for (const name of ['Video', 'Text', 'Quiz', 'File']) {
        expect(
          within(row).queryByRole('button', { name }),
        ).not.toBeInTheDocument();
      }
      expect(
        within(row).queryByRole('button', { name: /text Essay/ }),
      ).not.toBeInTheDocument();
    });

    it('leaves an ordinary lesson as it was', () => {
      renderModules({ modules: assignmentModules });

      const row = screen
        .getByText('Lesson A1')
        .closest('article') as HTMLElement;
      expect(within(row).getByText('Lesson')).toBeInTheDocument();
      expect(
        within(row).getByRole('button', { name: 'Video' }),
      ).toBeInTheDocument();
    });

    it('is added from "New assignment" beside "New lesson" in each module', () => {
      renderModules({ modules: assignmentModules });

      expect(
        screen.getByRole('button', { name: 'New assignment' }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'New lesson' }),
      ).toBeInTheDocument();
    });

    it('is not added to an archived course', () => {
      renderModules({ modules: assignmentModules, readOnly: true });

      expect(
        screen.queryByRole('button', { name: 'New assignment' }),
      ).not.toBeInTheDocument();
    });
  });
});

describe('CourseModules at phone width', () => {
  const longTitle = `${'Words that go on '.repeat(5)}end`.slice(0, 90);
  const longWord = 'x'.repeat(70);
  const longModules = [
    module('m1', longTitle, [lesson('l1', longWord)]),
    module('m2', 'Short'),
  ];

  it('lets a long module or lesson title wrap instead of pushing the controls off screen', () => {
    renderModules({ modules: longModules });

    for (const title of [longTitle, longWord]) {
      const element = screen.getByText(title);
      expect(element).toHaveClass('break-words');
      expect(element).toHaveClass('min-w-0');
    }
  });

  it('wraps the controls of a module and of a lesson', () => {
    renderModules({ modules: longModules });

    const moduleGroup = screen
      .getByRole('button', { name: `Edit module ${longTitle}` })
      .closest('div.flex-wrap');
    expect(moduleGroup).toHaveClass('flex', 'flex-wrap', 'gap-1');
    const lessonRow = screen.getByText(longWord).closest('article');
    const lessonGroup = within(lessonRow as HTMLElement)
      .getByRole('button', { name: `Edit lesson ${longWord}` })
      .closest('div.flex-wrap');
    expect(lessonGroup).toHaveClass('flex', 'flex-wrap', 'gap-1');
  });

  it('still names every control', () => {
    renderModules({ modules: longModules });

    expect(
      screen.getByRole('button', { name: `Remove module ${longTitle}` }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: `Remove lesson ${longWord}` }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: `Edit lesson ${longWord}` }),
    ).toBeInTheDocument();
  });

  it('lets the module header row shrink inside the card header grid, so a long word wraps', () => {
    renderModules({ modules: longModules });

    const row = screen
      .getByRole('button', { name: `Edit module ${longTitle}` })
      .closest('div.flex-wrap')?.parentElement;
    expect(row).toHaveClass('min-w-0');
  });
});
