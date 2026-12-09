/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { QuestionCard } from './question-card';
import { EMPTY_DOC, type QuestionState } from './quiz-form';

// Tiptap needs layout APIs jsdom lacks; the prompt isn't under test.
vi.mock('../../rich-text-editor', () => ({
  RichTextEditor: () => <textarea />,
}));

const question = (count: number): QuestionState => ({
  questionId: 'q1',
  kind: 'multiple',
  prompt: EMPTY_DOC,
  options: Array.from({ length: count }, (_, i) => ({
    optionId: `o${i + 1}`,
    text: `Text ${i + 1}`,
  })),
  correct: [],
  explanation: '',
});

function Harness({ count }: { count: number }) {
  const [state, setState] = useState(question(count));
  return (
    <QuestionCard
      question={state}
      number={1}
      expanded
      onToggle={() => {}}
      onChange={setState}
      onRemove={() => {}}
      canRemove
      problems={[]}
      readOnly={false}
    />
  );
}

describe('QuestionCard option focus', () => {
  it('keeps focus on the Move down button after moving an option down', async () => {
    const user = userEvent.setup();
    render(<Harness count={3} />);
    await user.click(
      screen.getByRole('button', { name: 'Move option 1 down' }),
    );
    expect(
      screen.getByRole('button', { name: 'Move option 2 down' }),
    ).toHaveFocus();
    expect(screen.getByLabelText('Option 2')).toHaveValue('Text 1');
  });

  it('moves focus to Move up when moving down reaches the end', async () => {
    const user = userEvent.setup();
    render(<Harness count={2} />);
    await user.click(
      screen.getByRole('button', { name: 'Move option 1 down' }),
    );
    expect(
      screen.getByRole('button', { name: 'Move option 2 up' }),
    ).toHaveFocus();
  });

  it('moves focus to Move down when moving up reaches the start', async () => {
    const user = userEvent.setup();
    render(<Harness count={2} />);
    await user.click(screen.getByRole('button', { name: 'Move option 2 up' }));
    expect(
      screen.getByRole('button', { name: 'Move option 1 down' }),
    ).toHaveFocus();
  });

  it('announces the new position', async () => {
    const user = userEvent.setup();
    render(<Harness count={2} />);
    await user.click(
      screen.getByRole('button', { name: 'Move option 1 down' }),
    );
    expect(
      await screen.findByText('Option 1 moved to position 2 of 2'),
    ).toBeInTheDocument();
  });

  it('focuses the neighbouring option after removing one', async () => {
    const user = userEvent.setup();
    render(<Harness count={3} />);
    await user.click(screen.getByRole('button', { name: 'Remove option 2' }));
    expect(screen.getByLabelText('Option 2')).toHaveValue('Text 3');
    expect(screen.getByLabelText('Option 2')).toHaveFocus();
  });

  it('focuses the previous option after removing the last one', async () => {
    const user = userEvent.setup();
    render(<Harness count={3} />);
    await user.click(screen.getByRole('button', { name: 'Remove option 3' }));
    expect(screen.getByLabelText('Option 2')).toHaveFocus();
  });
});

describe('QuestionCard collapsed summary', () => {
  it('shows the question text on its own row, wrapped rather than truncated', () => {
    render(
      <QuestionCard
        question={{
          ...question(2),
          prompt: JSON.stringify({
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'Pick even numbers' }],
              },
            ],
          }),
        }}
        number={2}
        expanded={false}
        onToggle={() => {}}
        onChange={() => {}}
        onRemove={() => {}}
        canRemove
        problems={[]}
        readOnly={false}
      />,
    );
    const summary = screen.getByText('Pick even numbers');
    expect(summary).not.toHaveClass('truncate');
    expect(summary).toHaveClass('basis-full', 'line-clamp-2');
    expect(screen.getByText('Question 2')).toHaveClass('shrink-0');
  });
});
