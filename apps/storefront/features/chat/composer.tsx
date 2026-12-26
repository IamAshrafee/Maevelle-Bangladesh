'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { m } from 'motion/react';

import { MAEVELLE_INDICATOR_SPRING } from '@/components/motion/storefront-motion';
import { cx } from '@/components/ui/classnames';
import { AlertCircleIcon, CloseIcon, ImageIcon, SendIcon } from '@/components/ui/icons';
import { Spinner } from '@/components/ui/spinner';

import {
  detectSensitiveChatText,
  loadChatDraft,
  saveChatDraft,
} from './chat-helpers';
import {
  shouldClearComposerDraft,
  type AttachmentDraft,
  type ComposerSubmitOutcome,
} from './types';

const BANGLA_REGEX = /[\u0980-\u09FF]/;
const MAX_TEXTAREA_HEIGHT_PX = 136;

function newDraft(file: File): AttachmentDraft {
  return {
    localId: crypto.randomUUID(),
    file,
    previewUrl: URL.createObjectURL(file),
    status: 'selected',
    uploadId: null,
    error: null,
  };
}

export function Composer({
  acceptsAttachments,
  conversationId,
  disabled,
  draftSeed,
  maximumBytes,
  maximumCount,
  maximumTextLength,
  onSend,
  onTyping,
}: {
  readonly acceptsAttachments: boolean;
  readonly conversationId?: string | undefined;
  readonly disabled: boolean;
  readonly draftSeed?: { readonly id: number; readonly text: string } | null;
  readonly maximumBytes: number;
  readonly maximumCount: number;
  readonly maximumTextLength: number;
  readonly onSend: (
    text: string,
    attachments: readonly AttachmentDraft[],
    update: (localId: string, patch: Partial<AttachmentDraft>) => void,
  ) => Promise<ComposerSubmitOutcome>;
  readonly onTyping?: () => void;
}) {
  const [text, setText] = useState(() => loadChatDraft(conversationId));
  const [attachments, setAttachments] = useState<readonly AttachmentDraft[]>([]);
  const [validation, setValidation] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const attachmentRef = useRef(attachments);
  const lastSeedIdRef = useRef<number | null>(null);
  const lastConversationRef = useRef<string | undefined>(conversationId);
  attachmentRef.current = attachments;

  // Restore draft when switching between conversations.
  useEffect(() => {
    if (lastConversationRef.current === conversationId) return;
    lastConversationRef.current = conversationId;
    setText(loadChatDraft(conversationId));
    setValidation(null);
  }, [conversationId]);

  // Persist draft cleanly in sessionStorage (cleared on send and logout).
  useEffect(() => {
    saveChatDraft(conversationId, text);
  }, [conversationId, text]);

  useEffect(
    () => () => {
      for (const attachment of attachmentRef.current) URL.revokeObjectURL(attachment.previewUrl);
    },
    [],
  );

  // Auto-grow textarea height smoothly up to ~5 lines; hide scrollbar until capped.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT_PX);
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = el.scrollHeight > MAX_TEXTAREA_HEIGHT_PX ? 'auto' : 'hidden';
  }, [text]);

  // Apply quick-prompt starter text selected from the welcome state without auto-sending.
  useEffect(() => {
    if (!draftSeed || draftSeed.id === lastSeedIdRef.current) return;
    lastSeedIdRef.current = draftSeed.id;
    setText(draftSeed.text);
    setValidation(null);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      const end = draftSeed.text.length;
      el.setSelectionRange(end, end);
    });
  }, [draftSeed]);

  const update = (localId: string, patch: Partial<AttachmentDraft>) => {
    setAttachments((current) =>
      current.map((item) => (item.localId === localId ? { ...item, ...patch } : item)),
    );
  };

  const handleProcessFiles = useCallback(
    (selectedFiles: readonly File[]) => {
      if (!selectedFiles.length) return;

      if (attachments.length + selectedFiles.length > maximumCount) {
        setValidation(`You can attach up to ${maximumCount} images per message.`);
        return;
      }

      const invalid = selectedFiles.find(
        (file) =>
          !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
          file.size > maximumBytes,
      );

      if (invalid) {
        setValidation(
          `Choose JPEG, PNG or WebP images up to ${Math.round(maximumBytes / 1_048_576)} MB each.`,
        );
        return;
      }

      setValidation(null);
      setAttachments((current) => [...current, ...selectedFiles.map(newDraft)]);
    },
    [attachments.length, maximumBytes, maximumCount],
  );

  const handlePaste = useCallback(
    (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
      const clipboardFiles = Array.from(event.clipboardData.files);
      const imageFiles = clipboardFiles.filter((file) => file.type.startsWith('image/'));

      if (imageFiles.length > 0 && acceptsAttachments) {
        event.preventDefault();
        handleProcessFiles(imageFiles);
      }
    },
    [acceptsAttachments, handleProcessFiles],
  );

  const handleDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDraggingOver(true);
  }, []);

  const handleDragLeave = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDraggingOver(false);
  }, []);

  const handleDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      event.stopPropagation();
      setIsDraggingOver(false);

      if (disabled || sending || !acceptsAttachments) return;

      const droppedFiles = Array.from(event.dataTransfer.files).filter((file) =>
        file.type.startsWith('image/'),
      );
      handleProcessFiles(droppedFiles);
    },
    [acceptsAttachments, disabled, handleProcessFiles, sending],
  );

  async function submit() {
    if (sending || disabled) return;
    if (!text.trim() && !attachments.length) {
      setValidation('Write a message or attach an image.');
      return;
    }
    setValidation(null);
    setSending(true);
    const outcome = await onSend(text, attachments, update);
    setSending(false);
    if (shouldClearComposerDraft(outcome)) {
      setText('');
      saveChatDraft(conversationId, '');
      for (const attachment of attachments) URL.revokeObjectURL(attachment.previewUrl);
      setAttachments([]);
      textareaRef.current?.focus();
    }
  }

  const canSend = !disabled && !sending && (text.trim().length > 0 || attachments.length > 0);
  const hasBangla = BANGLA_REGEX.test(text);
  const isNearLimit = text.length > maximumTextLength - 200;
  const isAtLimit = text.length >= maximumTextLength;
  const sensitiveWarning = detectSensitiveChatText(text);

  return (
    <div
      className={cx(
        'relative shrink-0 border-t border-border-subtle bg-surface-container-lowest px-3.5 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] pt-3 transition-colors duration-150 md:rounded-b-3xl md:px-4 md:pb-3.5',
        isDraggingOver && 'border-primary/50 bg-primary-subtle/20',
      )}
      data-chat-footer=""
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {isDraggingOver && acceptsAttachments ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-2 z-10 grid place-items-center rounded-2xl border-2 border-dashed border-primary/55 bg-surface-container-lowest/92 text-body-sm font-semibold text-primary backdrop-blur-xs"
        >
          Drop images to attach
        </div>
      ) : null}

      {attachments.length ? (
        <div className="mb-2.5 flex gap-2.5 overflow-x-auto pt-1 pb-0.5">
          {attachments.map((attachment) => (
            <div className="relative size-16 shrink-0" key={attachment.localId}>
              <img
                alt={attachment.file.name}
                className="size-full rounded-xl border border-border/80 object-cover"
                src={attachment.previewUrl}
              />
              {attachment.status !== 'selected' ? (
                <div
                  className={cx(
                    'absolute inset-0 grid place-items-center rounded-xl backdrop-blur-[1px]',
                    attachment.status === 'failed'
                      ? 'bg-danger/60 text-on-primary'
                      : attachment.status === 'ready'
                        ? 'bg-success/25 text-on-primary'
                        : 'bg-inverse-surface/55 text-inverse-on-surface',
                  )}
                >
                  {attachment.status === 'hashing' ||
                  attachment.status === 'uploading' ||
                  attachment.status === 'processing' ? (
                    <div className="flex flex-col items-center gap-1">
                      <Spinner label={attachment.status} size="sm" variant="white" />
                      <span className="text-[10px] font-medium leading-none tracking-normal">
                        {attachment.status === 'uploading'
                          ? 'Uploading'
                          : attachment.status === 'processing'
                            ? 'Preparing'
                            : 'Checking'}
                      </span>
                    </div>
                  ) : (
                    <span className="rounded-md bg-inverse-surface/80 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-inverse-on-surface">
                      {attachment.status === 'failed' ? 'Failed' : 'Ready'}
                    </span>
                  )}
                </div>
              ) : null}
              <button
                aria-label={`Remove ${attachment.file.name}`}
                className="absolute -right-1.5 -top-1.5 grid size-6 select-none place-items-center rounded-full bg-inverse-surface text-inverse-on-surface shadow-xs ring-2 ring-surface-container-lowest press-icon hover:scale-105 motion-reduce:hover:scale-100"
                disabled={sending}
                onClick={() => {
                  URL.revokeObjectURL(attachment.previewUrl);
                  setAttachments((current) =>
                    current.filter((item) => item.localId !== attachment.localId),
                  );
                }}
                type="button"
              >
                <CloseIcon size={11} />
              </button>
            </div>
          ))}
        </div>
      ) : null}

      <div
        className={cx(
          'flex items-end gap-1.5 rounded-2xl border border-border/85 bg-surface-container-low/65 p-1.5 transition-[background-color,border-color,box-shadow] duration-150 ease-maevelle',
          'focus-within:border-primary/50 focus-within:bg-surface-container-lowest focus-within:shadow-xs focus-within:ring-2 focus-within:ring-primary/10',
          disabled && 'opacity-65',
        )}
      >
        {acceptsAttachments ? (
          <>
            <input
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              disabled={disabled || sending}
              multiple
              onChange={(event) => {
                const selected = Array.from(event.target.files ?? []);
                event.target.value = '';
                handleProcessFiles(selected);
              }}
              ref={fileInput}
              type="file"
            />
            <button
              aria-label="Attach images"
              className="grid size-10 shrink-0 select-none place-items-center rounded-xl text-on-surface-variant press-icon hover:bg-primary-subtle/70 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-45"
              disabled={disabled || sending || attachments.length >= maximumCount}
              onClick={() => fileInput.current?.click()}
              type="button"
            >
              <ImageIcon size={20} />
            </button>
          </>
        ) : null}

        <textarea
          aria-describedby={validation ? 'chat-composer-error' : undefined}
          aria-label="Message"
          className={cx(
            // 16px on mobile/touch prevents iOS Safari auto-zoom on focus; 14px on desktop matches message bubbles.
            'min-h-10 max-h-[8.5rem] min-w-0 flex-1 resize-none border-0 bg-transparent px-2 py-[9px] text-base leading-[1.45] text-on-surface placeholder:text-on-surface-variant/65 focus:outline-none disabled:cursor-not-allowed lg:text-body-md pointer-coarse:text-base',
            hasBangla && 'font-bangla leading-[1.55]',
          )}
          disabled={disabled || sending}
          enterKeyHint="enter"
          lang={hasBangla ? 'bn' : undefined}
          maxLength={maximumTextLength}
          onChange={(event) => {
            setText(event.target.value);
            if (validation) setValidation(null);
            if (event.target.value.trim()) onTyping?.();
          }}
          onKeyDown={(event) => {
            if (
              event.key === 'Enter' &&
              !event.shiftKey &&
              event.nativeEvent.isComposing === false &&
              window.matchMedia('(pointer: fine)').matches
            ) {
              event.preventDefault();
              void submit();
            }
          }}
          onPaste={handlePaste}
          placeholder="Write a message…"
          ref={textareaRef}
          rows={1}
          value={text}
        />

        <m.button
          aria-busy={sending || undefined}
          aria-label="Send message"
          className={cx(
            'grid size-10 shrink-0 place-items-center rounded-xl transition-[background-color,color,box-shadow] duration-150 ease-maevelle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
            canSend
              ? 'bg-primary text-on-primary shadow-xs hover:bg-primary-hover'
              : sending
                ? 'bg-primary text-on-primary opacity-85 cursor-wait'
                : 'bg-surface-container text-on-surface-variant/55 cursor-not-allowed',
          )}
          disabled={!canSend}
          onClick={() => void submit()}
          transition={MAEVELLE_INDICATOR_SPRING}
          type="button"
          {...(canSend ? { whileTap: { scale: 0.93 } } : {})}
        >
          {sending ? (
            <Spinner label="Sending message" size="sm" variant="white" />
          ) : (
            <SendIcon className="-translate-x-px translate-y-px" size={17} />
          )}
        </m.button>
      </div>

      {sensitiveWarning ? (
        <div
          className="mt-2 flex items-start gap-2 rounded-xl border border-warning/30 bg-warning-subtle px-3 py-2 text-caption text-warning-foreground"
          role="status"
        >
          <AlertCircleIcon className="mt-0.5 shrink-0 text-warning" size={14} />
          <p className="leading-snug">{sensitiveWarning}</p>
        </div>
      ) : null}

      {validation ? (
        <p
          className="mt-2 px-1 text-caption font-medium text-danger"
          id="chat-composer-error"
          role="alert"
        >
          {validation}
        </p>
      ) : null}

      {attachments.length > 0 || isNearLimit ? (
        <div className="mt-1.5 flex items-center justify-between gap-2 px-1 text-label-sm font-normal leading-none tracking-normal text-on-surface-variant tabular-nums">
          <span>
            {attachments.length > 0 ? `${attachments.length}/${maximumCount} images` : ''}
          </span>
          {isNearLimit ? (
            <span className={cx(isAtLimit ? 'font-semibold text-danger' : 'text-warning')}>
              {text.length}/{maximumTextLength}
            </span>
          ) : null}
        </div>
      ) : (
        <p className="mt-1.5 hidden px-1 text-label-sm font-normal leading-none tracking-normal text-on-surface-variant/75 [@media(hover:hover)_and_(pointer:fine)]:block">
          Enter to send · Shift+Enter for new line
        </p>
      )}
    </div>
  );
}
