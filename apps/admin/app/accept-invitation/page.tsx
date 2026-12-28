'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, KeyRound } from 'lucide-react';

import { AuthSplitShell } from '@/components/auth/auth-split-shell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiRequestError, fetchApiData } from '@/lib/api';
import type { TeamInvitationAcceptanceDto, TeamInvitationPreviewDto } from '@maevelle/contracts';

type InvitationState =
  | { kind: 'loading' }
  | { kind: 'unavailable'; title: string; message: string; canRetry?: boolean }
  | {
      kind: 'ready';
      token: string;
      details: Exclude<TeamInvitationPreviewDto, { state: 'ACCEPTED' }>;
    }
  | { kind: 'accepted'; alreadyAccepted: boolean };

const invalidInvitation = {
  kind: 'unavailable',
  title: 'Invalid invitation',
  message: 'Open the latest invitation email or ask your administrator to send a new link.',
} as const;

function unavailableInvitation(error: unknown): InvitationState {
  if (error instanceof ApiRequestError) {
    if (error.code === 'INVITATION_INVALID') return invalidInvitation;
    if (error.code === 'INVITATION_REVOKED')
      return { kind: 'unavailable', title: 'Invitation revoked', message: error.message };
    if (error.code === 'INVITATION_EXPIRED')
      return { kind: 'unavailable', title: 'Invitation expired', message: error.message };
  }
  return {
    kind: 'unavailable',
    title: 'Unable to check invitation',
    message: 'Try again in a moment or open the link from your invitation email.',
    canRetry: true,
  };
}

export default function AcceptInvitationPage() {
  const [token, setToken] = useState<string>();

  useEffect(() => {
    function readToken() {
      const fragment = new URLSearchParams(window.location.hash.slice(1));
      const query = new URLSearchParams(window.location.search);
      setToken(fragment.get('token') ?? query.get('token') ?? '');
    }

    readToken();
    window.addEventListener('hashchange', readToken);
    window.addEventListener('popstate', readToken);
    return () => {
      window.removeEventListener('hashchange', readToken);
      window.removeEventListener('popstate', readToken);
    };
  }, []);

  return (
    <AuthSplitShell
      eyebrow="Team invitation"
      heading="Join your team in Maevelle."
      summary="Accept your invitation and sign in with your own account to access the workspaces your administrator has assigned."
      securityNote="Invitation links are single-use and expire automatically."
    >
      {token === undefined ? (
        <p role="status">Checking your invitation…</p>
      ) : (
        <InvitationAcceptance key={token} token={token} />
      )}
    </AuthSplitShell>
  );
}

function InvitationAcceptance({ token }: { readonly token: string }) {
  const [state, setState] = useState<InvitationState>({ kind: 'loading' });
  const [retry, setRetry] = useState(0);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [errorMessage, setErrorMessage] = useState<string>();
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (token.length < 32 || token.length > 200) {
      setState(invalidInvitation);
      return;
    }

    const controller = new AbortController();
    setState({ kind: 'loading' });
    void fetchApiData<TeamInvitationPreviewDto>(
      '/invitations/inspect',
      {
        method: 'POST',
        body: JSON.stringify({ token }),
        signal: controller.signal,
      },
      { requireData: true },
    )
      .then((details) => {
        if (controller.signal.aborted) return;
        setState(
          details.state === 'ACCEPTED'
            ? { kind: 'accepted', alreadyAccepted: true }
            : { kind: 'ready', token, details },
        );
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState(unavailableInvitation(error));
      });
    return () => controller.abort();
  }, [retry, token]);

  async function accept(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state.kind !== 'ready' || submitting) return;
    setErrorMessage(undefined);
    const needsPassword = state.details.state === 'NEW_ACCOUNT';
    if (needsPassword && password !== confirmation) {
      setErrorMessage('The passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const result = await fetchApiData<TeamInvitationAcceptanceDto>(
        '/invitations/accept',
        {
          method: 'POST',
          body: JSON.stringify({ token: state.token, ...(needsPassword ? { password } : {}) }),
        },
        { requireData: true },
      );
      setState({ kind: 'accepted', alreadyAccepted: result.alreadyAccepted });
      setPassword('');
      setConfirmation('');
    } catch (error) {
      if (
        error instanceof ApiRequestError &&
        ['INVITATION_EXPIRED', 'INVITATION_REVOKED', 'INVITATION_INVALID'].includes(error.code)
      ) {
        setState(unavailableInvitation(error));
        setPassword('');
        setConfirmation('');
      } else {
        setErrorMessage(
          error instanceof ApiRequestError ? error.message : 'Unable to reach Maevelle. Try again.',
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      {state.kind === 'loading' ? <p role="status">Checking your invitation…</p> : null}
      {state.kind === 'unavailable' ? (
        <div className="space-y-4">
          <h2 className="text-2xl font-semibold">{state.title}</h2>
          <p className="text-sm text-muted-foreground" role="alert">
            {state.message}
          </p>
          {state.canRetry ? (
            <Button onClick={() => setRetry((value) => value + 1)}>Try again</Button>
          ) : null}
          <Button
            variant="outline"
            render={<Link href="/login" />}
            nativeButton={false}
            className="w-full"
          >
            Go to Admin sign-in
          </Button>
        </div>
      ) : null}
      {state.kind === 'accepted' ? (
        <div className="space-y-4">
          <CheckCircle2 className="size-7 text-success" aria-hidden="true" />
          <h2 className="text-2xl font-semibold">
            {state.alreadyAccepted ? 'Invitation already accepted' : 'Your membership is active'}
          </h2>
          <p className="text-sm text-muted-foreground">
            Sign in with the email that received the invitation. If your team requires an
            authenticator, Admin will guide you through setup.
          </p>
          <Button render={<Link href="/login" />} nativeButton={false} className="w-full">
            Continue to Admin sign-in
          </Button>
        </div>
      ) : null}
      {state.kind === 'ready' ? (
        <>
          <div className="space-y-2">
            <KeyRound className="size-6 text-primary" aria-hidden="true" />
            <h2 className="break-words text-2xl font-semibold">
              Join {state.details.organizationName}
            </h2>
            <p className="break-words text-sm text-muted-foreground">
              Your invitation was sent to <strong>{state.details.email}</strong>.
              {state.details.state === 'EXISTING_ACCOUNT'
                ? ' Accept it to add access to your existing Admin account.'
                : ' Create a password to activate your Admin account.'}
            </p>
          </div>
          <form onSubmit={accept} className="space-y-4">
            {state.details.state === 'NEW_ACCOUNT' ? (
              <>
                <div className="space-y-2">
                  <Label htmlFor="invite-password">Password</Label>
                  <Input
                    id="invite-password"
                    type="password"
                    autoComplete="new-password"
                    minLength={12}
                    maxLength={128}
                    required
                    value={password}
                    disabled={submitting}
                    aria-describedby="password-rules"
                    onChange={(event) => setPassword(event.target.value)}
                  />
                  <p id="password-rules" className="text-xs text-muted-foreground">
                    Use at least 12 characters.
                  </p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="invite-confirmation">Confirm password</Label>
                  <Input
                    id="invite-confirmation"
                    type="password"
                    autoComplete="new-password"
                    minLength={12}
                    maxLength={128}
                    required
                    value={confirmation}
                    disabled={submitting}
                    onChange={(event) => setConfirmation(event.target.value)}
                  />
                </div>
              </>
            ) : null}
            {errorMessage ? (
              <p role="alert" className="text-sm text-destructive">
                {errorMessage}
              </p>
            ) : null}
            <Button type="submit" disabled={submitting} className="w-full">
              {submitting ? 'Accepting invitation…' : 'Accept invitation'}
            </Button>
          </form>
        </>
      ) : null}
    </>
  );
}
