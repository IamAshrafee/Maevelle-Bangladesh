'use client';

import {
  Archive,
  ArrowDown,
  ArrowUp,
  Check,
  Clock3,
  Edit2,
  Facebook,
  Instagram,
  MessageSquare,
  Plus,
  Save,
  Settings2,
  Tag,
  UsersRound,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import type {
  AgentAvailabilityView,
  MessagingTag,
  SavedReplyView,
} from '@maevelle/contracts/messaging';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { EmptyState, ErrorState } from '@/components/ui/page-shell';
import { SearchInput } from '@/components/ui/search-input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/toast';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import * as api from './api';
import { FacebookSettingsPanel } from './facebook/facebook-settings-panel';
import { BusinessHoursSettings } from './business-hours-settings';
import { useMessaging } from './messaging-provider';
import type { AssignmentRuleView, ChannelSettingsView, NotificationPreferenceView } from './types';

type SettingsTab = 'channels' | 'hours' | 'routing' | 'content' | 'notifications';
type ChannelSubTab = 'website' | 'facebook' | 'instagram';

const InstagramSettingsPanel = dynamic(
  () =>
    import('./instagram/instagram-settings-panel').then((module) => module.InstagramSettingsPanel),
  {
    loading: () => (
      <div className="space-y-4 rounded-xl border border-border bg-card p-6">
        <div className="flex items-center gap-3">
          <Skeleton className="size-11 rounded-xl" />
          <div className="space-y-2 flex-1">
            <Skeleton className="h-4 w-44" />
            <Skeleton className="h-3 w-72 max-w-full" />
          </div>
        </div>
        <Skeleton className="h-24 w-full rounded-lg" />
      </div>
    ),
  },
);

export function SettingsView() {
  const messaging = useMessaging();
  const searchParams = useSearchParams();
  const hasFacebookParam = Boolean(searchParams.get('facebook'));
  const hasInstagramParam = Boolean(searchParams.get('instagram'));
  const [tab, setTabState] = useState<SettingsTab>('channels');
  const [channelSubTab, setChannelSubTabState] = useState<ChannelSubTab>(
    hasInstagramParam ? 'instagram' : hasFacebookParam ? 'facebook' : 'website',
  );
  const [mountedChannels, setMountedChannels] = useState<ReadonlySet<ChannelSubTab>>(
    () => new Set([hasInstagramParam ? 'instagram' : hasFacebookParam ? 'facebook' : 'website']),
  );
  const setTab = (next: SettingsTab) => setTabState(next);
  const setChannelSubTab = (next: ChannelSubTab) => {
    setChannelSubTabState(next);
    setMountedChannels((current) => (current.has(next) ? current : new Set(current).add(next)));
  };
  const [channels, setChannels] = useState<readonly ChannelSettingsView[]>([]);
  const [rules, setRules] = useState<readonly AssignmentRuleView[]>([]);
  const [tags, setTags] = useState<readonly MessagingTag[]>([]);
  const [replies, setReplies] = useState<readonly SavedReplyView[]>([]);
  const [agents, setAgents] = useState<readonly AgentAvailabilityView[]>([]);
  const [preferences, setPreferences] = useState<readonly NotificationPreferenceView[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');

  async function load(silent = false) {
    if (!silent) setState('loading');
    try {
      const [
        nextChannels,
        nextRules,
        nextTags,
        nextReplies,
        nextAgents,
        nextPreferences,
      ] = await Promise.all([
        api.listChannelSettings(),
        api.listAssignmentRules(),
        api.listTags(true),
        messaging.capabilities.includes('messaging.saved_replies.use')
          ? api.listSavedReplies(undefined, true)
          : Promise.resolve([]),
        messaging.capabilities.includes('messaging.availability.view')
          ? api.listEligibleAgents()
          : Promise.resolve([]),
        api.listNotificationPreferences(),
      ]);
      setChannels(nextChannels.filter((channel) => channel.channelKind === 'WEBSITE'));
      setRules(nextRules);
      setTags(nextTags);
      setReplies(nextReplies);
      setAgents(nextAgents);
      setPreferences(nextPreferences);
      setState('ready');
    } catch {
      if (!silent) setState('error');
    }
  }

  const silentReload = () => load(true);

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="h-full overflow-y-auto bg-background p-3 [scrollbar-width:thin] [scrollbar-color:color-mix(in_srgb,var(--muted-foreground)_40%,transparent)_transparent] sm:p-5">
      <div className="mx-auto max-w-6xl space-y-4">
        {/* Navigation Tabs Bar */}
        <div className="flex flex-col gap-2.5 border-b border-border/80 pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold tracking-tight">Messaging Settings</h2>
            <p className="text-xs text-muted-foreground">
              Channels, business hours, routing, replies, and alerts.
            </p>
          </div>

          <div className="flex gap-1 overflow-x-auto rounded-xl border border-border bg-card p-1 shadow-2xs [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {(
              [
                ['channels', 'Channels', MessageSquare],
                ['hours', 'Business Hours', Clock3],
                ['routing', 'Routing Rules', UsersRound],
                ['content', 'Content & Tags', Tag],
                ['notifications', 'Notifications', Settings2],
              ] as const
            ).map(([value, label, Icon]) => (
              <Button
                key={value}
                variant={tab === value ? 'secondary' : 'ghost'}
                size="sm"
                className="shrink-0 gap-1.5 h-8 text-xs font-medium"
                onClick={() => setTab(value)}
              >
                <Icon className="size-3.5" />
                {label}
              </Button>
            ))}
          </div>
        </div>

        {state === 'loading' && tab !== 'hours' ? (
          <div className="space-y-4" aria-label="Loading settings">
            <Skeleton className="h-10 w-full max-w-md rounded-xl" />
            <Card className="shadow-2xs border-border">
              <CardHeader className="space-y-2">
                <Skeleton className="h-5 w-48" />
                <Skeleton className="h-3.5 w-80 max-w-full" />
              </CardHeader>
              <CardContent className="space-y-4">
                <Skeleton className="h-16 w-full rounded-lg" />
                <Skeleton className="h-16 w-full rounded-lg" />
                <div className="flex justify-end">
                  <Skeleton className="h-9 w-40 rounded-md" />
                </div>
              </CardContent>
            </Card>
          </div>
        ) : null}

        {state === 'error' && tab !== 'hours' ? (
          <ErrorState
            title="Settings unavailable"
            message="Messaging settings could not be loaded. Check your connection and try again."
            onRetry={() => void load()}
            className="my-4"
          />
        ) : null}

        {state === 'ready' ? (
          <div
            aria-hidden={tab !== 'channels'}
            inert={tab !== 'channels'}
            className={cn(
              'space-y-4',
              tab !== 'channels' &&
                '[content-visibility:hidden] supports-[not(content-visibility:hidden)]:hidden',
            )}
          >
            <div className="flex max-w-md gap-1 overflow-x-auto rounded-xl border border-border bg-card p-1 shadow-2xs [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <Button
                variant={channelSubTab === 'website' ? 'secondary' : 'ghost'}
                size="sm"
                className="flex-1 text-xs gap-1.5 h-8 font-medium"
                onClick={() => setChannelSubTab('website')}
              >
                <MessageSquare className="size-3.5 text-primary" />
                Website Chat
              </Button>
              <Button
                variant={channelSubTab === 'facebook' ? 'secondary' : 'ghost'}
                size="sm"
                className="flex-1 text-xs gap-1.5 h-8 font-medium"
                onClick={() => setChannelSubTab('facebook')}
              >
                <Facebook className="size-3.5 text-info" />
                Messenger
              </Button>
              <Button
                variant={channelSubTab === 'instagram' ? 'secondary' : 'ghost'}
                size="sm"
                className="flex-1 text-xs gap-1.5 h-8 font-medium"
                onClick={() => setChannelSubTab('instagram')}
              >
                <Instagram className="size-3.5 text-primary" />
                Instagram
              </Button>
            </div>

            {mountedChannels.has('website') ? (
              <div
                aria-hidden={channelSubTab !== 'website'}
                inert={channelSubTab !== 'website'}
                className={cn(
                  channelSubTab !== 'website' &&
                    '[content-visibility:hidden] supports-[not(content-visibility:hidden)]:hidden',
                )}
              >
                <Channels channels={channels} onReload={silentReload} />
              </div>
            ) : null}
            {mountedChannels.has('facebook') ? (
              <div
                aria-hidden={channelSubTab !== 'facebook'}
                inert={channelSubTab !== 'facebook'}
                className={cn(
                  channelSubTab !== 'facebook' &&
                    '[content-visibility:hidden] supports-[not(content-visibility:hidden)]:hidden',
                )}
              >
                <FacebookSettingsPanel />
              </div>
            ) : null}
            {mountedChannels.has('instagram') ? (
              <div
                aria-hidden={channelSubTab !== 'instagram'}
                inert={channelSubTab !== 'instagram'}
                className={cn(
                  channelSubTab !== 'instagram' &&
                    '[content-visibility:hidden] supports-[not(content-visibility:hidden)]:hidden',
                )}
              >
                <InstagramSettingsPanel />
              </div>
            ) : null}
          </div>
        ) : null}

        <div hidden={tab !== 'hours'}>
          <BusinessHoursSettings />
        </div>

        {state === 'ready' && tab === 'routing' ? (
          <Routing
            rules={rules}
            agents={agents}
            canManageRules={messaging.capabilities.includes('messaging.settings.manage')}
            onReload={silentReload}
          />
        ) : null}

        {state === 'ready' && tab === 'content' ? (
          <ContentLibrary
            tags={tags}
            replies={replies}
            canManageTags={messaging.capabilities.includes('messaging.tags.manage')}
            canManageReplies={messaging.capabilities.includes('messaging.saved_replies.manage')}
            onReload={silentReload}
          />
        ) : null}

        {state === 'ready' && tab === 'notifications' ? (
          <Notifications preferences={preferences} onReload={silentReload} />
        ) : null}
      </div>
    </div>
  );
}

function Channels({
  channels,
  onReload,
}: {
  channels: readonly ChannelSettingsView[];
  onReload: () => Promise<void>;
}) {
  const [drafts, setDrafts] = useState(channels);
  const [savingId, setSavingId] = useState<string | null>(null);
  useEffect(() => setDrafts(channels), [channels]);

  if (!drafts.length)
    return (
      <EmptyState
        icon={MessageSquare}
        title="No website channel configured"
        description="Create the organization’s website messaging connection before configuring greetings and offline behavior."
        className="rounded-xl border border-dashed border-border bg-card shadow-2xs"
      />
    );

  return (
    <div className="space-y-4">
      {drafts.map((channel, index) => (
        <Card key={channel.id} className="shadow-2xs border-border">
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between pb-3">
            <div>
              <CardTitle className="text-base font-semibold">{channel.displayName}</CardTitle>
              <CardDescription className="text-xs">
                {channel.channelKind.toLowerCase()} channel · Status: {channel.status.toLowerCase()}
              </CardDescription>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer shrink-0">
              <Checkbox
                checked={channel.enabled}
                onCheckedChange={(checked) =>
                  setDrafts((current) =>
                    current.map((item, itemIndex) =>
                      itemIndex === index ? { ...item, enabled: Boolean(checked) } : item,
                    ),
                  )
                }
              />
              Channel enabled
            </label>
          </CardHeader>
          <CardContent className="space-y-4">
            <label className="block space-y-1.5 text-sm font-medium">
              <span>Customer greeting</span>
              <Textarea
                value={channel.greeting}
                onChange={(event) =>
                  setDrafts((current) =>
                    current.map((item, itemIndex) =>
                      itemIndex === index ? { ...item, greeting: event.target.value } : item,
                    ),
                  )
                }
                rows={2}
                placeholder="Welcome to Maevelle! How can our support team assist you today?"
              />
            </label>

            <label className="block space-y-1.5 text-sm font-medium">
              <span>Offline away message</span>
              <Textarea
                value={channel.offlineMessage}
                onChange={(event) =>
                  setDrafts((current) =>
                    current.map((item, itemIndex) =>
                      itemIndex === index ? { ...item, offlineMessage: event.target.value } : item,
                    ),
                  )
                }
                rows={2}
                placeholder="We are currently outside of business hours. Please leave your order number or question and we will respond first thing!"
              />
            </label>

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-2 border-t border-border/80">
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <Checkbox
                  checked={channel.acceptsOfflineMessages}
                  onCheckedChange={(checked) =>
                    setDrafts((current) =>
                      current.map((item, itemIndex) =>
                        itemIndex === index
                          ? { ...item, acceptsOfflineMessages: Boolean(checked) }
                          : item,
                      ),
                    )
                  }
                />
                Accept customer inquiries outside business hours
              </label>

              <Button
                disabled={savingId === channel.id}
                onClick={async () => {
                  setSavingId(channel.id);
                  try {
                    await api.updateChannelSettings(channel);
                    toast.add({ title: 'Channel settings saved', type: 'success' });
                    await onReload();
                  } catch (error) {
                    toast.add({
                      title: 'Could not save channel settings',
                      description: error instanceof Error ? error.message : 'Please try again.',
                      type: 'error',
                    });
                  } finally {
                    setSavingId(null);
                  }
                }}
                className="gap-1.5 self-end sm:self-auto"
              >
                <Save className="size-4" />
                {savingId === channel.id ? 'Saving…' : 'Save channel settings'}
              </Button>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function Routing({
  rules,
  agents,
  canManageRules,
  onReload,
}: {
  rules: readonly AssignmentRuleView[];
  agents: readonly AgentAvailabilityView[];
  canManageRules: boolean;
  onReload: () => Promise<void>;
}) {
  const [addRuleOpen, setAddRuleOpen] = useState(false);
  const [movingRule, setMovingRule] = useState(false);

  async function moveRule(rule: AssignmentRuleView, direction: 'up' | 'down') {
    if (movingRule) return;
    const currentIndex = rules.findIndex((r) => r.id === rule.id);
    const targetIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
    if (targetIndex < 0 || targetIndex >= rules.length) return;
    const targetRule = rules[targetIndex]!;

    setMovingRule(true);
    try {
      await api.swapAssignmentRules(rule, targetRule);
      await onReload();
    } catch (error) {
      toast.add({
        title: 'Could not reorder rules',
        description: error instanceof Error ? error.message : 'Please try again.',
        type: 'error',
      });
      await onReload();
    } finally {
      setMovingRule(false);
    }
  }

  async function toggleRule(rule: AssignmentRuleView) {
    try {
      await api.updateAssignmentRule({ ...rule, isEnabled: !rule.isEnabled });
      toast.add({
        title: rule.isEnabled ? 'Rule disabled' : 'Rule enabled',
        type: 'success',
      });
      await onReload();
    } catch {
      toast.add({ title: 'Could not update rule', type: 'error' });
    }
  }

  return (
    <div className="space-y-4">
      <Card className="shadow-2xs border-border">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between pb-3">
          <div>
            <CardTitle className="text-base font-semibold">Automated Assignment Rules</CardTitle>
            <CardDescription className="text-xs">
              Ordered rules evaluated sequentially to route incoming customer conversations to team
              members.
            </CardDescription>
          </div>
          {canManageRules ? (
            <Button
              size="sm"
              onClick={() => setAddRuleOpen(true)}
              className="gap-1.5 h-8 text-xs self-start sm:self-auto shrink-0"
            >
              <Plus className="size-4" /> Add Rule
            </Button>
          ) : null}
        </CardHeader>

        <CardContent>
          <Table density="comfortable" containerClassName="border border-border">
            <TableHeader>
              <TableRow>
                <TableHead className="w-24 text-center">Priority</TableHead>
                <TableHead>Rule Name</TableHead>
                <TableHead className="w-36">Channel Condition</TableHead>
                <TableHead className="w-48">Target Assignee</TableHead>
                <TableHead className="w-28 text-center">Status</TableHead>
                <TableHead className="w-32 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rules.map((rule, index) => {
                const assigneeId = rule.actions.membershipId;
                const agent = agents.find((a) => a.membershipId === assigneeId);
                const channel =
                  typeof rule.conditions.channelKind === 'string' ? rule.conditions.channelKind : 'Any channel';

                return (
                  <TableRow key={rule.id}>
                    {/* Order buttons */}
                    <TableCell className="text-center font-mono text-xs tabular-nums">
                      <div className="flex items-center justify-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="size-6 text-muted-foreground"
                          disabled={!canManageRules || movingRule || index === 0}
                          onClick={() => void moveRule(rule, 'up')}
                          aria-label="Move rule up"
                        >
                          <ArrowUp className="size-3" />
                        </Button>
                        <span className="w-4 text-center">{index + 1}</span>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="size-6 text-muted-foreground"
                          disabled={!canManageRules || movingRule || index === rules.length - 1}
                          onClick={() => void moveRule(rule, 'down')}
                          aria-label="Move rule down"
                        >
                          <ArrowDown className="size-3" />
                        </Button>
                      </div>
                    </TableCell>

                    {/* Rule name */}
                    <TableCell className="font-semibold text-xs text-foreground">
                      {rule.name}
                    </TableCell>

                    {/* Condition */}
                    <TableCell>
                      <Badge variant="outline" className="text-[10px] font-mono">
                        {channel}
                      </Badge>
                    </TableCell>

                    {/* Assignee */}
                    <TableCell className="text-xs">
                      {agent ? (
                        <div className="flex items-center gap-1.5 font-medium">
                          <span
                            className={cn(
                              'size-2 rounded-full',
                              agent.effectiveStatus === 'ONLINE'
                                ? 'bg-success'
                                : 'bg-muted-foreground',
                            )}
                          />
                          <span className="truncate max-w-36">{agent.displayName}</span>
                        </div>
                      ) : (
                        <span className="text-muted-foreground">
                          {rule.actions.assign === 'DEFAULT' ? 'Specified staff member' :
                            rule.actions.assign === 'UNASSIGNED' ? 'Leave unassigned' : 'Any eligible agent'}
                        </span>
                      )}
                    </TableCell>

                    {/* Status */}
                    <TableCell className="text-center">
                      <Badge
                        variant={rule.isEnabled ? 'secondary' : 'outline'}
                        className={cn(
                          'text-[10px]',
                          rule.isEnabled
                            ? 'bg-success/10 text-success border-success/20'
                            : 'text-muted-foreground',
                        )}
                      >
                        {rule.isEnabled ? 'Active' : 'Disabled'}
                      </Badge>
                    </TableCell>

                    {/* Actions */}
                    <TableCell className="text-right">
                      {canManageRules ? (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 px-2 text-xs"
                          disabled={movingRule}
                          onClick={() => void toggleRule(rule)}
                        >
                          {rule.isEnabled ? 'Disable' : 'Enable'}
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                );
              })}
              {!rules.length ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-8 text-center text-xs text-muted-foreground">
                    No automated assignment rules configured yet.
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Add Assignment Rule Modal Dialog */}
      <AddAssignmentRuleDialog
        open={addRuleOpen}
        onOpenChange={setAddRuleOpen}
        agents={agents}
        onCreated={onReload}
      />
    </div>
  );
}

function AddAssignmentRuleDialog({
  open,
  onOpenChange,
  agents,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agents: readonly AgentAvailabilityView[];
  onCreated: () => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [channel, setChannel] = useState('WEBSITE');
  const [agentId, setAgentId] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!name.trim() || !agentId) return;
    setBusy(true);
    try {
      await api.createAssignmentRule({
        name: name.trim(),
        isEnabled: true,
        conditions: { channelKind: channel },
        actions: { assign: 'DEFAULT', membershipId: agentId },
      });
      toast.add({ title: 'Assignment rule created', type: 'success' });
      setName('');
      setAgentId('');
      onOpenChange(false);
      await onCreated();
    } catch (error) {
      toast.add({
        title: 'Could not create assignment rule',
        description: error instanceof Error ? error.message : 'Try again.',
        type: 'error',
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add Assignment Rule</DialogTitle>
          <DialogDescription>
            Automatically route matching customer conversations to a specific staff member.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <label className="block space-y-1.5 text-sm font-medium">
            <span>Rule title</span>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Website Priority Inquiries"
            />
          </label>

          <label className="block space-y-1.5 text-sm font-medium">
            <span>Channel trigger condition</span>
            <NativeSelect value={channel} onChange={(e) => setChannel(e.target.value)}>
              <NativeSelectOption value="WEBSITE">Website Live Chat</NativeSelectOption>
              <NativeSelectOption value="FACEBOOK">Facebook Messenger</NativeSelectOption>
              <NativeSelectOption value="INSTAGRAM">Instagram Direct</NativeSelectOption>
            </NativeSelect>
          </label>

          <label className="block space-y-1.5 text-sm font-medium">
            <span>Assign conversations to</span>
            <NativeSelect value={agentId} onChange={(e) => setAgentId(e.target.value)}>
              <NativeSelectOption value="">Choose staff member…</NativeSelectOption>
              {agents.map((agent) => (
                <NativeSelectOption key={agent.membershipId} value={agent.membershipId}>
                  {agent.displayName} ({agent.effectiveStatus.toLowerCase()})
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
        </div>

        <DialogFooter className="sm:flex-row sm:justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={!name.trim() || !agentId || busy} onClick={() => void submit()}>
            <Plus className="size-4" /> Create rule
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ContentLibrary({
  tags,
  replies,
  canManageTags,
  canManageReplies,
  onReload,
}: {
  tags: readonly MessagingTag[];
  replies: readonly SavedReplyView[];
  canManageTags: boolean;
  canManageReplies: boolean;
  onReload: () => Promise<void>;
}) {
  const [subTab, setSubTab] = useState<'replies' | 'tags'>('replies');
  const [replySearch, setReplySearch] = useState('');
  const [replyDialogOpen, setReplyDialogOpen] = useState(false);
  const [editingReply, setEditingReply] = useState<SavedReplyView | null>(null);
  const [tagDialogOpen, setTagDialogOpen] = useState(false);

  const filteredReplies = replies.filter((reply) => {
    if (!replySearch.trim()) return true;
    const q = replySearch.toLowerCase();
    return (
      reply.title.toLowerCase().includes(q) ||
      reply.body.toLowerCase().includes(q) ||
      (reply.shortcut && reply.shortcut.toLowerCase().includes(q))
    );
  });

  return (
    <div className="space-y-4">
      {/* Sub tabs: Saved Replies vs Tags */}
      <div className="flex max-w-xs gap-1 overflow-x-auto rounded-xl border border-border bg-card p-1 shadow-2xs [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <Button
          variant={subTab === 'replies' ? 'secondary' : 'ghost'}
          size="sm"
          className="flex-1 text-xs gap-1.5 h-8 font-medium"
          onClick={() => setSubTab('replies')}
        >
          <MessageSquare className="size-3.5" />
          Saved Replies
        </Button>
        <Button
          variant={subTab === 'tags' ? 'secondary' : 'ghost'}
          size="sm"
          className="flex-1 text-xs gap-1.5 h-8 font-medium"
          onClick={() => setSubTab('tags')}
        >
          <Tag className="size-3.5" />
          Conversation Tags
        </Button>
      </div>

      {subTab === 'replies' ? (
        <Card className="shadow-2xs border-border">
          <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3">
            <div>
              <CardTitle className="text-base font-semibold">Canned Saved Replies</CardTitle>
              <CardDescription className="text-xs">
                Pre-approved responses with optional shortcuts for rapid staff replies.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <SearchInput
                value={replySearch}
                onChange={setReplySearch}
                placeholder="Search replies…"
                className="h-8 text-xs w-full sm:w-48"
              />
              {canManageReplies ? (
                <Button
                  size="sm"
                  onClick={() => {
                    setEditingReply(null);
                    setReplyDialogOpen(true);
                  }}
                  className="gap-1.5 h-8 text-xs shrink-0"
                >
                  <Plus className="size-4" /> New Reply
                </Button>
              ) : null}
            </div>
          </CardHeader>

          <CardContent>
            <Table density="comfortable" containerClassName="border border-border">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-52">Title</TableHead>
                  <TableHead className="w-32">Shortcut</TableHead>
                  <TableHead>Response Preview</TableHead>
                  <TableHead className="w-24 text-center">Status</TableHead>
                  <TableHead className="w-28 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredReplies.map((reply) => (
                  <TableRow key={reply.id}>
                    <TableCell className="font-semibold text-xs text-foreground">
                      {reply.title}
                    </TableCell>

                    <TableCell>
                      {reply.shortcut ? (
                        <kbd className="rounded border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] text-foreground">
                          {reply.shortcut}
                        </kbd>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>

                    <TableCell>
                      <p className="line-clamp-2 text-xs text-muted-foreground whitespace-pre-wrap max-w-md">
                        {reply.body}
                      </p>
                    </TableCell>

                    <TableCell className="text-center">
                      <Badge
                        variant={reply.status === 'ACTIVE' ? 'secondary' : 'outline'}
                        className="text-[10px]"
                      >
                        {reply.status === 'ACTIVE' ? 'Active' : 'Archived'}
                      </Badge>
                    </TableCell>

                    <TableCell className="text-right">
                      {canManageReplies ? (
                        <div className="flex items-center justify-end gap-1">
                          <Tooltip>
                            <TooltipTrigger
                              render={
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  className="size-7"
                                  onClick={() => {
                                    setEditingReply(reply);
                                    setReplyDialogOpen(true);
                                  }}
                                />
                              }
                            >
                              <Edit2 className="size-3.5" />
                            </TooltipTrigger>
                            <TooltipContent>Edit saved reply</TooltipContent>
                          </Tooltip>

                          <Tooltip>
                            <TooltipTrigger
                              render={
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  className="size-7 text-muted-foreground hover:text-destructive"
                                  aria-label={
                                    reply.status === 'ACTIVE'
                                      ? `Archive ${reply.title}`
                                      : `Restore ${reply.title}`
                                  }
                                  onClick={async () => {
                                    const nextStatus =
                                      reply.status === 'ACTIVE' ? 'ARCHIVED' : 'ACTIVE';
                                    try {
                                      await api.updateSavedReply(reply.id, reply.version, {
                                        status: nextStatus,
                                      });
                                      toast.add({
                                        title:
                                          nextStatus === 'ARCHIVED'
                                            ? 'Saved reply archived'
                                            : 'Saved reply restored',
                                        type: 'success',
                                      });
                                      await onReload();
                                    } catch (error) {
                                      toast.add({
                                        title: 'Could not update saved reply',
                                        description:
                                          error instanceof Error
                                            ? error.message
                                            : 'Please try again.',
                                        type: 'error',
                                      });
                                    }
                                  }}
                                />
                              }
                            >
                              {reply.status === 'ACTIVE' ? (
                                <Archive className="size-3.5" />
                              ) : (
                                <Check className="size-3.5 text-success" />
                              )}
                            </TooltipTrigger>
                            <TooltipContent>
                              {reply.status === 'ACTIVE' ? 'Archive reply' : 'Restore reply'}
                            </TooltipContent>
                          </Tooltip>
                        </div>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
                {!filteredReplies.length ? (
                  <TableRow>
                    <TableCell
                      colSpan={5}
                      className="py-8 text-center text-xs text-muted-foreground"
                    >
                      {replySearch
                        ? `No saved replies matching "${replySearch}".`
                        : 'No saved replies created yet.'}
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : (
        <Card className="shadow-2xs border-border">
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between pb-3">
            <div>
              <CardTitle className="text-base font-semibold">
                Conversation Organization Tags
              </CardTitle>
              <CardDescription className="text-xs">
                Organization-wide taxonomy applied to categorize customer threads.
              </CardDescription>
            </div>
            {canManageTags ? (
              <Button
                size="sm"
                onClick={() => setTagDialogOpen(true)}
                className="gap-1.5 h-8 text-xs self-start sm:self-auto shrink-0"
              >
                <Plus className="size-4" /> New Tag
              </Button>
            ) : null}
          </CardHeader>

          <CardContent>
            <Table density="comfortable" containerClassName="border border-border">
              <TableHeader>
                <TableRow>
                  <TableHead>Tag Label</TableHead>
                  <TableHead className="w-32">Badge Preview</TableHead>
                  <TableHead className="w-28 text-center">Status</TableHead>
                  <TableHead className="w-28 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tags.map((tag) => (
                  <TableRow key={tag.id}>
                    <TableCell className="font-semibold text-xs text-foreground">
                      {tag.label}
                    </TableCell>

                    <TableCell>
                      <Badge variant="outline" className="text-xs gap-1">
                        <Tag className="size-3" />
                        {tag.label}
                      </Badge>
                    </TableCell>

                    <TableCell className="text-center">
                      <Badge
                        variant={tag.status === 'ACTIVE' ? 'secondary' : 'outline'}
                        className="text-[10px]"
                      >
                        {tag.status === 'ACTIVE' ? 'Active' : 'Archived'}
                      </Badge>
                    </TableCell>

                    <TableCell className="text-right">
                      {canManageTags ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs text-muted-foreground hover:text-foreground"
                          onClick={async () => {
                            const nextStatus = tag.status === 'ACTIVE' ? 'ARCHIVED' : 'ACTIVE';
                            try {
                              await api.updateTag(tag.id, tag.version, {
                                status: nextStatus,
                              });
                              toast.add({
                                title: nextStatus === 'ARCHIVED' ? 'Tag archived' : 'Tag restored',
                                type: 'success',
                              });
                              await onReload();
                            } catch (error) {
                              toast.add({
                                title: 'Could not update tag',
                                description:
                                  error instanceof Error ? error.message : 'Please try again.',
                                type: 'error',
                              });
                            }
                          }}
                        >
                          {tag.status === 'ACTIVE' ? 'Archive' : 'Restore'}
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
                {!tags.length ? (
                  <TableRow>
                    <TableCell
                      colSpan={4}
                      className="py-8 text-center text-xs text-muted-foreground"
                    >
                      No tags created yet.
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Saved Reply Modal Dialog */}
      <SavedReplyDialog
        open={replyDialogOpen}
        onOpenChange={setReplyDialogOpen}
        initialReply={editingReply}
        onSaved={onReload}
      />

      {/* Tag Modal Dialog */}
      <TagDialog open={tagDialogOpen} onOpenChange={setTagDialogOpen} onCreated={onReload} />
    </div>
  );
}

function SavedReplyDialog({
  open,
  onOpenChange,
  initialReply,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialReply: SavedReplyView | null;
  onSaved: () => Promise<void>;
}) {
  const [title, setTitle] = useState('');
  const [shortcut, setShortcut] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (initialReply) {
      setTitle(initialReply.title);
      setShortcut(initialReply.shortcut ?? '');
      setBody(initialReply.body);
    } else {
      setTitle('');
      setShortcut('');
      setBody('');
    }
  }, [initialReply, open]);

  async function submit() {
    if (!title.trim() || !body.trim()) return;
    setBusy(true);
    try {
      if (initialReply) {
        await api.updateSavedReply(initialReply.id, initialReply.version, {
          title: title.trim(),
          shortcut: shortcut.trim() || null,
          body: body.trim(),
        });
        toast.add({ title: 'Saved reply updated', type: 'success' });
      } else {
        await api.createSavedReply({
          title: title.trim(),
          body: body.trim(),
          ...(shortcut.trim() ? { shortcut: shortcut.trim() } : {}),
        });
        toast.add({ title: 'Saved reply created', type: 'success' });
      }
      onOpenChange(false);
      await onSaved();
    } catch (error) {
      toast.add({
        title: 'Could not save reply',
        description: error instanceof Error ? error.message : 'Try again.',
        type: 'error',
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{initialReply ? 'Edit Saved Reply' : 'New Saved Reply'}</DialogTitle>
          <DialogDescription>
            Reusable response templates with optional staff keyboard shortcuts.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <label className="block space-y-1.5 text-sm font-medium">
            <span>Reply title</span>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Courier Tracking Info"
            />
          </label>

          <label className="block space-y-1.5 text-sm font-medium">
            <span>Shortcut trigger (optional)</span>
            <Input
              value={shortcut}
              onChange={(e) => setShortcut(e.target.value)}
              placeholder="e.g. /tracking or /delivery"
              className="font-mono text-xs"
            />
          </label>

          <label className="block space-y-1.5 text-sm font-medium">
            <span>Response message</span>
            <Textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Write the canned response message…"
              rows={4}
            />
          </label>
        </div>

        <DialogFooter className="sm:flex-row sm:justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={!title.trim() || !body.trim() || busy} onClick={() => void submit()}>
            <Save className="size-4" /> Save reply
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TagDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => Promise<void>;
}) {
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!label.trim()) return;
    setBusy(true);
    try {
      await api.createTag(label.trim());
      toast.add({ title: 'Tag created', type: 'success' });
      setLabel('');
      onOpenChange(false);
      await onCreated();
    } catch (error) {
      toast.add({
        title: 'Could not create tag',
        description: error instanceof Error ? error.message : 'Try again.',
        type: 'error',
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Create Conversation Tag</DialogTitle>
          <DialogDescription>
            Add an organization tag to categorize customer threads.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <label className="block space-y-1.5 text-sm font-medium">
            <span>Tag label</span>
            <Input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. VIP, Exchange, Delayed"
            />
          </label>
        </div>

        <DialogFooter className="sm:flex-row sm:justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={!label.trim() || busy} onClick={() => void submit()}>
            <Plus className="size-4" /> Create tag
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Notifications({
  preferences,
  onReload,
}: {
  preferences: readonly NotificationPreferenceView[];
  onReload: () => Promise<void>;
}) {
  const types = [
    {
      id: 'MESSAGING_ASSIGNMENT',
      label: 'Conversation assignments',
      description: 'Notify me when a customer conversation is assigned to me.',
    },
    {
      id: 'MESSAGING_FOLLOW_UP_DUE',
      label: 'Follow-ups due',
      description: 'Notify me when one of my scheduled follow-up reminders becomes due.',
    },
  ];

  return (
    <Card className="shadow-2xs border-border">
      <CardHeader>
        <div className="flex items-center gap-2">
          <Settings2 className="size-4 text-primary" />
          <CardTitle className="text-base font-semibold">Staff Messaging Notifications</CardTitle>
        </div>
        <CardDescription className="text-xs">
          Personal in-app alerts and notifications for assigned conversations and follow-ups.
        </CardDescription>
      </CardHeader>

      <CardContent className="divide-y divide-border">
        {types.map((item) => {
          const enabled =
            preferences.find((preference) => preference.notification_type === item.id)?.enabled ??
            true;

          return (
            <div key={item.id} className="flex items-center justify-between gap-4 py-4">
              <div className="space-y-0.5 min-w-0">
                <p className="text-sm font-medium">{item.label}</p>
                <p className="text-xs text-muted-foreground">{item.description}</p>
              </div>
              <Checkbox
                className="shrink-0"
                checked={enabled}
                onCheckedChange={async (checked) => {
                  try {
                    await api.updateNotificationPreference(item.id, Boolean(checked));
                    toast.add({ title: 'Notification preference updated', type: 'success' });
                    await onReload();
                  } catch (error) {
                    toast.add({
                      title: 'Could not update preference',
                      description: error instanceof Error ? error.message : 'Please try again.',
                      type: 'error',
                    });
                  }
                }}
              />
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
