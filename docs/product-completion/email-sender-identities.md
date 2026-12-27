# Email sender identities

Email Settings provides Accounts, Orders, Team, and Support sender identities. Each
identity has a display name, From address, and Reply-To address. Until configured,
it inherits the existing default sender, preserving delivery on upgrade. Verify each
sending domain in Resend and confirm replies reach a monitored mailbox before saving.
The settings screen validates address syntax but does not verify provider DNS or
inbox ownership.

Shopper account messages use Accounts; staff account security and invitations use
Team; messaging and review messages use Support; order, payment, fulfillment,
return and other commerce messages use Orders. Existing queued notifications keep
their saved sender; notifications without a sender snapshot resolve one when first
dispatched. Invitation delivery retains its own sender snapshot across retries.
Changing these settings does not alter existing provider credentials or DNS.

After configuring identities, send controlled tests for each applicable workflow,
inspect From, Reply-To and authentication headers, and confirm webhook delivery
and reply handling. Provider acceptance alone does not prove inbox placement.

Email Settings can queue a sample with any saved identity, showing the selected
From and Reply-To before sending. The sample uses an order template and the
existing test-recipient restrictions; it checks sender headers and transport,
not the actual account, invitation, support, or reply-receiving workflows.
Inspect Email Activity for the delivery outcome, then reply from the test inbox
and confirm receipt in the configured Reply-To mailbox. Production test recipients
remain restricted by the deployment allow-list. DNS, Resend domain verification
and mailbox hosting are managed outside the Admin Portal.
