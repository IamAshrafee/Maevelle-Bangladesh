'use client';

import { useState } from 'react';
import type { ReviewEligibilityDto } from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Field } from '@/components/ui/field';
import { FormHoneypot, readFormHoneypot } from '@/components/ui/form-honeypot';
import { accountReadCache } from '@/features/account/account-read-cache';
import { fetchWithTrafficChallenge } from '@/lib/api/client/traffic-challenge';
import { CheckIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { Notice } from '@/components/ui/notice';
import { Textarea } from '@/components/ui/textarea';
import { StarRating } from './star-rating';
import { ReviewMediaUploader, type UploadedMediaItem } from './review-media-uploader';

export interface ReviewFormProps {
  readonly organizationId: string;
  readonly accessToken: string;
  readonly eligibility: ReviewEligibilityDto;
  readonly mode?: 'create' | 'edit' | undefined;
  readonly initialRating?: number | undefined;
  readonly initialTitle?: string | undefined;
  readonly initialBody?: string | undefined;
  readonly initialDisplayName?: string | undefined;
  readonly existingReviewId?: string | undefined;
  readonly onSuccess?: (() => void) | undefined;
  readonly onWithdrawn?: (() => void) | undefined;
}

export function ReviewForm({
  organizationId,
  accessToken,
  eligibility,
  mode = 'create',
  initialRating = 5,
  initialTitle = '',
  initialBody = '',
  initialDisplayName = '',
  existingReviewId,
  onSuccess,
  onWithdrawn,
}: ReviewFormProps) {
  const [rating, setRating] = useState<number>(initialRating);
  const [title, setTitle] = useState(initialTitle);
  const [body, setBody] = useState(initialBody);
  const [displayName, setDisplayName] = useState(initialDisplayName);
  const [mediaItems, setMediaItems] = useState<readonly UploadedMediaItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [confirmWithdrawOpen, setConfirmWithdrawOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const isEditing = mode === 'edit';
  const resolvedReviewId = existingReviewId || eligibility.existingReviewId;

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const maevelleFax = readFormHoneypot(event.currentTarget);
    setErrorMessage('');

    if (!rating || rating < 1 || rating > 5) {
      setErrorMessage('Please select a star rating between 1 and 5.');
      return;
    }

    const stillUploading = mediaItems.some(
      (m) => m.status === 'uploading' || m.status === 'processing',
    );
    if (stillUploading) {
      setErrorMessage('Please wait for photos to finish uploading before submitting.');
      return;
    }

    const failedUploads = mediaItems.some((m) => m.status === 'error');
    if (failedUploads) {
      setErrorMessage('Please remove or retry any failed photo uploads before submitting.');
      return;
    }

    const readyAssetIds = mediaItems
      .filter((m) => m.status === 'ready' && Boolean(m.assetId))
      .map((m) => m.assetId!);

    setSubmitting(true);

    try {
      if (isEditing) {
        const response = await fetchWithTrafficChallenge('/api/reviews/revisions', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            organizationId,
            accessToken,
            maevelleFax,
            rating,
            title: title.trim() || undefined,
            body: body.trim() || undefined,
            publicDisplayName: displayName.trim() || undefined,
            mediaAssetIds: readyAssetIds.length > 0 ? readyAssetIds : undefined,
          }),
        });

        if (!response.ok) {
          const payload = await response.json().catch(() => undefined);
          throw new Error(
            payload?.error?.message ?? 'Your revised review could not be submitted.',
          );
        }

        setSuccessMessage(
          'Thank you! Your updated review has been submitted for moderation. Your previous review will remain visible until the changes are approved.',
        );
      } else {
        const idempotencyKey = crypto.randomUUID();
        const response = await fetchWithTrafficChallenge('/api/reviews', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            organizationId,
            accessToken,
            maevelleFax,
            rating,
            title: title.trim() || undefined,
            body: body.trim() || undefined,
            publicDisplayName: displayName.trim() || undefined,
            mediaAssetIds: readyAssetIds.length > 0 ? readyAssetIds : undefined,
            idempotencyKey,
          }),
        });

        if (!response.ok) {
          const payload = await response.json().catch(() => undefined);
          throw new Error(payload?.error?.message ?? 'Your review could not be submitted.');
        }

        setSuccessMessage(
          'Thank you for your feedback! Your review has been submitted and is currently awaiting moderation before appearing publicly on Maevelle.',
        );
      }

      const cache = accountReadCache();
      cache.invalidateKey('reviews:pending');
      cache.invalidatePrefix('order-review:');
      cache.invalidatePrefix('pdp-purchase:');
      onSuccess?.();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'An unexpected error occurred. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmWithdraw() {
    if (!resolvedReviewId) return;
    setWithdrawing(true);
    setErrorMessage('');

    try {
      const response = await fetch(`/api/reviews/${encodeURIComponent(resolvedReviewId)}/withdraw`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          organizationId,
          accessToken,
          reason: 'Customer requested removal',
        }),
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => undefined);
        throw new Error(payload?.error?.message ?? 'Review could not be removed.');
      }

      setSuccessMessage('Your review has been successfully removed.');
      const cache = accountReadCache();
      cache.invalidateKey('reviews:pending');
      cache.invalidatePrefix('order-review:');
      cache.invalidatePrefix('pdp-purchase:');
      onWithdrawn?.();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to remove your review.');
    } finally {
      setWithdrawing(false);
    }
  }

  if (successMessage) {
    return (
      <div
        className="flex flex-col items-center rounded-3xl border border-success/25 bg-surface-container-lowest px-6 py-10 text-center shadow-xs sm:px-10"
        role="status"
      >
        <div
          aria-hidden="true"
          className="mb-4 flex size-14 items-center justify-center rounded-full bg-success-subtle text-success"
        >
          <CheckIcon size={24} strokeWidth="2.5" />
        </div>
        <h3 className="m-0 font-serif text-headline-md font-semibold text-on-surface">
          {isEditing ? 'Changes submitted' : 'Review submitted'}
        </h3>
        <p className="m-0 mt-2 max-w-md text-body-sm leading-relaxed text-on-surface-variant">
          {successMessage}
        </p>
        <p className="m-0 mt-3 max-w-md text-caption text-on-surface-variant/80">
          Maevelle values authentic customer feedback. All submitted reviews are reviewed according
          to our honest community standards.
        </p>
      </div>
    );
  }

  return (
    <>
      <form
        className="space-y-6 rounded-3xl border border-border-subtle bg-surface-container-lowest p-5 shadow-xs sm:p-7"
        noValidate
        onSubmit={(event) => void handleSubmit(event)}
      >
        <FormHoneypot />
        {/* Product & Variant Context Banner */}
        <div className="rounded-2xl border border-border-subtle bg-surface-container-low/65 p-4">
          <span className="block text-[11px] font-semibold uppercase tracking-wider text-primary">
            Verified purchase review
          </span>
          <h2 className="mt-1 font-serif text-headline-md font-semibold text-on-surface">
            {eligibility.productTitle ?? 'Product Review'}
          </h2>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-on-surface-variant">
            {eligibility.variantLabel ? (
              <span>
                Purchased: <strong className="text-on-surface">{eligibility.variantLabel}</strong>
              </span>
            ) : null}
            {eligibility.orderNumber ? (
              <span className="font-mono tabular-nums">Order #{eligibility.orderNumber}</span>
            ) : null}
          </div>
        </div>

        {isEditing ? (
          <Notice variant="info">
            You are editing your existing review. Your changes will be reviewed by moderation before
            replacing your current published feedback.
          </Notice>
        ) : null}

        {errorMessage ? <Notice variant="danger">{errorMessage}</Notice> : null}

        {/* Step 1: Overall Rating */}
        <div className="space-y-2">
          <span className="block text-body-sm font-medium text-on-surface">
            Overall rating
            <span aria-hidden="true" className="ml-0.5 text-primary">
              *
            </span>
          </span>
          <div className="rounded-2xl border border-border-subtle bg-surface-container-low/40 px-4 py-3">
            <StarRating
              ariaLabel="Select overall rating from 1 to 5 stars"
              interactive
              onRate={(r) => setRating(r)}
              showValueText
              size="xl"
              value={rating}
            />
          </div>
        </div>

        {/* Step 2: Headline / Title */}
        <Field id="review-title-input" label="Review headline" optional>
          <Input
            autoCapitalize="sentences"
            disabled={submitting}
            enterKeyHint="next"
            maxLength={160}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Beautiful fabric and perfect fit"
            sizeVariant="lg"
            value={title}
          />
        </Field>

        {/* Step 3: Written Review */}
        <Field id="review-body-input" label="Your review" optional>
          <Textarea
            autoCapitalize="sentences"
            autoGrow
            disabled={submitting}
            maxCharacters={5000}
            maxRows={12}
            onChange={(e) => setBody(e.target.value)}
            placeholder="What did you like or dislike about this product? How did the size and material feel in real life?"
            rows={5}
            showCharacterCount
            value={body}
          />
        </Field>

        {/* Step 4: Photo Attachments */}
        <div>
          <ReviewMediaUploader
            accessToken={accessToken}
            disabled={submitting}
            maxItems={5}
            mediaItems={mediaItems}
            onMediaItemsChange={setMediaItems}
            organizationId={organizationId}
          />
        </div>

        {/* Step 5: Public Display Name */}
        <Field
          description="To protect your privacy, we suggest using your first name and last initial. We never display your phone number, email, or address."
          id="review-author-input"
          label="Public author name"
          optional
        >
          <Input
            autoCapitalize="words"
            autoComplete="nickname"
            disabled={submitting}
            enterKeyHint="done"
            maxLength={50}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="e.g. Nusrat J."
            sizeVariant="lg"
            value={displayName}
          />
        </Field>

        {/* Actions */}
        <div className="flex flex-col-reverse gap-2.5 border-t border-border-subtle pt-5 sm:flex-row sm:items-center sm:justify-between">
          {isEditing && resolvedReviewId ? (
            <Button
              disabled={submitting || withdrawing}
              loading={withdrawing}
              loadingText="Removing…"
              onClick={() => setConfirmWithdrawOpen(true)}
              shape="pill"
              variant="danger"
            >
              Remove review
            </Button>
          ) : (
            <span />
          )}

          <Button
            className="w-full sm:w-auto sm:px-8"
            disabled={submitting || withdrawing}
            loading={submitting}
            loadingText="Submitting review…"
            shape="pill"
            size="lg"
            type="submit"
            variant="primary"
          >
            {isEditing ? 'Update review' : 'Submit review'}
          </Button>
        </div>
      </form>

      <ConfirmDialog
        confirmLabel="Remove review"
        onClose={() => setConfirmWithdrawOpen(false)}
        onConfirm={handleConfirmWithdraw}
        open={confirmWithdrawOpen}
        title="Remove your review?"
        variant="danger"
      >
        <p>
          Your review will no longer appear on the Storefront and will stop contributing to the
          product rating.
        </p>
      </ConfirmDialog>
    </>
  );
}
