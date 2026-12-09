/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { LoadingState } from '@discava/common-shadcn/components/loading-state';
import { PendingButton } from '@discava/common-shadcn/components/pending-button';
import {
  StatusMessage,
  useStatusMessage,
} from '@discava/common-shadcn/components/status-message';
import { Button } from '@discava/common-shadcn/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@discava/common-shadcn/components/ui/dialog';
import { Label } from '@discava/common-shadcn/components/ui/label';
import { Textarea } from '@discava/common-shadcn/components/ui/textarea';
import { useDiscardGuard } from '@discava/common-shadcn/hooks/use-discard-guard';
import { useReturnFocus } from '@discava/common-shadcn/hooks/use-return-focus';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useInstructorApi } from '../../../../../../api';
import { formatDate } from '../../../../../../lib/date-time';

export const NOTE_MAX = 500;

type Reason = 'academic-integrity' | 'issued-in-error' | 'other';

const REASONS: { value: Reason; label: string }[] = [
  { value: 'academic-integrity', label: 'Academic integrity' },
  { value: 'issued-in-error', label: 'Issued in error' },
  { value: 'other', label: 'Other' },
];

const reasonLabel = (reason: string | undefined) =>
  reason === 'refunded'
    ? 'Order refunded'
    : (REASONS.find((r) => r.value === reason)?.label ?? 'Other');

interface Row {
  certificateId: string;
  learnerName: string;
  status: 'valid' | 'revoked';
  revokedAt?: string;
  revocationReason?: string;
  revokedByRole?: 'instructor' | 'admin';
  canRestore: boolean;
}

// Asks for a reason, then revokes. A failed call keeps the dialog open with
// what was typed.
function RevokeDialog({
  courseId,
  row,
  onClose,
  onDone,
  focusAfterClose,
}: {
  courseId: string;
  row: Row | undefined;
  onClose: () => void;
  onDone: () => void;
  /** Places focus after a success; returns true when it did. */
  focusAfterClose: (event: Event) => boolean;
}) {
  const returnFocus = useReturnFocus(row !== undefined);
  const trpc = useInstructorApi();
  const queryClient = useQueryClient();
  const revoke = useMutation(trpc.certificate.revoke.mutationOptions());
  const [reason, setReason] = useState<Reason>('academic-integrity');
  const [note, setNote] = useState('');
  const [noteProblem, setNoteProblem] = useState<string | null>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);

  const close = () => {
    setReason('academic-integrity');
    setNote('');
    setNoteProblem(null);
    revoke.reset();
    onClose();
  };
  const submit = async () => {
    if (!row || revoke.isPending) {
      return;
    }
    if (reason === 'other' && note.trim() === '') {
      setNoteProblem('Add a note explaining why, when the reason is Other.');
      noteRef.current?.focus();
      return;
    }
    setNoteProblem(null);
    try {
      await revoke.mutateAsync({
        courseId,
        certificateId: row.certificateId,
        reason,
        ...(note.trim() !== '' && { note: note.trim() }),
      });
    } catch {
      // Shown in the dialog.
      return;
    }
    onDone();
    close();
    void queryClient.invalidateQueries(trpc.certificate.pathFilter());
  };

  const { contentProps, requestClose, confirmation } = useDiscardGuard({
    dirty: reason !== 'academic-integrity' || note !== '',
    discard: close,
  });

  return (
    <Dialog
      open={row !== undefined}
      onOpenChange={(open) => !open && requestClose()}
    >
      <DialogContent
        className="sm:max-w-lg"
        {...contentProps}
        onCloseAutoFocus={(event) => {
          if (!focusAfterClose(event)) {
            returnFocus.onCloseAutoFocus(event);
          }
        }}
      >
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>Revoke certificate</DialogTitle>
            <DialogDescription>
              The public page will say this certificate has been revoked, and
              the student will be told.
            </DialogDescription>
          </DialogHeader>

          {revoke.isError && (
            <ErrorAlert type="error" header="Couldn't revoke the certificate">
              {apiErrorMessage(revoke.error)}
            </ErrorAlert>
          )}

          <div className="space-y-2">
            <Label htmlFor="revoke-reason">Reason</Label>
            <select
              id="revoke-reason"
              className="h-9 w-full rounded-md border bg-transparent px-3 text-sm"
              value={reason}
              onChange={(event) => setReason(event.target.value as Reason)}
            >
              {REASONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <div className="flex items-baseline justify-between">
              <Label htmlFor="revoke-note">Note</Label>
              <span
                id="revoke-note-count"
                className="text-xs text-muted-foreground"
              >{`${note.length}/${NOTE_MAX}`}</span>
            </div>
            <Textarea
              id="revoke-note"
              ref={noteRef}
              value={note}
              maxLength={NOTE_MAX}
              rows={3}
              aria-invalid={noteProblem !== null || undefined}
              aria-describedby={
                noteProblem !== null
                  ? 'revoke-note-error revoke-note-count'
                  : 'revoke-note-help revoke-note-count'
              }
              onChange={(event) => setNote(event.target.value)}
            />
            {noteProblem !== null ? (
              <p id="revoke-note-error" className="text-sm text-destructive">
                {noteProblem}
              </p>
            ) : (
              <p
                id="revoke-note-help"
                className="text-xs text-muted-foreground"
              >
                Required when the reason is Other.
              </p>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <PendingButton
              type="submit"
              variant="destructive"
              pending={revoke.isPending}
              pendingLabel="Revoking…"
            >
              Revoke certificate
            </PendingButton>
          </DialogFooter>
        </form>
        {confirmation}
      </DialogContent>
    </Dialog>
  );
}

function RestoreDialog({
  courseId,
  row,
  onClose,
  onDone,
  focusAfterClose,
}: {
  courseId: string;
  row: Row | undefined;
  onClose: () => void;
  onDone: () => void;
  /** Places focus after a success; returns true when it did. */
  focusAfterClose: (event: Event) => boolean;
}) {
  const returnFocus = useReturnFocus(row !== undefined);
  const trpc = useInstructorApi();
  const queryClient = useQueryClient();
  const restore = useMutation(trpc.certificate.restore.mutationOptions());

  const close = () => {
    restore.reset();
    onClose();
  };
  const submit = async () => {
    if (!row || restore.isPending) {
      return;
    }
    try {
      await restore.mutateAsync({
        courseId,
        certificateId: row.certificateId,
      });
    } catch {
      return;
    }
    onDone();
    close();
    void queryClient.invalidateQueries(trpc.certificate.pathFilter());
  };

  return (
    <Dialog open={row !== undefined} onOpenChange={(open) => !open && close()}>
      <DialogContent
        className="sm:max-w-lg"
        onCloseAutoFocus={(event) => {
          if (!focusAfterClose(event)) {
            returnFocus.onCloseAutoFocus(event);
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>Restore certificate</DialogTitle>
          <DialogDescription>
            {`${row?.learnerName ?? 'The student'}'s certificate will be valid again, with the same ID, and the student will be told.`}
          </DialogDescription>
        </DialogHeader>
        {restore.isError && (
          <ErrorAlert type="error" header="Couldn't restore the certificate">
            {apiErrorMessage(restore.error)}
          </ErrorAlert>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={close}>
            Cancel
          </Button>
          <PendingButton
            type="button"
            pending={restore.isPending}
            pendingLabel="Restoring…"
            onClick={() => void submit()}
          >
            Restore certificate
          </PendingButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function History({
  courseId,
  certificateId,
}: {
  courseId: string;
  certificateId: string;
}) {
  const trpc = useInstructorApi();
  const query = useQuery(
    trpc.certificate.history.queryOptions({ courseId, certificateId }),
  );

  if (query.isPending) {
    return <LoadingState label="Loading the history…" />;
  }
  if (query.isError) {
    return (
      <ErrorAlert
        type="error"
        header="Couldn't load the history"
        onRetry={() => void query.refetch()}
      >
        {apiErrorMessage(query.error)}
      </ErrorAlert>
    );
  }
  if (query.data.length === 0) {
    return <p className="text-sm text-muted-foreground">No history.</p>;
  }
  return (
    <ul className="space-y-1 text-sm">
      {query.data.map((event) => (
        <li key={`${event.type}-${event.occurredAt}`}>
          {`${event.type === 'revoked' ? 'Revoked' : 'Restored'} on ${formatDate(event.occurredAt)} by ${event.actorName}`}
          {event.reason ? `. Reason: ${reasonLabel(event.reason)}` : ''}
          {event.note ? `. Note: ${event.note}` : ''}
        </li>
      ))}
    </ul>
  );
}

const statusText = (row: Row) =>
  row.status === 'revoked'
    ? `Revoked on ${row.revokedAt ? formatDate(row.revokedAt) : ''}: ${reasonLabel(row.revocationReason)}`
    : 'Valid';

/**
 * The course's certificates, newest first: revoke one, restore one the
 * instructor revoked, and read what happened to it.
 */
export function CourseCertificatesList({ courseId }: { courseId: string }) {
  const trpc = useInstructorApi();
  const [revoking, setRevoking] = useState<Row>();
  const [restoring, setRestoring] = useState<Row>();
  const [open, setOpen] = useState<string>();
  const [announcement, announce] = useStatusMessage();
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  // The button that replaces the one used, once the list has refetched.
  const focusNext = useRef<{ id: string; kind: 'revoke' | 'restore' }>(
    undefined,
  );
  const query = useInfiniteQuery(
    trpc.certificate.list.infiniteQueryOptions(
      { courseId },
      { getNextPageParam: (lastPage) => lastPage.nextCursor },
    ),
  );
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  // Set when Load more is used: the first row it adds takes focus, since the
  // button may be gone once the last page is in.
  const loadMore = async () => {
    const before = items.length;
    const result = await query.fetchNextPage();
    const added = result.data?.pages.flatMap((page) => page.items) ?? [];
    const first = added[before];
    if (first) {
      setFocusRow(first.certificateId);
    }
  };
  const [focusRow, setFocusRow] = useState<string>();
  useEffect(() => {
    if (focusRow) {
      buttons.current.get(`history-${focusRow}`)?.focus();
      setFocusRow(undefined);
    }
  }, [focusRow]);

  const placeFocus = () => {
    const next = focusNext.current;
    const button = next && buttons.current.get(`${next.kind}-${next.id}`);
    if (button) {
      focusNext.current = undefined;
      button.focus();
    }
  };
  useEffect(placeFocus);
  const focusAfterClose = (event: Event) => {
    if (!focusNext.current) {
      return false;
    }
    event.preventDefault();
    placeFocus();
    return true;
  };
  const track = (key: string) => (element: HTMLButtonElement | null) => {
    if (element) {
      buttons.current.set(key, element);
    } else {
      buttons.current.delete(key);
    }
  };

  return (
    <section className="space-y-3">
      <h3 id={`certificates-heading-${courseId}`} className="font-medium">
        Issued certificates
      </h3>
      {query.isPending && <LoadingState label="Loading certificates…" />}
      {query.isError && (
        <ErrorAlert
          type="error"
          header="Couldn't load the certificates"
          onRetry={() => void query.refetch()}
        >
          {apiErrorMessage(query.error)}
        </ErrorAlert>
      )}
      {query.data && items.length === 0 && (
        <p className="text-sm text-muted-foreground">No certificates yet</p>
      )}
      {items.length > 0 && (
        <div className="rounded-xl border">
          <table role="table" className="block w-full text-sm sm:table">
            <thead
              role="rowgroup"
              className="hidden text-left text-xs text-muted-foreground sm:table-header-group"
            >
              <tr role="row">
                <th role="columnheader" className="p-3 font-medium">
                  Learner
                </th>
                <th role="columnheader" className="p-3 font-medium">
                  Certificate ID
                </th>
                <th role="columnheader" className="p-3 font-medium">
                  Completed
                </th>
                <th role="columnheader" className="p-3 font-medium">
                  Status
                </th>
                <th role="columnheader" className="p-3 font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody
              role="rowgroup"
              className="block divide-y sm:table-row-group"
            >
              {items.map((item) => (
                <tr
                  role="row"
                  key={item.certificateId}
                  className="block space-y-1 p-3 align-top sm:table-row sm:space-y-0 sm:p-0"
                >
                  <td
                    role="cell"
                    className="block break-words p-0 font-medium sm:table-cell sm:p-3 sm:font-normal"
                  >
                    {item.learnerName}
                  </td>
                  <td
                    role="cell"
                    className="block break-all p-0 font-mono sm:table-cell sm:p-3"
                  >
                    <span className="block font-sans font-medium sm:hidden">
                      Certificate ID
                    </span>
                    {item.certificateId}
                  </td>
                  <td role="cell" className="block p-0 sm:table-cell sm:p-3">
                    <span className="block font-medium sm:hidden">
                      Completed
                    </span>
                    {formatDate(item.completedAt)}
                  </td>
                  <td role="cell" className="block p-0 sm:table-cell sm:p-3">
                    <span className="block font-medium sm:hidden">Status</span>
                    <p>{statusText(item)}</p>
                    {item.status === 'revoked' &&
                      item.revokedByRole === 'admin' && (
                        <p className="text-muted-foreground">
                          Revoked by an administrator
                        </p>
                      )}
                    {open === item.certificateId && (
                      <div className="mt-2">
                        <History
                          courseId={courseId}
                          certificateId={item.certificateId}
                        />
                      </div>
                    )}
                  </td>
                  <td
                    role="cell"
                    className="block p-0 pt-2 sm:table-cell sm:p-3"
                  >
                    <div className="flex flex-wrap gap-2 sm:justify-end">
                      <Button
                        ref={track(`history-${item.certificateId}`)}
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`${open === item.certificateId ? 'Hide' : 'Show'} history for ${item.learnerName}`}
                        onClick={() =>
                          setOpen(
                            open === item.certificateId
                              ? undefined
                              : item.certificateId,
                          )
                        }
                      >
                        {open === item.certificateId
                          ? 'Hide history'
                          : 'History'}
                      </Button>
                      {item.status === 'valid' && (
                        <Button
                          ref={track(`revoke-${item.certificateId}`)}
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={`Revoke ${item.learnerName}'s certificate`}
                          onClick={() => setRevoking(item)}
                        >
                          Revoke
                        </Button>
                      )}
                      {item.status === 'revoked' && item.canRestore && (
                        <Button
                          ref={track(`restore-${item.certificateId}`)}
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={`Restore ${item.learnerName}'s certificate`}
                          onClick={() => setRestoring(item)}
                        >
                          Restore
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {query.hasNextPage && (
        <PendingButton
          variant="outline"
          pending={query.isFetchingNextPage}
          pendingLabel="Loading…"
          onClick={() => void loadMore()}
        >
          Load more
        </PendingButton>
      )}
      <RevokeDialog
        courseId={courseId}
        row={revoking}
        onClose={() => setRevoking(undefined)}
        onDone={() => {
          if (revoking) {
            focusNext.current = { id: revoking.certificateId, kind: 'restore' };
            // Names the learner so a second revoke is announced again.
            announce(`${revoking.learnerName}'s certificate revoked.`);
          }
        }}
        focusAfterClose={focusAfterClose}
      />
      <RestoreDialog
        courseId={courseId}
        row={restoring}
        onClose={() => setRestoring(undefined)}
        onDone={() => {
          if (restoring) {
            focusNext.current = { id: restoring.certificateId, kind: 'revoke' };
            announce(`${restoring.learnerName}'s certificate restored.`);
          }
        }}
        focusAfterClose={focusAfterClose}
      />
      <StatusMessage {...announcement} visuallyHidden />
    </section>
  );
}
