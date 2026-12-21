-- Payment receipts from the shop Gmail (K, Dec 21, 2026: "Auto-attach receipts sa Order ID para icconfirm nalang ni Ate Gi").
-- How to use: Supabase -> SQL Editor -> paste ALL of this -> Run. Safe to run again.
--
-- The Apps Script on regalspritz2024@gmail.com (automations/pay-receipts/Code.gs) sends each emailed receipt here
-- through pay_inbox_add(), with the password in app_settings.payinbox_key. Nobody else can add rows.
-- RS OS (a signed-in team member with payment rights) then saves the photo, attaches it to the matching order's
-- Team activity and clears the picture data from this table. Mail it can't match waits as "unmatched" for staff.
-- This table is NOT in the realtime publication (only docs is), so the pictures are never broadcast.

alter table public.app_settings add column if not exists payinbox_key text;
update public.app_settings set payinbox_key = md5(random()::text || clock_timestamp()::text) || md5(random()::text)
  where id = 1 and payinbox_key is null;

create table if not exists public.pay_inbox (
  id text primary key,                 -- Gmail message id + attachment number
  at timestamptz not null default now(),
  mail_at timestamptz,
  from_email text, from_name text, subject text, snippet text,
  refs text[] not null default '{}',   -- order numbers found in the subject / body, e.g. {RS10381}
  fname text, mime text,
  data text,                           -- base64 picture, cleared once RS OS saves it
  url text,                            -- saved photo address (after RS OS saves it)
  status text not null default 'new',  -- new -> working -> attached | unmatched | dismissed
  ref text, done_by text, done_at timestamptz
);
alter table public.pay_inbox enable row level security;
drop policy if exists pay_inbox_read on public.pay_inbox;
drop policy if exists pay_inbox_upd on public.pay_inbox;
drop policy if exists pay_inbox_del on public.pay_inbox;
create policy pay_inbox_read on public.pay_inbox for select using (public.is_member());
create policy pay_inbox_upd on public.pay_inbox for update using (public.is_member()) with check (public.is_member());
create policy pay_inbox_del on public.pay_inbox for delete using (public.is_member());

-- p = { items: [ { id, mail_at, from_email, from_name, subject, snippet, refs: [...], fname, mime, data } ] }
create or replace function public.pay_inbox_add(p_secret text, p jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; it jsonb;
begin
  if coalesce(p_secret, '') = '' or not exists (select 1 from public.app_settings where id = 1 and payinbox_key = p_secret) then
    raise exception 'not allowed';
  end if;
  for it in select * from jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) limit 10 loop
    if coalesce(it->>'id', '') = '' or length(coalesce(it->>'data', '')) > 9000000 then continue; end if;
    insert into public.pay_inbox (id, mail_at, from_email, from_name, subject, snippet, refs, fname, mime, data)
    values (left(it->>'id', 120), nullif(it->>'mail_at', '')::timestamptz, lower(left(it->>'from_email', 200)), left(it->>'from_name', 200),
            left(it->>'subject', 300), left(it->>'snippet', 500),
            coalesce((select array_agg(left(x, 20)) from jsonb_array_elements_text(coalesce(it->'refs', '[]'::jsonb)) x), '{}'),
            left(it->>'fname', 200), left(it->>'mime', 60), it->>'data')
    on conflict (id) do nothing;
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke all on function public.pay_inbox_add(text, jsonb) from public;
grant execute on function public.pay_inbox_add(text, jsonb) to anon, authenticated;
notify pgrst, 'reload schema';
