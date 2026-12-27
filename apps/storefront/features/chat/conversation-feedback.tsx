'use client';

import { useState } from 'react';
import type { ConversationFeedbackRating, ConversationFeedbackView } from '@maevelle/contracts';

import { Button } from '@/components/ui/button';
import { CheckCircleIcon } from '@/components/ui/icons';

const options = [
  { value: 'HELPFUL', label: 'Yes, helpful' },
  { value: 'NEEDS_FOLLOW_UP', label: 'Request follow-up' },
  { value: 'UNHELPFUL', label: 'Not helpful' },
] as const;

export function ConversationFeedback({
  feedback,
  onSubmit,
}: {
  readonly feedback: ConversationFeedbackView | null;
  readonly onSubmit: (rating: ConversationFeedbackRating) => Promise<void>;
}) {
  const [pending, setPending] = useState<ConversationFeedbackRating | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (feedback) {
    return (
      <p
        className="inline-flex items-center justify-center gap-1.5 text-caption font-medium text-success"
        role="status"
      >
        <CheckCircleIcon size={15} />
        {feedback.rating === 'NEEDS_FOLLOW_UP'
          ? 'Your follow-up request was sent to support.'
          : 'Thanks for your feedback!'}
      </p>
    );
  }

  async function submit(rating: ConversationFeedbackRating) {
    if (pending) return;
    setError(null);
    setPending(rating);
    try {
      await onSubmit(rating);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'We could not save your feedback. Please try again.',
      );
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="space-y-2">
      <p className="text-caption font-medium text-on-surface-variant">
        Was this conversation helpful?
      </p>
      <div className="flex flex-wrap items-center justify-center gap-1.5">
        {options.map((option) => (
          <Button
            key={option.value}
            size="sm"
            shape="pill"
            variant="outline"
            disabled={pending !== null}
            loading={pending === option.value}
            loadingText="Sending…"
            onClick={() => void submit(option.value)}
          >
            {option.label}
          </Button>
        ))}
      </div>
      {error ? (
        <p className="text-caption text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
