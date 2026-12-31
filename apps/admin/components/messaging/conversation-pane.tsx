'use client';

import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Facebook,
  ImagePlus,
  Instagram,
  Loader2,
  PanelRightOpen,
  RotateCcw,
  Search,
  Send,
  ShoppingBag,
  Star,
  UserRoundCheck,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatDistanceToNowStrict } from 'date-fns';
import { AnimatePresence, motion } from 'motion/react';
import { ADMIN_EASE } from '@/components/motion/motion-primitives';

import type {
  AgentAvailabilityView,
  ChatProductCardPayload,
  ConversationPriority,
  ConversationStatus,
  FacebookReplyEligibility,
  InstagramReplyEligibility,
  MessageView,
  SavedReplyView,
} from '@maevelle/contracts/messaging';

import { StatusBadge } from '@/components/status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { EmptyState, ErrorState } from '@/components/ui/page-shell';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { SearchInput } from '@/components/ui/search-input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/toast';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import * as api from './api';
import { isSendKeyboardShortcut } from './client-state';
import { EmojiQuickPicker } from './emoji-quick-picker';
import * as facebookApi from './facebook/facebook-api';
import * as instagramApi from './instagram/instagram-api';
import { instagramReplyCopy, instagramReplyDraftIssue } from './instagram/instagram-types';
import { formatDateTime } from './format';
import { MessageTranscript } from './message-transcript';
import { useMessaging } from './messaging-provider';

const statuses: readonly ConversationStatus[] = ['NEW', 'OPEN', 'PENDING', 'RESOLVED', 'CLOSED'];
const priorities: readonly ConversationPriority[] = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];

export function ConversationPane({ onOpenContext }: { onOpenContext: () => void }) {
  const messaging = useMessaging();
  const conversation = messaging.conversation;
  const [agents, setAgents] = useState<readonly AgentAvailabilityView[]>([]);
  const [savedReplies, setSavedReplies] = useState<readonly SavedReplyView[]>([]);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [replyingTo, setReplyingTo] = useState<MessageView | null>(null);
  const [claimingConversationId, setClaimingConversationId] = useState<string | null>(null);

  useEffect(() => {
    setReplyingTo(null);
  }, [conversation?.id]);

  const handleReact = useCallback(
    (message: MessageView, emoji: string) => {
      if (!conversation || conversation.channel.kind !== 'FACEBOOK') return;
      void facebookApi
        .sendFacebookReaction(conversation.id, {
          messageId: message.id,
          action: 'react',
          reaction: emoji,
        })
        .catch((error) => {
          toast.add({
            title: 'Reaction could not be sent',
            description: error instanceof Error ? error.message : 'Try again.',
            type: 'error',
          });
        });
    },
    [conversation],
  );
  const canAssign = messaging.capabilities.includes('messaging.assign');
  const canReply = messaging.capabilities.includes('messaging.reply');
  const canManageStatus = messaging.capabilities.includes('messaging.status.manage');
  const canManagePriority = messaging.capabilities.includes('messaging.priority.manage');

  useEffect(() => {
    if (!conversation) return;
    const controller = new AbortController();
    void Promise.all([
      messaging.capabilities.includes('messaging.availability.view')
        ? api.listEligibleAgents(controller.signal)
        : Promise.resolve([]),
      messaging.capabilities.includes('messaging.saved_replies.use')
        ? api.listSavedReplies(undefined, false, controller.signal)
        : Promise.resolve([]),
    ])
      .then(([nextAgents, replies]) => {
        setAgents(nextAgents);
        setSavedReplies(replies);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [conversation?.id, messaging.capabilities]);

  if (!messaging.selectedConversationId)
    return (
      <section
        className="hidden h-full min-h-0 place-items-center bg-background lg:grid"
        aria-label="Conversation"
      >
        <EmptyState
          title="Choose a conversation"
          description="Select a customer conversation from the inbox to view its history and respond."
          className="border-0"
        />
      </section>
    );
  if (messaging.conversationState === 'loading' && !conversation) {
    return (
      <section
        className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-x-hidden bg-background"
        aria-label="Loading conversation"
      >
        <header className="flex min-h-16 shrink-0 items-center gap-3 border-b border-border bg-card px-4 py-2">
          <Skeleton className="size-9 rounded-full shrink-0" />
          <div className="space-y-1.5 flex-1">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-3 w-24" />
          </div>
        </header>
        <div className="flex-1 p-4 space-y-4 overflow-y-auto">
          <div className="flex items-start gap-2.5 max-w-md">
            <Skeleton className="size-8 rounded-full shrink-0" />
            <Skeleton className="h-16 w-64 rounded-2xl" />
          </div>
          <div className="flex items-start justify-end gap-2.5 ml-auto max-w-md">
            <Skeleton className="h-12 w-48 rounded-2xl" />
          </div>
          <div className="flex items-start gap-2.5 max-w-md">
            <Skeleton className="size-8 rounded-full shrink-0" />
            <Skeleton className="h-20 w-72 rounded-2xl" />
          </div>
        </div>
        <div className="p-3 border-t border-border bg-card">
          <Skeleton className="h-20 w-full rounded-lg" />
        </div>
      </section>
    );
  }
  if (messaging.conversationState === 'error' && !conversation)
    return (
      <ErrorState
        title="Conversation unavailable"
        message={messaging.conversationError}
        onRetry={() => void messaging.refreshConversation()}
        className="m-4"
      />
    );
  if (!conversation) return null;
  const isClaiming = claimingConversationId === conversation.id;

  async function claimConversation(conversationId: string) {
    setClaimingConversationId(conversationId);
    try {
      await messaging.claim();
    } finally {
      setClaimingConversationId((current) => current === conversationId ? null : current);
    }
  }

  return (
    <section
      className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-x-hidden bg-background"
      aria-label="Active conversation"
    >
      <header className="flex min-h-13 w-full min-w-0 shrink-0 items-center gap-1.5 border-b border-border bg-card px-2 py-1.5 sm:gap-2 sm:px-3">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon"
                className="size-9 shrink-0 lg:hidden"
                onClick={() => messaging.selectConversation(null)}
                aria-label="Back to inbox"
              />
            }
          >
            <ArrowLeft className="size-4" />
          </TooltipTrigger>
          <TooltipContent>Back to inbox</TooltipContent>
        </Tooltip>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <h2 className="truncate text-sm font-semibold">
              {conversation.contact.displayName ??
                (conversation.channel.kind === 'FACEBOOK'
                  ? 'Facebook user'
                  : conversation.channel.kind === 'INSTAGRAM'
                    ? 'Instagram user'
                    : 'Website visitor')}
            </h2>
            {conversation.contact.customerId ? (
              <Link
                href={`/customers/${conversation.contact.customerId}`}
                className="hidden shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:inline-flex"
              >
                <Badge
                  variant="secondary"
                  className="gap-1 border-primary/20 bg-primary-subtle text-[10px] font-medium text-primary transition-colors duration-150 hover:bg-primary/15"
                >
                  <BadgeCheck className="size-2.5" aria-hidden="true" />
                  <span>Customer</span>
                  {conversation.contact.customerNumber ? (
                    <span className="font-mono tabular-nums opacity-80">
                      · {conversation.contact.customerNumber}
                    </span>
                  ) : null}
                </Badge>
              </Link>
            ) : (
              <Badge
                variant="outline"
                className="hidden shrink-0 text-[10px] font-normal text-muted-foreground sm:inline-flex"
              >
                Guest
              </Badge>
            )}
            {conversation.channel.kind === 'FACEBOOK' ? (
              <Badge
                variant="secondary"
                className="hidden shrink-0 gap-1 border-info/25 bg-info/10 text-[10px] font-medium text-info sm:inline-flex"
              >
                <Facebook className="size-2.5" /> Messenger
              </Badge>
            ) : conversation.channel.kind === 'INSTAGRAM' ? (
              <Badge
                variant="secondary"
                className="hidden shrink-0 gap-1 border-primary/20 bg-primary-subtle text-[10px] font-medium text-primary sm:inline-flex"
              >
                <Instagram className="size-2.5" aria-hidden="true" /> Instagram
              </Badge>
            ) : (
              <Badge variant="secondary" className="hidden shrink-0 text-[10px] sm:inline-flex">
                {conversation.channel.kind.toLowerCase()}
              </Badge>
            )}
          </div>
          <p className="truncate text-[11px] text-muted-foreground sm:text-xs">
            {conversation.channel.kind === 'INSTAGRAM' && conversation.contact.username
              ? `@${conversation.contact.username} · `
              : ''}
            {conversation.subject ?? conversation.channel.name} ·{' '}
            {conversation.assignee?.displayName ?? 'Unassigned'}
          </p>
        </div>
        {!conversation.assignee && messaging.capabilities.includes('messaging.claim') ? (
          <Button
            variant="outline"
            size="sm"
            className="hidden h-8 shrink-0 sm:inline-flex"
            aria-busy={isClaiming}
            disabled={isClaiming}
            onClick={() => void claimConversation(conversation.id)}
          >
            {isClaiming ? <Loader2 className="size-4 animate-spin" /> : <UserRoundCheck className="size-4" />}
            Claim
          </Button>
        ) : null}
        {canManageStatus ? (
          <div className="hidden shrink-0 items-center gap-1 sm:flex">
            {conversation.status !== 'RESOLVED' && conversation.status !== 'CLOSED' ? (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 gap-1.5 text-xs text-success hover:bg-success/10 hover:text-success"
                      onClick={() => void messaging.setStatus('RESOLVED')}
                    />
                  }
                >
                  <CheckCircle2 className="size-3.5" />
                  <span>Resolve</span>
                </TooltipTrigger>
                <TooltipContent>Mark conversation resolved</TooltipContent>
              </Tooltip>
            ) : conversation.status === 'RESOLVED' || conversation.customerFollowUpRequested ? (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 gap-1.5 text-xs"
                      onClick={() => void messaging.setStatus('OPEN')}
                    />
                  }
                >
                  <RotateCcw className="size-3.5" />
                  <span>Reopen</span>
                </TooltipTrigger>
                <TooltipContent>Reopen conversation</TooltipContent>
              </Tooltip>
            ) : null}

            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button variant="outline" size="sm" className="h-8 gap-1">
                    <StatusBadge status={conversation.status} />
                    <ChevronDown className="size-3.5" />
                  </Button>
                }
              />
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>Conversation status</DropdownMenuLabel>
                {statuses.map((status) => (
                  <DropdownMenuItem key={status} onClick={() => void messaging.setStatus(status)}>
                    {status === conversation.status ? (
                      <Check className="size-4" />
                    ) : (
                      <span className="size-4" />
                    )}
                    {status.toLowerCase()}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ) : (
          <div className="hidden shrink-0 sm:block">
            <StatusBadge status={conversation.status} />
          </div>
        )}
        {canManagePriority ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant={conversation.isStarred ? 'secondary' : 'ghost'}
                  size="icon"
                  className="hidden size-8 shrink-0 sm:inline-flex"
                  aria-label={conversation.isStarred ? 'Remove star' : 'Star conversation'}
                  onClick={() =>
                    void messaging.setPriority(conversation.priority, !conversation.isStarred)
                  }
                />
              }
            >
              <Star
                className={cn('size-4', conversation.isStarred && 'fill-warning text-warning')}
              />
            </TooltipTrigger>
            <TooltipContent>
              {conversation.isStarred ? 'Remove star' : 'Star conversation'}
            </TooltipContent>
          </Tooltip>
        ) : null}

        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant={isSearchOpen ? 'secondary' : 'ghost'}
                size="icon"
                className="size-9 shrink-0"
                aria-label={isSearchOpen ? 'Close search' : 'Search in conversation'}
                onClick={() => setIsSearchOpen((open) => !open)}
              />
            }
          >
            <Search className="size-4" />
          </TooltipTrigger>
          <TooltipContent>{isSearchOpen ? 'Close search' : 'Search in messages'}</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon"
                className="size-9 shrink-0 xl:hidden"
                onClick={onOpenContext}
                aria-label="Open customer context"
              />
            }
          >
            <PanelRightOpen className="size-4" />
          </TooltipTrigger>
          <TooltipContent>Customer context &amp; notes</TooltipContent>
        </Tooltip>
      </header>

      <div className="flex w-full min-w-0 shrink-0 items-center gap-1.5 overflow-x-auto border-b border-border bg-card/80 px-2 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:px-3">
        {!conversation.assignee && messaging.capabilities.includes('messaging.claim') ? (
          <Button
            variant="outline"
            size="sm"
            className="h-7 shrink-0 gap-1 text-xs sm:hidden"
            aria-busy={isClaiming}
            disabled={isClaiming}
            onClick={() => void claimConversation(conversation.id)}
          >
            {isClaiming ? <Loader2 className="size-3.5 animate-spin" /> : <UserRoundCheck className="size-3.5" />}
            Claim
          </Button>
        ) : null}
        {canManageStatus ? (
          <div className="flex shrink-0 items-center gap-1 sm:hidden">
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button variant="outline" size="sm" className="h-7 gap-1 px-2 text-xs">
                    <StatusBadge status={conversation.status} />
                    <ChevronDown className="size-3" />
                  </Button>
                }
              />
              <DropdownMenuContent align="start">
                <DropdownMenuLabel>Conversation status</DropdownMenuLabel>
                {statuses.map((status) => (
                  <DropdownMenuItem key={status} onClick={() => void messaging.setStatus(status)}>
                    {status === conversation.status ? (
                      <Check className="size-4" />
                    ) : (
                      <span className="size-4" />
                    )}
                    {status.toLowerCase()}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            {conversation.status !== 'RESOLVED' && conversation.status !== 'CLOSED' ? (
              <Button
                variant="ghost"
                size="icon-sm"
                className="size-7 text-success hover:bg-success/10 hover:text-success"
                aria-label="Mark resolved"
                onClick={() => void messaging.setStatus('RESOLVED')}
              >
                <CheckCircle2 className="size-3.5" />
              </Button>
            ) : conversation.status === 'RESOLVED' || conversation.customerFollowUpRequested ? (
              <Button
                variant="ghost"
                size="icon-sm"
                className="size-7"
                aria-label="Reopen conversation"
                onClick={() => void messaging.setStatus('OPEN')}
              >
                <RotateCcw className="size-3.5" />
              </Button>
            ) : null}
          </div>
        ) : null}
        {canManagePriority ? (
          <Button
            variant={conversation.isStarred ? 'secondary' : 'ghost'}
            size="icon-sm"
            className="size-7 shrink-0 sm:hidden"
            aria-label={conversation.isStarred ? 'Remove star' : 'Star conversation'}
            onClick={() =>
              void messaging.setPriority(conversation.priority, !conversation.isStarred)
            }
          >
            <Star className={cn('size-3.5', conversation.isStarred && 'fill-warning text-warning')} />
          </Button>
        ) : null}
        {canManagePriority ? (
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="sm" />}>
              Priority: {conversation.priority.toLowerCase()} <ChevronDown className="size-3.5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              {priorities.map((priority) => (
                <DropdownMenuItem
                  key={priority}
                  onClick={() => void messaging.setPriority(priority)}
                >
                  {priority.toLowerCase()}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
        {canAssign ? (
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="sm" />}>
              {conversation.assignee?.displayName ?? 'Assign'} <ChevronDown className="size-3.5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="max-h-60 overflow-y-auto">
              <DropdownMenuItem
                onClick={() => void messaging.assign(null, 'Released from workspace')}
              >
                Unassigned
              </DropdownMenuItem>
              {agents.map((agent) => (
                <DropdownMenuItem
                  key={agent.membershipId}
                  onClick={() =>
                    void messaging.assign(agent.membershipId, 'Assigned from workspace')
                  }
                >
                  <span
                    className={cn(
                      'size-2 rounded-full',
                      agent.effectiveStatus === 'ONLINE' ? 'bg-success' : 'bg-muted-foreground',
                    )}
                  />
                  {agent.displayName}
                  <span className="ml-auto text-xs text-muted-foreground">
                    {agent.effectiveStatus.toLowerCase()}
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
        {conversation.followUp ? (
          <Badge
            variant="outline"
            className={cn(conversation.followUp.isOverdue && 'border-destructive text-destructive')}
          >
            <Clock3 className="size-3" /> Follow-up {formatDateTime(conversation.followUp.dueAt)}
          </Badge>
        ) : null}
      </div>

      {conversation.channel.kind === 'FACEBOOK' ? (
        <FacebookConversationContext context={conversation.providerContext} />
      ) : null}

      {conversation.channel.kind === 'INSTAGRAM' ? (
        <InstagramConversationContext context={conversation.providerContext} />
      ) : null}

      <MessageTranscript
        isSearchOpen={isSearchOpen}
        onCloseSearch={() => setIsSearchOpen(false)}
        canReact={canReply && conversation.channel.kind === 'FACEBOOK'}
        onReply={canReply ? setReplyingTo : undefined}
        onReact={canReply && conversation.channel.kind === 'FACEBOOK' ? handleReact : undefined}
      />
      <Composer
        canReply={canReply && conversation.capabilities.replies}
        savedReplies={savedReplies}
        replyingTo={replyingTo}
        onClearReply={() => setReplyingTo(null)}
      />
    </section>
  );
}

function record(value: unknown): Readonly<Record<string, unknown>> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Readonly<Record<string, unknown>>)
    : null;
}

function FacebookConversationContext({ context }: { context: Readonly<Record<string, unknown>> }) {
  const facebook = record(context.facebook);
  if (!facebook) return null;
  const referral = record(facebook.referral);
  const adsContext = record(referral?.adsContextData);
  const handover = record(facebook.handover);
  const details = [
    facebook.channel === 'STANDBY' ? 'Received via standby' : null,
    referral
      ? `Ad / Ref: ${typeof adsContext?.ad_title === 'string' && adsContext.ad_title ? adsContext.ad_title : typeof referral.adId === 'string' ? referral.adId : typeof referral.ref === 'string' ? referral.ref : 'attributed'}`
      : null,
    handover && typeof handover.eventKind === 'string'
      ? `Handover: ${handover.eventKind.toLowerCase().replaceAll('_', ' ')}`
      : null,
    typeof facebook.quickReplyPayload === 'string' ? 'Quick reply received' : null,
    typeof facebook.postbackPayload === 'string' ? 'Postback received' : null,
  ].filter((item): item is string => Boolean(item));
  if (!details.length) return null;
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border bg-info/10 px-3 py-2 text-[11px] text-muted-foreground">
      <Facebook className="size-3.5 text-info" aria-hidden="true" />
      {details.map((detail) => (
        <Badge key={detail} variant="outline" className="bg-card text-[10px]">
          {detail}
        </Badge>
      ))}
    </div>
  );
}

function InstagramConversationContext({ context }: { context: Readonly<Record<string, unknown>> }) {
  const instagram = record(context.instagram);
  if (!instagram) return null;
  const folder = typeof instagram.folder === 'string' ? instagram.folder : 'UNKNOWN';
  const referral = record(instagram.referral);
  const reaction = record(instagram.reaction);
  const replyTo = record(instagram.replyTo);
  const details = [
    folder !== 'UNKNOWN' ? `Native folder: ${folder}` : null,
    referral ? 'Referral context received' : null,
    reaction
      ? `Reaction: ${typeof reaction.emoji === 'string' ? reaction.emoji : 'updated'}`
      : null,
    replyTo ? 'Reply or story context received' : null,
    typeof instagram.quickReplyPayload === 'string' ? 'Quick reply received' : null,
    typeof instagram.postbackPayload === 'string' ? 'Postback received' : null,
  ].filter((item): item is string => Boolean(item));
  if (!details.length) return null;
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border bg-primary-subtle px-3 py-2 text-[11px] text-muted-foreground">
      <Instagram className="size-3.5 text-primary" aria-hidden="true" />
      {details.map((detail) => (
        <Badge key={detail} variant="outline" className="bg-card text-[10px]">
          {detail}
        </Badge>
      ))}
      <span className="ml-auto">
        Instagram folders remain separate from Maevelle workflow status.
      </span>
    </div>
  );
}

function Composer({
  canReply,
  savedReplies,
  replyingTo,
  onClearReply,
}: {
  canReply: boolean;
  savedReplies: readonly SavedReplyView[];
  replyingTo: MessageView | null;
  onClearReply: () => void;
}) {
  const messaging = useMessaging();
  const [text, setText] = useState('');
  const [attachmentIds, setAttachmentIds] = useState<readonly string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [replyQuery, setReplyQuery] = useState('');
  const [replyOpen, setReplyOpen] = useState(false);
  const [productOpen, setProductOpen] = useState(false);
  const [productQuery, setProductQuery] = useState('');
  const [productResults, setProductResults] = useState<readonly ChatProductCardPayload[]>([]);
  const [selectedProduct, setSelectedProduct] = useState<ChatProductCardPayload | null>(null);
  const [searchingProducts, setSearchingProducts] = useState(false);
  const [slashDismissed, setSlashDismissed] = useState(false);
  const [slashIndex, setSlashIndex] = useState(0);
  const lastTypingEmitRef = useRef(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (replyingTo) textareaRef.current?.focus();
  }, [replyingTo]);
  const [eligibility, setEligibility] = useState<
    FacebookReplyEligibility | InstagramReplyEligibility | null
  >(null);
  const [eligibilityState, setEligibilityState] = useState<'idle' | 'loading' | 'ready' | 'error'>(
    'idle',
  );
  const conversation = messaging.conversation;
  const isFacebook = conversation?.channel.kind === 'FACEBOOK';
  const isInstagram = conversation?.channel.kind === 'INSTAGRAM';
  const isMeta = isFacebook || isInstagram;
  const operationGenerationRef = useRef(0);
  const sendingRef = useRef(false);

  useEffect(() => {
    operationGenerationRef.current += 1;
    sendingRef.current = false;
    setText('');
    setAttachmentIds([]);
    setUploading(false);
    setSending(false);
    setReplyQuery('');
    setReplyOpen(false);
    setProductOpen(false);
    setProductQuery('');
    setProductResults([]);
    setSelectedProduct(null);
    setSlashDismissed(false);
  }, [conversation?.id]);

  useEffect(() => {
    if (!productOpen || productQuery.trim().length < 2) {
      setProductResults([]);
      return;
    }
    const controller = new AbortController();
    setSearchingProducts(true);
    const timer = setTimeout(() => {
      void api
        .searchCatalogCards(productQuery.trim(), controller.signal)
        .then(setProductResults)
        .catch(() => setProductResults([]))
        .finally(() => setSearchingProducts(false));
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [productOpen, productQuery]);

  const refreshEligibility = useCallback(
    async (signal?: AbortSignal) => {
      if (!conversation?.id || !isMeta) {
        setEligibility(null);
        setEligibilityState('idle');
        return;
      }
      setEligibilityState('loading');
      try {
        const next = isInstagram
          ? await instagramApi.getInstagramReplyEligibility(conversation.id, signal)
          : await api.getFacebookReplyEligibility(conversation.id, signal);
        setEligibility(next);
        setEligibilityState('ready');
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === 'AbortError') return;
        setEligibility(null);
        setEligibilityState('error');
      }
    },
    [conversation?.id, isInstagram, isMeta],
  );

  useEffect(() => {
    const controller = new AbortController();
    void refreshEligibility(controller.signal);
    return () => controller.abort();
  }, [messaging.messages.length, refreshEligibility]);

  useEffect(() => {
    if (!isMeta || !eligibility?.allowed || !eligibility.eligibleUntil) return;
    const remaining = new Date(eligibility.eligibleUntil).getTime() - Date.now();
    if (remaining <= 0) {
      void refreshEligibility();
      return;
    }
    const timer = setTimeout(
      () => void refreshEligibility(),
      Math.min(remaining + 250, 2_147_000_000),
    );
    return () => clearTimeout(timer);
  }, [eligibility?.allowed, eligibility?.eligibleUntil, isMeta, refreshEligibility]);

  const filteredReplies = savedReplies.filter((reply) => {
    if (!replyQuery.trim()) return true;
    const q = replyQuery.toLowerCase();
    return (
      reply.title.toLowerCase().includes(q) ||
      reply.body.toLowerCase().includes(q) ||
      (reply.shortcut && reply.shortcut.toLowerCase().includes(q))
    );
  });

  // Inline `/shortcut` trigger for keyboard-first saved reply insertion.
  const slashMatch = !slashDismissed ? /(?:^|\s)\/([a-z0-9_-]{0,30})$/i.exec(text) : null;
  const slashQuery = slashMatch ? (slashMatch[1] ?? '').toLowerCase() : null;
  const slashReplies =
    slashQuery !== null
      ? savedReplies
          .filter((reply) => {
            if (!slashQuery) return true;
            return (
              reply.shortcut?.toLowerCase().includes(slashQuery) ||
              reply.title.toLowerCase().includes(slashQuery)
            );
          })
          .slice(0, 6)
      : [];

  function insertSlashReply(reply: SavedReplyView) {
    setText((current) =>
      current.replace(/(^|\s)\/[a-z0-9_-]{0,30}$/i, (_match, prefix: string) => `${prefix}${reply.body}`),
    );
    setSlashDismissed(true);
    setSlashIndex(0);
  }

  async function submit() {
    if (
      sendingRef.current ||
      !conversation ||
      (!text.trim() && !attachmentIds.length && !selectedProduct)
    )
      return;
    const instagramDraftIssue = isInstagram
      ? instagramReplyDraftIssue(text, attachmentIds.length)
      : null;
    if (instagramDraftIssue) {
      toast.add({
        title: 'Choose Text or 1 Image',
        description: instagramDraftIssue,
        type: 'warning',
      });
      return;
    }
    const generation = operationGenerationRef.current;
    sendingRef.current = true;
    setSending(true);
    try {
      if (isMeta) {
        try {
          const latest = isInstagram
            ? await instagramApi.getInstagramReplyEligibility(conversation.id)
            : await api.getFacebookReplyEligibility(conversation.id);
          if (generation !== operationGenerationRef.current) return;
          setEligibility(latest);
          setEligibilityState('ready');
          if (!latest.allowed) {
            toast.add({
              title: isInstagram
                ? instagramReplyCopy(latest.reason).title
                : 'Messenger Reply Restricted',
              description: isInstagram
                ? instagramReplyCopy(latest.reason).description
                : 'The current Meta reply window or connection state does not allow this send.',
              type: 'warning',
            });
            return;
          }
        } catch {
          if (generation !== operationGenerationRef.current) return;
          setEligibilityState('error');
          toast.add({
            title: 'Reply Eligibility Could Not Be Verified',
            description: 'The message was not sent. Check the connection and try again.',
            type: 'error',
          });
          return;
        }
      }
      const queued = await messaging.send(
        text,
        attachmentIds,
        selectedProduct
          ? { productId: selectedProduct.productId, variantId: selectedProduct.variantId ?? null }
          : undefined,
        replyingTo?.id ?? null,
      );
      if (queued && generation === operationGenerationRef.current) {
        // The pending message now owns this immutable draft, including uncertain outcomes.
        setText('');
        setAttachmentIds([]);
        setSelectedProduct(null);
        onClearReply();
      }
      if (isMeta) void refreshEligibility();
    } finally {
      if (generation === operationGenerationRef.current) {
        sendingRef.current = false;
        setSending(false);
      }
    }
  }

  async function attach(file: File) {
    if (!conversation) return;
    const generation = operationGenerationRef.current;
    const conversationId = conversation.id;
    if (isMeta && attachmentIds.length >= 1) {
      toast.add({
        title: 'Single image limit',
        description: `${isInstagram ? 'Instagram' : 'Facebook Messenger'} allows at most 1 image attachment per outgoing message.`,
        type: 'warning',
      });
      return;
    }
    if (isInstagram && text.trim()) {
      toast.add({
        title: 'Choose Text or 1 Image',
        description: 'Clear the text before attaching an Instagram image reply.',
        type: 'warning',
      });
      return;
    }
    setUploading(true);
    try {
      const assetId = await api.uploadStaffAttachment(conversationId, file);
      if (generation !== operationGenerationRef.current) return;
      setAttachmentIds((current) => [...current, assetId]);
      toast.add({ title: 'Image ready to send', type: 'success' });
    } catch (error) {
      if (generation !== operationGenerationRef.current) return;
      toast.add({
        title: 'Image upload failed',
        description: error instanceof Error ? error.message : 'Try again.',
        type: 'error',
      });
    } finally {
      if (generation === operationGenerationRef.current) setUploading(false);
    }
  }

  const isMetaBlocked = isMeta && (eligibilityState !== 'ready' || !eligibility?.allowed);
  const instagramMixedPayload = isInstagram && Boolean(text.trim() && attachmentIds.length);

  if (!canReply)
    return (
      <div className="shrink-0 border-t border-border bg-card p-3 text-center text-sm text-muted-foreground">
        Replies are unavailable for this conversation or your current access.
      </div>
    );

  return (
    <div className="shrink-0 border-t border-border bg-card p-3 pb-[max(.75rem,env(safe-area-inset-bottom))]">
      {isMeta && eligibilityState === 'loading' ? (
        <div
          className="mx-auto mb-2.5 flex max-w-3xl items-center gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground"
          aria-live="polite"
        >
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> Checking provider reply
          eligibility…
        </div>
      ) : null}
      {isMeta && eligibilityState === 'error' ? (
        <div
          className="mx-auto mb-2.5 flex max-w-3xl flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs"
          aria-live="polite"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle className="size-4 text-warning" aria-hidden="true" /> Reply eligibility
            could not be verified. Sending remains disabled.
          </span>
          <Button variant="outline" size="xs" onClick={() => void refreshEligibility()}>
            Retry Check
          </Button>
        </div>
      ) : null}
      {isMeta && eligibilityState === 'ready' && eligibility ? (
        <div className="mx-auto max-w-3xl mb-2.5">
          {eligibility.allowed ? (
            <div className="flex items-center justify-between rounded-lg border border-primary/20 bg-primary-subtle px-3 py-1.5 text-xs text-foreground">
              <span className="flex items-center gap-1.5 font-medium">
                {isInstagram ? (
                  <Instagram className="size-3.5 text-primary" aria-hidden="true" />
                ) : (
                  <Facebook className="size-3.5 text-info" aria-hidden="true" />
                )}
                {isInstagram
                  ? 'Instagram 24-hour reply window active'
                  : (eligibility as FacebookReplyEligibility).windowMode === 'HUMAN_AGENT_7D'
                    ? 'Messenger 7-day Human Agent window active'
                    : 'Messenger 24-hour reply window active'}
              </span>
              {eligibility.eligibleUntil ? (
                <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  Expires{' '}
                  {formatDistanceToNowStrict(new Date(eligibility.eligibleUntil), {
                    addSuffix: true,
                  })}
                </span>
              ) : null}
            </div>
          ) : (
            <div className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs text-foreground space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-warning">
                  <AlertTriangle className="size-4 shrink-0" />
                  <span>
                    {isInstagram
                      ? instagramReplyCopy(eligibility.reason).title
                      : eligibility.reason === 'WINDOW_CLOSED'
                        ? 'Messenger 24-Hour Reply Window Closed'
                        : eligibility.reason === 'NO_CUSTOMER_MESSAGE'
                          ? 'Awaiting Customer Message'
                          : eligibility.reason === 'PERMISSION_MISSING'
                            ? 'Facebook Permission Missing'
                            : eligibility.reason === 'ACTIVATION_INCOMPLETE'
                              ? 'Channel Activation Pending'
                              : 'Replies Unavailable'}
                  </span>
                </div>
                <Badge
                  variant="outline"
                  className="text-[10px] font-mono border-warning/40 bg-card text-foreground"
                >
                  {eligibility.nextAction}
                </Badge>
              </div>
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                {isInstagram
                  ? instagramReplyCopy(eligibility.reason).description
                  : eligibility.reason === 'WINDOW_CLOSED'
                    ? 'Meta platform policy permits standard replies within 24 hours of the customer’s latest message. A new message from the customer is required to send standard replies.'
                    : eligibility.reason === 'NO_CUSTOMER_MESSAGE'
                      ? 'A customer must send an initial message to this Facebook Page to open the 24-hour reply window.'
                      : eligibility.reason === 'PERMISSION_MISSING'
                        ? 'Page messaging permissions are missing or the token expired. Please reauthorize in Channel Settings.'
                        : eligibility.reason === 'ACTIVATION_INCOMPLETE'
                          ? 'Facebook webhook subscription or Conversation Routing review is required in Channel Settings.'
                          : 'Messenger sending is restricted under current connection status.'}
              </p>
            </div>
          )}
        </div>
      ) : null}

      {messaging.contactTyping ? (
        <motion.div
          animate={{ opacity: 1, y: 0 }}
          aria-live="polite"
          className="mx-auto mb-2 flex max-w-3xl items-center gap-2 px-1 text-xs text-muted-foreground"
          initial={{ opacity: 0, y: 4 }}
          transition={{ duration: 0.14 }}
        >
          <span className="inline-flex items-center gap-1" aria-hidden="true">
            {[0, 1, 2].map((index) => (
              <motion.span
                key={index}
                animate={{ y: [0, -3.5, 0], opacity: [0.45, 1, 0.45] }}
                className="size-1.5 rounded-full bg-primary"
                transition={{
                  duration: 0.9,
                  repeat: Infinity,
                  delay: index * 0.14,
                  ease: 'easeInOut',
                }}
              />
            ))}
          </span>
          <span>Customer is typing…</span>
        </motion.div>
      ) : null}

      <AnimatePresence initial={false}>
        {slashReplies.length ? (
          <motion.div
            animate={{ opacity: 1, y: 0, scale: 1 }}
            aria-label="Quick saved replies"
            className="mx-auto mb-2 max-w-3xl overflow-hidden rounded-xl border border-border bg-popover shadow-md"
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            key="slash-replies-popover"
            role="listbox"
            transition={{ duration: 0.14, ease: ADMIN_EASE }}
          >
            <div className="flex items-center justify-between border-b border-border/60 bg-muted/40 px-3 py-1.5 text-[10px] font-medium text-muted-foreground">
              <span>Saved replies</span>
              <span className="font-mono">↑↓ · Enter / Tab · Esc</span>
            </div>
            {slashReplies.map((reply, index) => {
              const highlighted = index === Math.min(slashIndex, slashReplies.length - 1);
              return (
                <button
                  key={reply.id}
                  aria-selected={highlighted}
                  role="option"
                  type="button"
                  onMouseEnter={() => setSlashIndex(index)}
                  onClick={() => insertSlashReply(reply)}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 border-b border-border/60 px-3 py-2 text-left text-xs transition-colors duration-150 last:border-b-0',
                    highlighted ? 'bg-primary-subtle text-foreground' : 'hover:bg-muted/70',
                  )}
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-foreground">{reply.title}</p>
                    <p className="truncate text-[11px] text-muted-foreground">{reply.body}</p>
                  </div>
                  {reply.shortcut ? (
                    <Badge
                      variant="outline"
                      className={cn(
                        'shrink-0 font-mono text-[10px]',
                        highlighted && 'border-primary/40 text-primary',
                      )}
                    >
                      /{reply.shortcut}
                    </Badge>
                  ) : null}
                </button>
              );
            })}
          </motion.div>
        ) : null}
      </AnimatePresence>

      <div
        className={cn(
          'mx-auto max-w-3xl rounded-xl border border-border bg-background p-2 focus-within:ring-2 focus-within:ring-ring/40 transition-opacity',
          isMetaBlocked && 'cursor-not-allowed bg-muted/30 opacity-60',
        )}
      >
        {replyingTo ? (
          <div className="mb-2 flex items-center justify-between gap-2 rounded-lg border-l-2 border-primary bg-muted/50 px-2.5 py-1.5 text-xs">
            <div className="min-w-0">
              <p className="truncate font-medium text-foreground">
                Replying to {replyingTo.sender.name ?? (replyingTo.direction === 'OUTBOUND' ? 'Page' : 'Customer')}
              </p>
              <p className="truncate text-muted-foreground">
                {replyingTo.text ?? 'Attachment message'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClearReply}
              className="rounded-sm p-1 text-muted-foreground hover:text-foreground"
              aria-label="Cancel reply"
            >
              <X className="size-3.5" />
            </button>
          </div>
        ) : null}
        <Textarea
          ref={textareaRef}
          value={text}
          name="customer-reply"
          autoComplete="off"
          disabled={sending || isMetaBlocked || (isInstagram && attachmentIds.length > 0)}
          onPaste={(event) => {
            if (isMetaBlocked || uploading || sending) return;
            const file = Array.from(event.clipboardData?.files ?? []).find((candidate) =>
              ['image/jpeg', 'image/png', 'image/webp'].includes(candidate.type),
            );
            if (!file) return;
            if (isMeta && selectedProduct) {
              toast.add({
                title: 'Remove product card first',
                description: 'Meta replies cannot mix a product card and an image attachment.',
                type: 'warning',
              });
              return;
            }
            event.preventDefault();
            void attach(file);
          }}
          onChange={(event) => {
            const nextValue = event.target.value;
            setText(nextValue);
            setSlashDismissed(false);
            setSlashIndex(0);
            if (
              nextValue.trim() &&
              Date.now() - lastTypingEmitRef.current > 2_500
            ) {
              if (conversation?.channel.kind === 'WEBSITE') {
                lastTypingEmitRef.current = Date.now();
                void api.sendTyping(conversation.id, true);
              } else if (conversation?.channel.kind === 'FACEBOOK' && !isMetaBlocked) {
                lastTypingEmitRef.current = Date.now();
                void facebookApi.sendFacebookSenderAction(conversation.id, 'typing_on').catch(() => undefined);
              }
            }
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && replyingTo && !slashReplies.length) {
              event.preventDefault();
              onClearReply();
              return;
            }
            if (slashReplies.length) {
              if (event.key === 'Escape') {
                event.preventDefault();
                setSlashDismissed(true);
                return;
              }
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setSlashIndex((current) => (current + 1) % slashReplies.length);
                return;
              }
              if (event.key === 'ArrowUp') {
                event.preventDefault();
                setSlashIndex(
                  (current) => (current - 1 + slashReplies.length) % slashReplies.length,
                );
                return;
              }
              if (event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey)) {
                const picked = slashReplies[Math.min(slashIndex, slashReplies.length - 1)];
                if (picked) {
                  event.preventDefault();
                  insertSlashReply(picked);
                  return;
                }
              }
            }
            if (
              isSendKeyboardShortcut({
                key: event.key,
                shiftKey: event.shiftKey,
                isComposing: event.nativeEvent.isComposing,
              }) &&
              !isMetaBlocked
            ) {
              event.preventDefault();
              void submit();
            }
          }}
          placeholder={
            isMetaBlocked
              ? 'Replies restricted by provider policy…'
              : isInstagram && attachmentIds.length
                ? 'Remove the image to send text…'
                : 'Reply to the customer…'
          }
          aria-label="Customer reply"
          maxLength={conversation?.capabilities.maximumTextLength ?? (isInstagram ? 1000 : isFacebook ? 2000 : 10000)}
          className="max-h-40 min-h-14 resize-none overflow-y-auto border-0 bg-transparent shadow-none [field-sizing:content] focus-visible:ring-0 disabled:cursor-not-allowed sm:min-h-20"
        />
        {selectedProduct ? (
          <div className="mb-2 flex items-center gap-2 rounded-lg border border-primary/25 bg-primary-subtle/50 p-2 text-xs">
            {selectedProduct.imageUrl ? (
              <img
                src={selectedProduct.imageUrl}
                alt={selectedProduct.title}
                className="size-9 shrink-0 rounded-md object-cover"
              />
            ) : null}
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium text-foreground">{selectedProduct.title}</p>
              {selectedProduct.priceAmount ? (
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {selectedProduct.currency === 'BDT' ? '৳' : `${selectedProduct.currency} `}
                  {Number(selectedProduct.priceAmount).toLocaleString('en-BD')}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => setSelectedProduct(null)}
              className="rounded-sm p-1 hover:text-destructive"
              aria-label="Remove product card"
            >
              <X className="size-3.5" />
            </button>
          </div>
        ) : null}
        {attachmentIds.length ? (
          <div className="mb-2 flex flex-wrap gap-1">
            <Badge variant="secondary" className="gap-1">
              {attachmentIds.length} image{attachmentIds.length === 1 ? '' : 's'} ready
              <button
                type="button"
                onClick={() => setAttachmentIds([])}
                className="rounded-sm hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label="Remove attached image"
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            </Badge>
          </div>
        ) : null}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1">
            <EmojiQuickPicker
              disabled={sending || isMetaBlocked || (isInstagram && attachmentIds.length > 0)}
              onSelect={(emoji) => {
                const el = textareaRef.current;
                if (!el) {
                  setText((current) => `${current}${emoji}`);
                  return;
                }
                const start = el.selectionStart ?? text.length;
                const end = el.selectionEnd ?? text.length;
                const next = `${text.slice(0, start)}${emoji}${text.slice(end)}`;
                setText(next);
                requestAnimationFrame(() => {
                  el.focus();
                  el.setSelectionRange(start + emoji.length, start + emoji.length);
                });
              }}
            />
            {conversation?.capabilities.attachments ? (
              <Button
                variant="ghost"
                size="icon"
                disabled={
                  uploading ||
                  sending ||
                  isMetaBlocked ||
                  (isMeta && (attachmentIds.length >= 1 || Boolean(selectedProduct))) ||
                  (isInstagram && Boolean(text.trim()))
                }
                render={<label />}
                aria-label="Attach image"
                title={
                  isMeta && selectedProduct
                    ? 'Remove the product card before attaching an image'
                    : isMeta && attachmentIds.length >= 1
                      ? `Only 1 image is allowed per ${isInstagram ? 'Instagram' : 'Facebook'} reply`
                      : isInstagram && text.trim()
                        ? 'Clear text before attaching an Instagram image'
                        : 'Attach image (or paste screenshot)'
                }
              >
                {uploading ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <ImagePlus className="size-4" />
                )}
                <input
                  type="file"
                  accept={
                    isMeta
                      ? eligibility?.supportedAttachmentMimeTypes.join(',') ||
                        'image/jpeg,image/png,image/webp'
                      : 'image/jpeg,image/png,image/webp'
                  }
                  disabled={
                    uploading ||
                    sending ||
                    isMetaBlocked ||
                    (isMeta && (attachmentIds.length >= 1 || Boolean(selectedProduct))) ||
                    (isInstagram && Boolean(text.trim()))
                  }
                  className="sr-only"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void attach(file);
                    event.currentTarget.value = '';
                  }}
                />
              </Button>
            ) : null}
            {conversation?.channel.kind === 'WEBSITE' || conversation?.channel.kind === 'FACEBOOK' ? (
              <Popover open={productOpen} onOpenChange={setProductOpen}>
                <PopoverTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled={sending || isMetaBlocked || (isMeta && attachmentIds.length > 0)}
                      aria-label="Send product card"
                      title={
                        isMeta && attachmentIds.length > 0
                          ? 'Remove the image before attaching a product card'
                          : 'Attach product card'
                      }
                    />
                  }
                >
                  <ShoppingBag className="size-4" />
                </PopoverTrigger>
                <PopoverContent className="w-[min(20rem,calc(100vw-1.5rem))] p-3" align="start">
                <div className="space-y-2">
                  <SearchInput
                    value={productQuery}
                      onChange={setProductQuery}
                      onClear={() => setProductQuery('')}
                      placeholder="Search products…"
                      className="h-8 text-xs"
                    />
                    <div className="max-h-60 overflow-y-auto space-y-1">
                      {searchingProducts ? (
                        <p className="py-4 text-center text-xs text-muted-foreground">Searching…</p>
                      ) : productResults.length ? (
                        productResults.map((product) => (
                          <button
                            key={`${product.productId}-${product.variantId ?? ''}`}
                            type="button"
                            onClick={() => {
                              setSelectedProduct(product);
                              setProductOpen(false);
                            }}
                            className="flex w-full items-center gap-2 rounded-lg p-2 text-left transition-colors duration-150 hover:bg-muted"
                          >
                            {product.imageUrl ? (
                              <img
                                src={product.imageUrl}
                                alt={product.title}
                                className="size-9 shrink-0 rounded-md object-cover"
                              />
                            ) : (
                              <ShoppingBag className="size-5 shrink-0 text-muted-foreground" />
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-medium">{product.title}</p>
                              <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                                {product.priceAmount
                                  ? `${product.currency === 'BDT' ? '৳' : `${product.currency} `}${Number(product.priceAmount).toLocaleString('en-BD')}`
                                  : 'Price unavailable'}
                                {product.inStock === false ? ' · Out of stock' : ''}
                              </p>
                            </div>
                          </button>
                        ))
                      ) : (
                        <p className="py-4 text-center text-xs text-muted-foreground">
                          {productQuery.trim().length < 2
                            ? 'Type at least 2 characters'
                            : 'No matching products'}
                        </p>
                      )}
                    </div>
                  </div>
                </PopoverContent>
              </Popover>
            ) : null}
            <Popover open={replyOpen} onOpenChange={setReplyOpen}>
              <PopoverTrigger
                render={
                  <Button variant="ghost" size="sm" className="shrink-0 gap-1 px-2 text-xs">
                    <span className="sm:hidden">Templates</span>
                    <span className="hidden sm:inline">Saved replies</span>
                    <ChevronDown className="size-3" />
                  </Button>
                }
              />
              <PopoverContent className="w-[min(20rem,calc(100vw-1.5rem))] p-3" align="start">
                {savedReplies.length ? (
                  <div className="space-y-2">
                    <SearchInput
                      value={replyQuery}
                      onChange={setReplyQuery}
                      onClear={() => setReplyQuery('')}
                      placeholder="Search saved replies…"
                      className="h-8 text-xs"
                    />
                    <div className="max-h-60 overflow-y-auto space-y-1">
                      {filteredReplies.map((reply) => (
                        <button
                          key={reply.id}
                          type="button"
                          onClick={() => {
                            setText((current) => `${current}${current ? '\n' : ''}${reply.body}`);
                            setReplyOpen(false);
                          }}
                          className="w-full text-left rounded-lg p-2 transition-colors hover:bg-muted/80 focus-visible:bg-muted/80 focus-visible:outline-none"
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <p className="truncate text-xs font-medium text-foreground">
                              {reply.title}
                            </p>
                            {reply.shortcut ? (
                              <Badge
                                variant="outline"
                                className="font-mono text-[9px] px-1 py-0 shrink-0"
                              >
                                {reply.shortcut}
                              </Badge>
                            ) : null}
                          </div>
                          <p className="line-clamp-2 text-[11px] text-muted-foreground mt-0.5">
                            {reply.body}
                          </p>
                        </button>
                      ))}
                      {!filteredReplies.length ? (
                        <p className="py-4 text-center text-xs text-muted-foreground">
                          No matching replies
                        </p>
                      ) : null}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground py-2 text-center">
                    No saved replies yet
                  </p>
                )}
              </PopoverContent>
            </Popover>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {isMeta && text.length > 0 ? (
              <span
                className={cn(
                  'min-w-[6ch] text-right font-mono text-[10px] tabular-nums',
                  text.length >= (conversation?.capabilities.maximumTextLength ?? (isInstagram ? 1000 : 2000)) * 0.9
                    ? 'text-warning'
                    : 'text-muted-foreground',
                )}
              >
                {text.length}/{conversation?.capabilities.maximumTextLength ?? (isInstagram ? 1000 : 2000)}
              </span>
            ) : null}
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    size="sm"
                    className="h-9 shrink-0 gap-1.5 px-3"
                    disabled={
                      (!text.trim() && !attachmentIds.length && !selectedProduct) ||
                      uploading ||
                      sending ||
                      isMetaBlocked ||
                      instagramMixedPayload
                    }
                    onClick={() => void submit()}
                  />
                }
              >
                <Send className="size-4" />
                <span>Send</span>
              </TooltipTrigger>
              <TooltipContent>Send message (Enter)</TooltipContent>
            </Tooltip>
          </div>
        </div>
      </div>
      <p className="mt-1 hidden text-center text-[10px] text-muted-foreground sm:block">
        Enter to send · Shift+Enter for new line · Type / for saved replies
      </p>
    </div>
  );
}
