'use client';

import * as React from 'react';

const EMOJI_SEGMENTER =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;

const EMOJI_ONLY_RE =
  /^(?:\p{Extended_Pictographic}|\p{Emoji_Presentation}|\uFE0F|\u200D|\p{Emoji_Modifier}|\p{Regional_Indicator})+$/u;

const SAFE_URL_RE = /(https:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/gi;

/**
 * Returns true when `text` contains strictly 1–3 emoji graphemes (and optional
 * whitespace), enabling clean jumbo emoji rendering without a bubble box.
 */
export function isEmojiOnlyMessage(text: string | null | undefined): boolean {
  if (!text) return false;
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 32) return false;
  const compact = trimmed.replace(/\s+/g, '');
  if (!compact || !EMOJI_ONLY_RE.test(compact)) return false;
  const graphemes = EMOJI_SEGMENTER
    ? Array.from(EMOJI_SEGMENTER.segment(compact)).length
    : Array.from(compact).length;
  return graphemes >= 1 && graphemes <= 3;
}

export function HighlightedText({ text, query }: { text: string; query?: string | undefined }) {
  if (!query || !query.trim()) {
    return <>{text}</>;
  }
  const trimmed = query.trim();
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(regex);

  return (
    <>
      {parts.map((part, index) =>
        part.toLowerCase() === trimmed.toLowerCase() ? (
          <mark
            key={index}
            className="rounded-xs bg-warning/35 px-0.5 font-medium text-foreground"
          >
            {part}
          </mark>
        ) : (
          part
        ),
      )}
    </>
  );
}

/**
 * Safely renders message text with clickable `https://` links and search
 * match highlighting without raw HTML injection.
 */
export function FormattedMessageText({
  text,
  query,
}: {
  text: string;
  query?: string | undefined;
}) {
  const parts = text.split(SAFE_URL_RE);
  return (
    <>
      {parts.map((part, index) => {
        if (part.startsWith('https://')) {
          return (
            <a
              key={index}
              href={part}
              target="_blank"
              rel="noopener noreferrer"
              className="break-all underline decoration-current/45 underline-offset-2 transition-colors duration-150 hover:decoration-current"
              onClick={(event) => event.stopPropagation()}
            >
              <HighlightedText text={part} query={query} />
            </a>
          );
        }
        return <HighlightedText key={index} text={part} query={query} />;
      })}
    </>
  );
}
