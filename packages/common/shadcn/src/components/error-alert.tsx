/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef } from 'react';
import { AlertDescription, AlertTitle, Alert as ShadcnAlert } from './ui/alert';
import { Button } from './ui/button';

type ErrorAlertType = 'info' | 'error';

export interface ErrorAlertProps {
  type?: ErrorAlertType;
  header: React.ReactNode;
  children: React.ReactNode;
  onRetry?: () => void;
  retryLabel?: string;
}

export const ErrorAlert: React.FC<ErrorAlertProps> = ({
  type = 'info',
  header,
  children,
  onRetry,
  retryLabel = 'Try again',
}) => {
  const variant = type === 'error' ? 'destructive' : 'default';
  const role = type === 'error' ? 'alert' : 'status';
  const retried = useRef(false);

  // Screens mount the alert only while their query is in error, so Try again
  // removes the button that holds focus. When that leaves focus on <body>,
  // move it to the page heading (what the user would reach next from the top).
  useEffect(
    () => () => {
      if (!retried.current) return;
      setTimeout(() => {
        const active = document.activeElement;
        if (active && active !== document.body) return;
        const heading = document.querySelector<HTMLElement>('h1');
        if (!heading) return;
        heading.tabIndex = -1;
        heading.classList.add('focus-visible:outline-none', 'outline-none');
        heading.focus();
      }, 0);
    },
    [],
  );

  return (
    <ShadcnAlert variant={variant} role={role}>
      <AlertTitle>{header}</AlertTitle>
      <AlertDescription>{children}</AlertDescription>
      {onRetry && (
        // Alert is a grid whose first column is the (zero-width) icon slot;
        // the button goes in the content column, under the description.
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="col-start-2 mt-3 justify-self-start"
          onClick={() => {
            retried.current = true;
            onRetry();
          }}
        >
          {retryLabel}
        </Button>
      )}
    </ShadcnAlert>
  );
};
