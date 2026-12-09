/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { PendingButton } from '@discava/common-shadcn/components/pending-button';
import { RichTextView } from '@discava/common-shadcn/components/rich-text-view';
import { Button } from '@discava/common-shadcn/components/ui/button';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useInstructorApi } from '../../../../../../api';
import { formatDateTime } from '../../../../../../lib/date-time';
import { AnnouncementForm } from './announcement-form';
import { DeleteAnnouncementDialog } from './delete-announcement-dialog';

/**
 * A course's announcements: the form to post one, and the list with edit and
 * delete on each. A draft course has no form until it is published. Not read-only for an archived course, which only loses the
 * form: its announcements can still be corrected or removed.
 */
export function AnnouncementsSection({
  courseId,
  archived,
  draft = false,
}: {
  courseId: string;
  archived: boolean;
  // Not published yet: no one is enrolled to read an announcement.
  draft?: boolean;
}) {
  const trpc = useInstructorApi();
  const [editingId, setEditingId] = useState<string>();
  // The item whose Edit button takes focus once its edit form has closed.
  const [focusEditId, setFocusEditId] = useState<string>();
  // Where the page after the one just fetched begins, while "Load more" is
  // pending: the first new item takes focus if that was the last page.
  const [loadingFrom, setLoadingFrom] = useState<number>();
  const editButtons = useRef(new Map<string, HTMLButtonElement>());
  const query = useInfiniteQuery(
    trpc.announcement.list.infiniteQueryOptions(
      { courseId },
      { getNextPageParam: (lastPage) => lastPage.cursor },
    ),
  );
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];

  useEffect(() => {
    if (focusEditId && !editingId) {
      editButtons.current.get(focusEditId)?.focus();
      setFocusEditId(undefined);
    }
  }, [focusEditId, editingId]);

  useEffect(() => {
    if (loadingFrom === undefined || query.isFetchingNextPage) return;
    if (!query.hasNextPage) {
      const first = items[loadingFrom];
      if (first) {
        editButtons.current.get(first.announcementId)?.focus();
      } else {
        document.getElementById('announcements')?.focus();
      }
    }
    setLoadingFrom(undefined);
  }, [loadingFrom, query.isFetchingNextPage, query.hasNextPage, items]);

  const focusAfterDelete = (announcementId: string) => {
    const index = items.findIndex(
      (item) => item.announcementId === announcementId,
    );
    const next = items[index + 1];
    if (next) {
      editButtons.current.get(next.announcementId)?.focus();
    } else {
      document.getElementById('announcements')?.focus();
    }
  };

  return (
    <div className="space-y-6">
      {archived ? (
        <p className="text-sm text-muted-foreground">
          Archived courses can't have new announcements.
        </p>
      ) : draft ? (
        <p className="text-sm text-muted-foreground">
          Publish the course to post announcements.
        </p>
      ) : (
        <AnnouncementForm courseId={courseId} />
      )}

      {query.isPending ? (
        <p className="text-sm text-muted-foreground">Loading announcements…</p>
      ) : query.isError ? (
        <ErrorAlert
          type="error"
          header="Couldn't load the announcements"
          onRetry={() => query.refetch()}
        >
          {apiErrorMessage(query.error, "Couldn't load the announcements.")}
        </ErrorAlert>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">No announcements yet.</p>
      ) : (
        <>
          <ul className="divide-y rounded-xl border">
            {items.map((item) => (
              <li key={item.announcementId} className="space-y-2 p-4">
                {editingId === item.announcementId ? (
                  <AnnouncementForm
                    courseId={courseId}
                    announcement={item}
                    onDone={() => {
                      setEditingId(undefined);
                      setFocusEditId(item.announcementId);
                    }}
                  />
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="text-balance font-medium break-words">
                          {item.title}
                        </h3>
                        <p className="text-xs text-muted-foreground">
                          <time
                            dateTime={item.createdAt}
                            title={formatDateTime(item.createdAt)}
                          >
                            {formatDateTime(item.createdAt)}
                          </time>
                          {item.editedAt ? (
                            <>
                              {' '}
                              ·{' '}
                              <time
                                dateTime={item.editedAt}
                                title={formatDateTime(item.editedAt)}
                              >
                                edited {formatDateTime(item.editedAt)}
                              </time>
                            </>
                          ) : null}
                        </p>
                      </div>
                      <div className="flex shrink-0 gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={`Edit ${item.title}`}
                          ref={(element) => {
                            if (element) {
                              editButtons.current.set(
                                item.announcementId,
                                element,
                              );
                            } else {
                              editButtons.current.delete(item.announcementId);
                            }
                          }}
                          onClick={() => setEditingId(item.announcementId)}
                        >
                          Edit
                        </Button>
                        <DeleteAnnouncementDialog
                          courseId={courseId}
                          announcementId={item.announcementId}
                          title={item.title}
                          onDeleted={() =>
                            focusAfterDelete(item.announcementId)
                          }
                          trigger={
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              aria-label={`Delete ${item.title}`}
                            >
                              Delete
                            </Button>
                          }
                        />
                      </div>
                    </div>
                    <RichTextView value={item.body} />
                  </>
                )}
              </li>
            ))}
          </ul>
          {query.hasNextPage ? (
            <PendingButton
              variant="outline"
              pending={query.isFetchingNextPage}
              pendingLabel="Loading…"
              onClick={() => {
                setLoadingFrom(items.length);
                query.fetchNextPage();
              }}
            >
              Load more
            </PendingButton>
          ) : null}
        </>
      )}
    </div>
  );
}
