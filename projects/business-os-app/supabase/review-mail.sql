-- Review invitation emails from the server (K, Dec 3, 2026). Used by api/review-mail.js.
-- Run once in Supabase -> SQL Editor. Uses the website key already in app_settings.site_key (= RS_BACKEND_KEY).
-- 1. review_read: what the job needs (shipped RS OS orders not emailed yet, website order team fields, listings for links, the lock).
-- 2. review_mark: saves mailed.review + a log line on each emailed order, and the shared lock (webmeta/_reviewmail).
-- 3. pg_cron: calls https://os.regalspritz.com/api/review-mail every hour at :17 from 9:17 AM to 8:17 PM Manila (01-12 UTC).

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

create or replace function public.review_ok(p_key text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(p_key, '') <> '' and exists (select 1 from public.app_settings where id = 1 and site_key = p_key)
$$;

create or replace function public.review_read(p_key text) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.review_ok(p_key) then null else jsonb_build_object(
    'orders', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'data', jsonb_build_object(
        'num', d.data->'num', 'merged', d.data->'merged', 'customer', d.data->'customer', 'email', d.data->'email',
        'payment', d.data->'payment', 'fulfillment', d.data->'fulfillment', 'fulfilledAt', d.data->'fulfilledAt', 'receivedAt', d.data->'receivedAt',
        'province', d.data->'province', 'ship', d.data->'ship', 'mailed', d.data->'mailed', 'items', d.data->'items')))
      from public.docs d where d.col = 'orders'
        and coalesce(d.data->>'fulfillment', '') in ('fulfilled', 'delivered')
        and coalesce(d.data->>'email', '') <> ''
        and not coalesce(d.data->'mailed', '{}'::jsonb) ? 'review'
        and case when d.data->>'fulfilledAt' ~ '^[0-9.]+$' then (d.data->>'fulfilledAt')::numeric else 0 end >= 1791388800000::numeric), '[]'::jsonb),
    'webmeta', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'data', jsonb_build_object(
        'ref', d.data->'ref', 'mailed', d.data->'mailed', 'fulfillment', d.data->'fulfillment', 'shippedAt', d.data->'shippedAt',
        'log', coalesce((select jsonb_agg(l) from jsonb_array_elements(case when jsonb_typeof(d.data->'log') = 'array' then d.data->'log' else '[]'::jsonb end) l
                          where l->>'msg' like '%Fulfillment Status → Shipped%'), '[]'::jsonb))))
      from public.docs d where d.col = 'webmeta' and d.data ? 'ref'), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'data', jsonb_strip_nulls(jsonb_build_object(
        'name', d.data->'name', 'brand', d.data->'brand', 'size', d.data->'size', 'ptype', d.data->'ptype', 'kind', d.data->'kind',
        'status', d.data->'status', 'url', d.data->'url', 'webId', d.data->'webId'))))
      from public.docs d where d.col = 'products' and coalesce(d.data->>'name', '') <> '' and coalesce(d.data->>'status', 'active') <> 'hidden'), '[]'::jsonb),
    'lock', (select d.data from public.docs d where d.col = 'webmeta' and d.id = '_reviewmail'))
  end
$$;

-- p = { lock: {at}, orders: [{id, msg}], webmeta: [{id, ref, msg}] }
create or replace function public.review_mark(p_key text, p jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare x jsonb; n int := 0; now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
begin
  if not public.review_ok(p_key) then return null; end if;
  if p ? 'lock' then
    insert into public.docs (path, col, id, data, updated_at)
      values ('webmeta/_reviewmail', 'webmeta', '_reviewmail', jsonb_build_object('at', (p->'lock'->>'at')::bigint, 'uid', 'server', 'by', 'Auto · review mail'), now())
      on conflict (path) do update set data = excluded.data, updated_at = now();
  end if;
  for x in select * from jsonb_array_elements(coalesce(p->'orders', '[]'::jsonb)) loop
    update public.docs set data = data
        || jsonb_build_object('mailed', coalesce(data->'mailed', '{}'::jsonb) || jsonb_build_object('review', now_ms))
        || jsonb_build_object('log', coalesce(data->'log', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('at', now_ms, 'by', 'Auto · review mail', 'msg', x->>'msg'))),
      updated_at = now()
     where col = 'orders' and id = x->>'id';
    n := n + 1;
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p->'webmeta', '[]'::jsonb)) loop
    insert into public.docs (path, col, id, data, updated_at)
      values ('webmeta/' || (x->>'id'), 'webmeta', x->>'id', jsonb_build_object('ref', x->>'ref', 'mailed', jsonb_build_object('review', now_ms), 'at', now_ms,
        'log', jsonb_build_array(jsonb_build_object('at', now_ms, 'by', 'Auto · review mail', 'msg', x->>'msg'))), now())
      on conflict (path) do update set data = public.docs.data
        || jsonb_build_object('ref', x->>'ref', 'at', now_ms, 'mailed', coalesce(public.docs.data->'mailed', '{}'::jsonb) || jsonb_build_object('review', now_ms))
        || jsonb_build_object('log', coalesce(public.docs.data->'log', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('at', now_ms, 'by', 'Auto · review mail', 'msg', x->>'msg'))),
        updated_at = now();
    n := n + 1;
  end loop;
  return n;
end $$;

revoke all on function public.review_ok(text) from public;
revoke all on function public.review_read(text) from public;
revoke all on function public.review_mark(text, jsonb) from public;
grant execute on function public.review_read(text) to anon, authenticated;
grant execute on function public.review_mark(text, jsonb) to anon, authenticated;
notify pgrst, 'reload schema';

-- The hourly call (the key is read inside the database, never written here).
create or replace function public.review_mail_fire() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare k text;
begin
  select site_key into k from public.app_settings where id = 1;
  if k is null or k = '' then return; end if;
  perform net.http_post(url := 'https://os.regalspritz.com/api/review-mail',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-rs-push-key', k),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
end $$;
revoke all on function public.review_mail_fire() from public, anon, authenticated;

select cron.unschedule('rs-review-mail') where exists (select 1 from cron.job where jobname = 'rs-review-mail');
select cron.schedule('rs-review-mail', '17 1-12 * * *', 'select public.review_mail_fire()');
