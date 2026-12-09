/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { Badge } from '@discava/common-shadcn/components/ui/badge';
import { Button } from '@discava/common-shadcn/components/ui/button';
import { Card } from '@discava/common-shadcn/components/ui/card';
import { Checkbox } from '@discava/common-shadcn/components/ui/checkbox';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@discava/common-shadcn/components/ui/collapsible';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@discava/common-shadcn/components/ui/dialog';
import { Input } from '@discava/common-shadcn/components/ui/input';
import { Label } from '@discava/common-shadcn/components/ui/label';
import {
  RadioGroup,
  RadioGroupItem,
} from '@discava/common-shadcn/components/ui/radio-group';
import {
  ToggleGroup,
  ToggleGroupItem,
} from '@discava/common-shadcn/components/ui/toggle-group';
import { cn } from '@discava/common-shadcn/lib/utils';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  CirclePlus,
  GripVertical,
  Trash2,
  X,
} from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { RichTextEditor } from '../../rich-text-editor';
import {
  EMPTY_DOC,
  MAX_OPTIONS,
  MIN_OPTIONS,
  newOption,
  plainText,
  type QuestionKind,
  type QuestionState,
} from './quiz-form';
import { questionHeaderId } from './use-quiz-builder-state';

const move = <T,>(items: T[], from: number, to: number) => {
  const next = items.slice();
  next.splice(to, 0, next.splice(from, 1)[0]);
  return next;
};

export function QuestionCard({
  question,
  number,
  expanded,
  onToggle,
  onChange,
  onRemove,
  canRemove,
  problems,
  readOnly,
  handle,
}: {
  question: QuestionState;
  // 1-based position, for labels: "Question 2".
  number: number;
  expanded: boolean;
  onToggle: () => void;
  onChange: (question: QuestionState) => void;
  onRemove: () => void;
  // A quiz needs at least one question, so the last one can't be removed.
  canRemove: boolean;
  // What's wrong with it, shown once the instructor has tried to save.
  problems: string[];
  readOnly: boolean;
  // The drag handle for reordering questions, or nothing.
  handle?: ReactNode;
}) {
  const label = `Question ${number}`;
  const [keepChoice, setKeepChoice] = useState<string>();
  const [askWhichToKeep, setAskWhichToKeep] = useState(false);
  const update = (change: Partial<QuestionState>) =>
    onChange({ ...question, ...change });

  const fieldsetRef = useRef<HTMLFieldSetElement>(null);
  // A live region of its own, not role=status: there is one per open card.
  const [announcement, announce] = useState('');
  // Where focus goes once the change has rendered; the control that had it is
  // gone or disabled by then.
  const focusAfter = useRef<(() => HTMLElement | null | undefined) | null>(
    null,
  );
  useEffect(() => {
    const find = focusAfter.current;
    focusAfter.current = null;
    find?.()?.focus();
  });
  const inRow = (optionId: string, selector: string) =>
    fieldsetRef.current?.querySelector<HTMLElement>(
      `[data-option-id="${optionId}"] ${selector}`,
    );

  const moveOption = (index: number, by: -1 | 1) => {
    const { optionId } = question.options[index];
    // Keep focus on the button just used, or on the other one when moving to
    // an end disables it.
    focusAfter.current = () =>
      inRow(
        optionId,
        `[data-move="${by === -1 ? 'up' : 'down'}"]:not(:disabled)`,
      ) ?? inRow(optionId, '[data-move]:not(:disabled)');
    announce(
      `Option ${index + 1} moved to position ${index + 1 + by} of ${question.options.length}`,
    );
    update({ options: move(question.options, index, index + by) });
  };

  const setKind = (kind: QuestionKind) => {
    if (kind === question.kind) {
      return;
    }
    const correct = question.options.filter(({ optionId }) =>
      question.correct.includes(optionId),
    );
    // Single choice has exactly one correct option: ask which to keep.
    if (kind === 'single' && correct.length > 1) {
      setKeepChoice(correct[0].optionId);
      setAskWhichToKeep(true);
      return;
    }
    update({ kind });
  };

  const setCorrect = (optionId: string, checked: boolean) =>
    update({
      correct:
        question.kind === 'single'
          ? checked
            ? [optionId]
            : []
          : checked
            ? [...question.correct, optionId]
            : question.correct.filter((id) => id !== optionId),
    });

  const setOption = (index: number, text: string) =>
    update({
      options: question.options.map((option, i) =>
        i === index ? { ...option, text } : option,
      ),
    });

  const removeOption = (index: number) => {
    const { optionId } = question.options[index];
    // The option that took its place, else the one before it.
    const neighbour =
      question.options[index + 1] ?? question.options[index - 1];
    focusAfter.current = () =>
      neighbour
        ? inRow(neighbour.optionId, 'input[data-option-text]')
        : fieldsetRef.current?.querySelector<HTMLElement>('[data-add]');
    update({
      options: question.options.filter((_, i) => i !== index),
      correct: question.correct.filter((id) => id !== optionId),
    });
  };

  const summary = plainText(question.prompt) || 'No question written yet';

  // Which fields the problems are about, for aria-invalid. The list of
  // problems has an id the invalid fields are described by.
  const problemsId = `${question.questionId}-problems`;
  const promptInvalid = problems.includes('Write the question.');
  const correctInvalid = problems.some((problem) =>
    problem.startsWith('Mark '),
  );
  const describedBy = problems.length > 0 ? problemsId : undefined;

  // Each option with its correct marker: a radio (inside the RadioGroup below)
  // for single choice, a checkbox for multiple.
  const options = (
    <ol className="space-y-2">
      {question.options.map((option, index) => (
        <li
          key={option.optionId}
          data-option-id={option.optionId}
          className="flex items-center gap-2"
        >
          {question.kind === 'single' ? (
            <RadioGroupItem
              value={option.optionId}
              aria-label={`Option ${index + 1} is correct`}
              aria-invalid={correctInvalid}
              aria-describedby={correctInvalid ? describedBy : undefined}
            />
          ) : (
            <Checkbox
              checked={question.correct.includes(option.optionId)}
              onCheckedChange={(checked) =>
                setCorrect(option.optionId, checked === true)
              }
              disabled={readOnly}
              aria-label={`Option ${index + 1} is correct`}
              aria-invalid={correctInvalid}
              aria-describedby={correctInvalid ? describedBy : undefined}
            />
          )}
          <Input
            value={option.text}
            data-option-text
            onChange={(event) => setOption(index, event.target.value)}
            aria-label={`Option ${index + 1}`}
            placeholder={`Option ${index + 1}`}
            maxLength={500}
            aria-invalid={!option.text.trim() && problems.length > 0}
            aria-describedby={
              !option.text.trim() && problems.length > 0
                ? describedBy
                : undefined
            }
          />
          {!readOnly && (
            <>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Move option ${index + 1} up`}
                data-move="up"
                disabled={index === 0}
                onClick={() => moveOption(index, -1)}
              >
                <ArrowUp />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Move option ${index + 1} down`}
                data-move="down"
                disabled={index === question.options.length - 1}
                onClick={() => moveOption(index, 1)}
              >
                <ArrowDown />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove option ${index + 1}`}
                disabled={question.options.length <= MIN_OPTIONS}
                onClick={() => removeOption(index)}
              >
                <X />
              </Button>
            </>
          )}
        </li>
      ))}
    </ol>
  );

  return (
    <Collapsible open={expanded} onOpenChange={onToggle} asChild>
      <Card
        className={cn(
          'min-w-0 gap-0 py-0',
          problems.length > 0 && 'border-destructive/60',
        )}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2 px-3 py-2 sm:flex-nowrap">
          {handle}
          <span className="shrink-0 text-sm font-semibold">{label}</span>
          <Badge variant="outline" className="text-[10px]">
            {question.kind === 'single' ? 'Single choice' : 'Multiple choice'}
          </Badge>
          {!expanded && (
            <span className="order-last min-w-0 basis-full line-clamp-2 text-sm text-muted-foreground sm:order-none sm:flex-1 sm:basis-auto sm:line-clamp-1">
              {summary}
            </span>
          )}
          {problems.length > 0 && (
            <Badge variant="destructive" className="text-[10px]">
              {problems.length} to fix
            </Badge>
          )}
          <div className="ml-auto flex items-center gap-1">
            {!readOnly && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove ${label}`}
                disabled={!canRemove}
                onClick={onRemove}
              >
                <Trash2 />
              </Button>
            )}
            <CollapsibleTrigger asChild>
              <Button
                id={questionHeaderId(question.questionId)}
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`${expanded ? 'Collapse' : 'Expand'} ${label}`}
              >
                {expanded ? <ChevronUp /> : <ChevronDown />}
              </Button>
            </CollapsibleTrigger>
          </div>
        </div>

        {/* Mounted only while open, so a long quiz doesn't run an editor per
          question. */}
        <CollapsibleContent className="space-y-4 border-t px-4 py-4">
          {problems.length > 0 && (
            <ul
              id={problemsId}
              className="list-disc space-y-0.5 pl-5 text-sm text-destructive"
            >
              {problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          )}

          <div className="space-y-1.5">
            <p className="text-sm font-medium">Question</p>
            {readOnly ? (
              <p className="rounded-lg border px-3 py-2 text-sm">{summary}</p>
            ) : (
              <RichTextEditor
                value={question.prompt}
                onChange={(prompt) => update({ prompt })}
                ariaLabel={label}
                invalid={promptInvalid}
                describedBy={promptInvalid ? describedBy : undefined}
                minHeightClass="min-h-16"
              />
            )}
          </div>

          <fieldset
            ref={fieldsetRef}
            className="min-w-0 space-y-2"
            disabled={readOnly}
          >
            <legend className="text-sm font-medium">Answers</legend>
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              value={question.kind}
              // Clicking the selected kind again would clear it; keep it.
              onValueChange={(kind) => kind && setKind(kind as QuestionKind)}
              disabled={readOnly}
              aria-label={`${label} type`}
            >
              <ToggleGroupItem value="single">Single choice</ToggleGroupItem>
              <ToggleGroupItem value="multiple">
                Multiple choice
              </ToggleGroupItem>
            </ToggleGroup>
            <p className="text-xs text-muted-foreground">
              {question.kind === 'single'
                ? 'Mark the one correct option.'
                : 'Mark every correct option. Students are told to select all that apply.'}
            </p>
            {question.kind === 'single' ? (
              <RadioGroup
                value={question.correct[0] ?? ''}
                onValueChange={(optionId) => setCorrect(optionId, true)}
                disabled={readOnly}
                aria-label={`${label} correct option`}
                className="block"
              >
                {options}
              </RadioGroup>
            ) : (
              options
            )}
            <div aria-live="polite" className="sr-only">
              {announcement}
            </div>
            {!readOnly && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-add
                disabled={question.options.length >= MAX_OPTIONS}
                onClick={() =>
                  update({ options: [...question.options, newOption()] })
                }
              >
                <CirclePlus /> Add option
              </Button>
            )}
          </fieldset>

          <div className="space-y-1.5">
            <p className="text-sm font-medium">Explanation (optional)</p>
            <p className="text-xs text-muted-foreground">
              Shown with the answers, when the quiz reveals them.
            </p>
            {readOnly ? (
              <p className="rounded-lg border px-3 py-2 text-sm">
                {plainText(question.explanation) || 'None'}
              </p>
            ) : question.explanation ? (
              <>
                <RichTextEditor
                  value={question.explanation}
                  onChange={(explanation) => update({ explanation })}
                  ariaLabel={`${label} explanation`}
                  minHeightClass="min-h-16"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => update({ explanation: '' })}
                >
                  Remove explanation
                </Button>
              </>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => update({ explanation: EMPTY_DOC })}
              >
                <CirclePlus /> Add explanation
              </Button>
            )}
          </div>
        </CollapsibleContent>

        <Dialog open={askWhichToKeep} onOpenChange={setAskWhichToKeep}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Which answer stays correct?</DialogTitle>
              <DialogDescription>
                A single choice question has one correct option. Choose the one
                to keep; the others will be marked incorrect.
              </DialogDescription>
            </DialogHeader>
            <RadioGroup
              value={keepChoice}
              onValueChange={setKeepChoice}
              aria-label="Correct option to keep"
            >
              {question.options
                .filter(({ optionId }) => question.correct.includes(optionId))
                .map((option) => (
                  <div
                    key={option.optionId}
                    className="flex items-center gap-2"
                  >
                    <RadioGroupItem
                      value={option.optionId}
                      id={`keep-${option.optionId}`}
                    />
                    <Label
                      htmlFor={`keep-${option.optionId}`}
                      className="font-normal"
                    >
                      {option.text ||
                        `Option ${question.options.indexOf(option) + 1}`}
                    </Label>
                  </div>
                ))}
            </RadioGroup>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAskWhichToKeep(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={() => {
                  update({
                    kind: 'single',
                    correct: keepChoice ? [keepChoice] : [],
                  });
                  setAskWhichToKeep(false);
                }}
              >
                Switch to single choice
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </Card>
    </Collapsible>
  );
}

// The grip that reorders questions by drag (or the keyboard), used by the
// builder through dnd-kit.
export function QuestionHandle({
  id,
  label,
  handleRef,
  disabled,
}: {
  id: string;
  label: string;
  handleRef: (element: Element | null) => void;
  disabled: boolean;
}) {
  return (
    <Button
      id={id}
      ref={handleRef}
      type="button"
      variant="ghost"
      size="icon-xs"
      aria-label={`Reorder ${label}`}
      disabled={disabled}
      className="cursor-grab touch-none text-muted-foreground hover:bg-transparent hover:text-foreground active:cursor-grabbing"
    >
      <GripVertical className="size-4" />
    </Button>
  );
}
