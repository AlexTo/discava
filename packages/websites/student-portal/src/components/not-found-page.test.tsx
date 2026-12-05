/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { router } from '../router';
import { renderWithCoreApi } from '../test/render-with-core-api';
import { NotFoundPage } from './not-found-page';

describe('the not-found page', () => {
  it('has one h1, a sentence and links home and to search', async () => {
    renderWithCoreApi(<NotFoundPage />, { signedIn: false });

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Page not found' }),
    ).toBeVisible();
    expect(screen.getAllByRole('heading')).toHaveLength(1);
    expect(screen.getByText("There's no page at this address.")).toBeVisible();
    expect(
      screen.getByRole('link', { name: 'Go to the home page' }),
    ).toHaveAttribute('href', '/');
    expect(
      screen.getByRole('link', { name: 'Search courses' }),
    ).toHaveAttribute('href', '/search');
  });

  it('sets the page title', async () => {
    renderWithCoreApi(<NotFoundPage />, { signedIn: false });

    await screen.findByRole('heading', { level: 1 });
    expect(document.title).toContain('Page not found');
  });

  it('is what the router shows for an unknown address', () => {
    expect(router.options.defaultNotFoundComponent).toBe(NotFoundPage);
  });
});
