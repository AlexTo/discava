/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef } from 'react';

/**
 * For a "Load more" button: once the next page is in, focus moves to the first
 * new item, since the button may go with the last page. Attach `list` to the
 * element whose children are the items and call `onLoadMore` as the button is
 * pressed.
 */
export function useFocusNewItems<T extends HTMLElement>(
  count: number,
  fetching: boolean,
) {
  const list = useRef<T>(null);
  const firstNew = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (firstNew.current === undefined || fetching) return;
    const target = list.current?.children[firstNew.current];
    firstNew.current = undefined;
    if (!(target instanceof HTMLElement)) return;
    const focusable =
      target.querySelector<HTMLElement>('a, button, [tabindex]') ?? target;
    if (focusable === target && !target.hasAttribute('tabindex')) {
      target.tabIndex = -1;
    }
    focusable.focus();
  }, [count, fetching]);
  return {
    list,
    onLoadMore: () => {
      firstNew.current = count;
    },
  };
}
