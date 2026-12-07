/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { LoadingState } from '@discava/common-shadcn/components/loading-state';
import { StatusMessage } from '@discava/common-shadcn/components/status-message';
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from '@discava/common-shadcn/components/ui/alert';
import { Button } from '@discava/common-shadcn/components/ui/button';
import { usePageTitle } from '@discava/common-shadcn/hooks/use-page-title';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useCallback, useState } from 'react';
import { useAdminApi } from '../../api';
import { BrandingForm, type SavedBrand } from './-components/branding-form';

// The platform's logo and icon (and, as they arrive, name, share image and
// colour), seen by every visitor of every portal and public page.
export const Route = createFileRoute('/settings/branding')({
  component: BrandingSettings,
});

function BrandingSettings() {
  usePageTitle('Branding', 'Settings');
  const trpc = useAdminApi();
  const query = useQuery(trpc.branding.get.queryOptions());
  // Outside the form, which starts again from the saved brand after a save.
  const [justSaved, setJustSaved] = useState(false);
  // What the form started from. A background refetch that brings a revision
  // the form did not cause leaves it alone, so typed edits survive; only the
  // form's own save or an explicit Reload moves it.
  const [baseline, setBaseline] = useState<SavedBrand | null>(null);
  // Counts restarts, so Reload starts the form again even at the same revision.
  const [restarts, setRestarts] = useState(0);
  // Whether the form holds edits (or an upload) the admin has not saved.
  const [unsaved, setUnsaved] = useState(false);
  // The first data seen may be a stale cached revision (the admin shell keeps
  // `branding.get` warm), and a newer one follows from the mount refetch. With
  // nothing typed the form moves to it; with edits it stays, and says so.
  if (
    query.data &&
    (baseline === null || (!unsaved && query.data.revision > baseline.revision))
  ) {
    setBaseline(query.data);
  }
  const saved = baseline;
  const changedElsewhere =
    query.data !== undefined &&
    saved !== null &&
    query.data.revision > saved.revision;
  const { refetch } = query;
  const onReload = useCallback(async () => {
    const result = await refetch();
    if (result.data) {
      setBaseline(result.data);
      setRestarts((count) => count + 1);
    }
  }, [refetch]);
  const onSaved = useCallback((result: SavedBrand) => {
    setBaseline(result);
    setRestarts((count) => count + 1);
    setJustSaved(true);
  }, []);
  const onEdited = useCallback(() => setJustSaved(false), []);

  return (
    <section className="max-w-3xl space-y-6">
      <h1 className="text-balance text-2xl font-bold tracking-tight">
        Branding
      </h1>
      <p className="text-sm text-muted-foreground">
        Set how the platform looks to everyone who visits it. Changes reach
        visitors within 5 minutes of saving.
      </p>
      {query.isPending && <LoadingState label="Loading the branding…" />}
      {query.isError && (
        <ErrorAlert
          type="error"
          header="Couldn't load the branding"
          onRetry={() => query.refetch()}
        >
          {apiErrorMessage(query.error)}
        </ErrorAlert>
      )}
      {changedElsewhere && (
        // Not a live region of its own: the StatusMessage below announces it,
        // since a region inserted with its text is often not read out.
        <Alert role="group" aria-labelledby="branding-elsewhere-title">
          <AlertTitle id="branding-elsewhere-title">
            The branding was changed elsewhere
          </AlertTitle>
          <AlertDescription>
            Your edits stay here until you reload.
          </AlertDescription>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="col-start-2 mt-3 justify-self-start"
            onClick={() => {
              void onReload().then(() => {
                // The notice and the button go with the reload.
                const heading = document.querySelector<HTMLElement>('h1');
                if (heading) {
                  heading.tabIndex = -1;
                  heading.focus();
                }
              });
            }}
          >
            Reload
          </Button>
        </Alert>
      )}
      {saved && (
        <BrandingForm
          key={`${saved.revision}-${restarts}`}
          saved={saved}
          onReload={onReload}
          onSaved={onSaved}
          onEdited={onEdited}
          onUnsavedChange={setUnsaved}
          focusSave={justSaved}
        />
      )}
      <StatusMessage
        message={
          changedElsewhere
            ? 'The branding was changed elsewhere. Your edits stay here until you reload.'
            : ''
        }
        visuallyHidden
      />
      <StatusMessage
        message={
          justSaved ? 'Branding saved. Visitors see it within 5 minutes.' : ''
        }
        visuallyHidden
      />
      {justSaved && (
        // Shown for sighted users; the StatusMessage above is the announcement.
        <div aria-hidden="true">
          <ErrorAlert header="Branding saved">
            Branding saved. Visitors see it within 5 minutes.
          </ErrorAlert>
        </div>
      )}
    </section>
  );
}
