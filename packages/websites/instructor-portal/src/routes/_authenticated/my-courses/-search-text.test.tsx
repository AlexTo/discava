/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import type { Handler } from '@discava/common-web-utils/testing';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderRoute } from '../../../test/render-routes';

// The real router, so the address is parsed and written as the browser's is.
const handlers: Record<string, Handler> = {
  'notification.unreadCount': () => ({ count: 0 }),
  'course.listByInstructor': () => ({ items: [], cursor: null }),
};

describe('My courses search text in the address', () => {
  it.each(['2024', '3.10', '1e3', 'null', 'true'])(
    'opens ?q=%s with the search box holding that text',
    async (text) => {
      const { router } = renderRoute(`/my-courses?q=${text}`, handlers);

      expect(await screen.findByLabelText('Search courses')).toHaveValue(text);
      expect(router.state.location.search).toEqual({ q: text });
      expect(router.state.location.searchStr).toBe(`?q=${text}`);
    },
  );

  it('writes typed digits to the address without JSON quotes', async () => {
    const { router } = renderRoute('/my-courses', handlers);
    const box = await screen.findByLabelText('Search courses');

    await userEvent.type(box, '2024');

    await waitFor(() =>
      expect(router.state.location.searchStr).toBe('?q=2024'),
    );
  });
});
