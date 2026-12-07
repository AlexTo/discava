/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { type CatalogueFilters, NO_FILTERS } from '../lib/catalogue-filters';
import { ApiError, renderWithCoreApi } from '../test/render-with-core-api';
import { CatalogueResults } from './catalogue-results';

const facets = {
  categories: [],
  tags: [{ value: 'sql', count: 2 }],
  levels: [
    { value: 'beginner', count: 2 },
    { value: 'advanced', count: 1 },
  ],
  languages: [],
  durationBands: [],
};

const page = (title: string) => ({
  items: [{ courseId: title, title, tags: [] }],
  cursor: null,
  total: 1,
  facets,
});

function Harness({ initial = NO_FILTERS }: { initial?: CatalogueFilters }) {
  const [filters, setFilters] = useState(initial);
  return <CatalogueResults filters={filters} onFiltersChange={setFilters} />;
}

describe('CatalogueResults filters', () => {
  it('keeps the panel, focus and results while a filter change loads', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { calls, user } = renderWithCoreApi(<Harness />, {
      signedIn: false,
      handlers: {
        'course.publicSearch': async (input) => {
          if ((input as { levels?: string[] }).levels) {
            await gate;
            return page('Filtered');
          }
          return page('Everything');
        },
      },
    });

    const checkbox = await screen.findByRole('checkbox', {
      name: /Beginner/,
    });
    checkbox.focus();
    await user.keyboard(' ');

    // The second response is pending: the panel and the old results stay.
    await waitFor(() =>
      expect(document.querySelector('[aria-busy="true"]')).not.toBeNull(),
    );
    expect(screen.getByRole('checkbox', { name: /Beginner/ })).toBe(checkbox);
    expect(screen.getByText('Everything')).toBeInTheDocument();
    expect(document.querySelector('[aria-busy="true"]')).toHaveClass(
      'opacity-60',
    );

    release();
    expect(await screen.findByText('Filtered')).toBeInTheDocument();
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
    expect(document.activeElement).toBe(checkbox);
    expect(
      calls.filter(({ path }) => path === 'course.publicSearch').at(-1)?.input,
    ).toEqual({ levels: ['beginner'], limit: 12, direction: 'forward' });
  });

  it('counts the matches, not just the courses loaded so far', async () => {
    const { user } = renderWithCoreApi(<Harness />, {
      signedIn: false,
      handlers: {
        'course.publicSearch': (input) =>
          (input as { cursor?: number }).cursor === undefined
            ? { ...page('First'), cursor: 1, total: 2 }
            : { ...page('Second'), total: 2 },
      },
    });

    expect(await screen.findByText('1 of 2 courses')).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: /Load more/ }));
    expect(await screen.findByText('2 courses')).toBeInTheDocument();
  });

  it('shows how many filters are active on the Filters trigger', async () => {
    renderWithCoreApi(
      <Harness
        initial={{
          ...NO_FILTERS,
          levels: ['beginner'],
          tags: ['sql'],
        }}
      />,
      {
        signedIn: false,
        handlers: { 'course.publicSearch': () => page('Everything') },
      },
    );

    const trigger = await screen.findByRole('button', { name: /Filters/ });
    expect(trigger).toHaveTextContent('Filters');
    expect(trigger).toHaveTextContent('2 active');
  });

  it('shows no count when no filter is set', async () => {
    renderWithCoreApi(<Harness />, {
      signedIn: false,
      handlers: { 'course.publicSearch': () => page('Everything') },
    });

    const trigger = await screen.findByRole('button', { name: /Filters/ });
    expect(trigger).not.toHaveTextContent('active');
  });

  it('toggles a checkbox from its count, and keeps its accessible name', async () => {
    const { user } = renderWithCoreApi(<Harness />, {
      signedIn: false,
      handlers: { 'course.publicSearch': () => page('Everything') },
    });

    const checkbox = await screen.findByRole('checkbox', {
      name: 'Beginner (2)',
    });
    expect(checkbox).not.toBeChecked();
    await user.click(
      within(
        screen
          .getByText('Beginner', { exact: false })
          .closest('label') as HTMLElement,
      ).getByText('(2)'),
    );
    await waitFor(() =>
      expect(
        screen.getByRole('checkbox', { name: 'Beginner (2)' }),
      ).toBeChecked(),
    );
  });

  it('stops offering more tags once the API limit is reached', async () => {
    const tags = Array.from({ length: 10 }, (_, index) => `tag${index}`);
    const { user } = renderWithCoreApi(<Harness />, {
      signedIn: false,
      handlers: {
        'course.publicSearch': () => ({
          ...page('Everything'),
          facets: {
            ...facets,
            tags: tags.map((value) => ({ value, count: 1 })),
          },
        }),
      },
    });

    for (const tag of tags.slice(0, 8)) {
      await user.click(
        await screen.findByRole('checkbox', { name: `${tag} (1)` }),
      );
    }
    await waitFor(() =>
      expect(screen.getByRole('checkbox', { name: 'tag8 (1)' })).toBeDisabled(),
    );
    expect(screen.getByRole('checkbox', { name: 'tag9 (1)' })).toBeDisabled();
    // A ticked one stays enabled so it can be unticked.
    expect(screen.getByRole('checkbox', { name: 'tag0 (1)' })).toBeEnabled();
    expect(screen.getByText('Up to 8 at a time.')).toBeInTheDocument();
  });

  it('keeps the filters and a way to clear them when a search fails', async () => {
    const { user } = renderWithCoreApi(<Harness />, {
      signedIn: false,
      handlers: {
        'course.publicSearch': (input) => {
          if ((input as { levels?: string[] }).levels) {
            throw new ApiError('BAD_REQUEST', 'Not valid');
          }
          return page('Everything');
        },
      },
    });

    await user.click(await screen.findByRole('checkbox', { name: /Beginner/ }));
    expect(
      await screen.findByText(/Couldn't search courses/),
    ).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Beginner/ })).toBeChecked();

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(await screen.findByText('Everything')).toBeInTheDocument();
  });
});
