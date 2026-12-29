import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    create schema if not exists contact;

    create table contact.settings (
      organization_id uuid primary key references platform.organizations(id) on delete cascade,
      version integer not null default 1 check (version >= 1),
      eyebrow text not null default 'Customer Care',
      title text not null default 'Contact Us',
      lead text not null default 'Questions about an order, sizing, delivery, or picking up your parcel in person? Send us a message and our team will respond promptly.',
      response_time_label text not null default 'We typically reply within 24 hours (Asia/Dhaka).',
      business_hours_json jsonb not null default '[{"label":"Saturday – Thursday","value":"10:00 AM – 8:00 PM"},{"label":"Friday","value":"2:00 PM – 8:00 PM"}]'::jsonb,
      support_email text not null default '',
      support_phone text not null default '',
      show_live_chat_cta boolean not null default true,
      show_self_service_links boolean not null default true,
      pickup_heading text not null default 'Business & Pickup Location',
      pickup_address_line text not null default 'Mirpur, Kazipara, Dhaka',
      pickup_note text not null default 'Maevelle is an online-first store (not a walk-in retail shop). You can coordinate with us to meet or pick up your order directly from Mirpur, Kazipara.',
      google_maps_url text not null default 'https://maps.google.com/?q=Kazipara,Mirpur,Dhaka,Bangladesh',
      map_mode text not null default 'link_only' check (map_mode in ('none', 'link_only', 'static_image', 'facade_embed')),
      map_image_url text not null default '',
      map_embed_url text not null default '',
      social_links_json jsonb not null default '[]'::jsonb,
      topics_json jsonb not null default '["Order help","Pickup / Meetup","Product question","Returns & exchanges","Other"]'::jsonb,
      show_topic_field boolean not null default false,
      show_order_ref_field boolean not null default false,
      faqs_json jsonb not null default '[{"question":"Do you have a physical showroom?","answer":"No — we operate online-first across all 64 districts of Bangladesh. In-person meetups and order pickups can be arranged in Mirpur, Kazipara, Dhaka."},{"question":"How fast will I get a reply?","answer":"Most inquiries receive a reply within 24 hours. For quicker updates on an active order, try Live Chat or our Track Order page."}]'::jsonb,
      form_enabled boolean not null default true,
      paused_message text not null default 'Our contact form is temporarily paused. Please reach out via Live Chat or our support email for assistance.',
      challenge_mode text not null default 'auto' check (challenge_mode in ('auto', 'always', 'off')),
      notification_recipients_json jsonb not null default '[]'::jsonb,
      send_staff_email boolean not null default true,
      send_customer_ack boolean not null default true,
      customer_ack_subject text not null default 'We received your message — Maevelle',
      customer_ack_body text not null default 'Thank you for reaching out to Maevelle. Our team has received your inquiry and will reply within our business hours.',
      updated_at timestamptz not null default now(),
      updated_by text
    );

    create table contact.submissions (
      id uuid primary key default gen_random_uuid(),
      organization_id uuid not null references platform.organizations(id) on delete cascade,
      display_ref text not null,
      full_name text not null,
      email text not null,
      email_normalized text not null,
      topic text,
      order_ref text,
      message text not null,
      status text not null default 'NEW' check (status in ('NEW', 'IN_PROGRESS', 'REPLIED', 'RESOLVED', 'SPAM', 'ARCHIVED')),
      internal_note text not null default '',
      staff_email_status text not null default 'PENDING' check (staff_email_status in ('PENDING', 'SENT', 'FAILED', 'SKIPPED')),
      ack_email_status text not null default 'PENDING' check (ack_email_status in ('PENDING', 'SENT', 'FAILED', 'SKIPPED')),
      first_read_at timestamptz,
      replied_at timestamptz,
      resolved_at timestamptz,
      source_ip_hash text,
      content_hash text not null,
      user_agent_summary text,
      version integer not null default 1 check (version >= 1),
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      unique (organization_id, display_ref)
    );

    create index contact_submissions_list_idx
      on contact.submissions (organization_id, status, created_at desc, id desc);
    create index contact_submissions_created_idx
      on contact.submissions (organization_id, created_at desc, id desc);
    create index contact_submissions_dedupe_idx
      on contact.submissions (organization_id, email_normalized, content_hash, created_at desc);
    create index contact_submissions_email_idx
      on contact.submissions (organization_id, email_normalized, created_at desc);

    create table contact.submission_events (
      id uuid primary key default gen_random_uuid(),
      organization_id uuid not null references platform.organizations(id) on delete cascade,
      submission_id uuid not null references contact.submissions(id) on delete cascade,
      event_type text not null check (event_type in ('CREATED', 'READ', 'STATUS_CHANGED', 'NOTE_UPDATED', 'REPLY_QUEUED', 'EMAIL_RETRIED', 'MARKED_SPAM')),
      actor_user_id text,
      actor_name text,
      summary text not null,
      body text,
      created_at timestamptz not null default now()
    );
    create index contact_submission_events_idx
      on contact.submission_events (organization_id, submission_id, created_at asc, id asc);

    create table contact.email_deliveries (
      id uuid primary key default gen_random_uuid(),
      organization_id uuid not null references platform.organizations(id) on delete cascade,
      submission_id uuid not null references contact.submissions(id) on delete cascade,
      kind text not null check (kind in ('STAFF_ALERT', 'CUSTOMER_ACK', 'STAFF_REPLY')),
      recipient text not null,
      reply_to text,
      subject text not null,
      html text not null,
      text_body text not null,
      idempotency_key text not null unique,
      status text not null default 'PENDING' check (status in ('PENDING', 'PROCESSING', 'SENT', 'FAILED', 'SKIPPED')),
      attempt_count integer not null default 0 check (attempt_count >= 0),
      next_attempt_at timestamptz not null default now(),
      processing_started_at timestamptz,
      provider_reference text,
      last_error_code text,
      sent_at timestamptz,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create index contact_email_deliveries_pending_idx
      on contact.email_deliveries (next_attempt_at, created_at)
      where status = 'PENDING';
    create index contact_email_deliveries_submission_idx
      on contact.email_deliveries (organization_id, submission_id, created_at desc);

    insert into iam.capability_definitions (capability_code, domain, description, sensitivity)
    values
      ('contact.submissions.view', 'contact', 'View Contact Us submissions and delivery status.', 'INTERNAL'),
      ('contact.submissions.manage', 'contact', 'Triage, annotate, reply to, and manage Contact Us submissions.', 'HIGH'),
      ('contact.settings.manage', 'contact', 'Customize the storefront Contact Us page, notifications, and anti-spam settings.', 'HIGH')
    on conflict (capability_code) do nothing;

    insert into contact.settings (organization_id)
    select id from platform.organizations where status = 'ACTIVE'
    on conflict (organization_id) do nothing;
  `.execute(db);
}

export async function down(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    delete from iam.membership_capability_grants
      where capability_code in ('contact.submissions.view', 'contact.submissions.manage', 'contact.settings.manage');
    delete from iam.capability_definitions
      where capability_code in ('contact.submissions.view', 'contact.submissions.manage', 'contact.settings.manage');
    drop schema if exists contact cascade;
  `.execute(db);
}
