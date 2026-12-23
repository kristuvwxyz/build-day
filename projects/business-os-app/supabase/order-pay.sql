-- Order page payments (K, Dec 23, 2026): buyers see their balance, upload a payment receipt, and see refund status.
-- How to use: Supabase -> SQL Editor -> paste ALL of this -> Run. Safe to run again. Needs review-mail.sql and pay-inbox.sql first.
-- Only /api/order-pay can call these (server key). It checks that the order belongs to the buyer BEFORE calling.
-- Receipts go into pay_inbox, so RS OS attaches them to the order and staff confirm in Payment conf. Nothing here marks an order paid.

create or replace function public.order_pay_read(p_key text, p_refs text[]) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare res jsonb;
begin
  if not public.review_ok(p_key) then return null; end if;
  select coalesce(jsonb_object_agg(x.r, x.v), '{}'::jsonb) into res from (
    select distinct on (d.r) d.r, jsonb_build_object(
      'own', d.col = 'orders',               -- true = order made in RS OS; false = website order (the website decides paid / cancelled)
      'payment', d.data->>'payment', 'fulfillment', d.data->>'fulfillment', 'forfeit', d.data ? 'dpForfeit',
      'bill', case when jsonb_typeof(d.data->'bill') = 'object' then jsonb_build_object('at', d.data->'bill'->'at', 'due', d.data->'bill'->'due', 'amt', d.data->'bill'->'amt', 'sf', d.data->'bill'->'sf', 'to', d.data->'bill'->'to') end,
      'receiptAt', (select floor(extract(epoch from max(p.at)) * 1000) from public.pay_inbox p where p.id like 'web-%' and p.refs @> array[d.r] and p.status <> 'dismissed'),
      'notReflectedAt', (select max((l->>'at')::numeric) from jsonb_array_elements(d.log) l where l->>'pc' = 'no' and l->>'at' ~ '^[0-9.]+$'),
      'paidLogAt', (select max((l->>'at')::numeric) from jsonb_array_elements(d.log) l where (l->>'pc' = 'yes' or l->>'msg' like '%Payment Status →%') and l->>'at' ~ '^[0-9.]+$')) as v
    from (select col, data, upper(ltrim(coalesce(case when col = 'orders' then data->>'num' else data->>'ref' end, ''), '#')) as r,
                 case when jsonb_typeof(data->'log') = 'array' then data->'log' else '[]'::jsonb end as log
          from public.docs where col in ('orders', 'webmeta')) d
    where d.r = any(p_refs[1:60]) and d.r ~ '^RS[0-9]{4,7}$'
    order by d.r, (d.col = 'orders') desc) x;
  return jsonb_build_object('orders', res, 'methods', coalesce((
    select jsonb_agg(jsonb_build_object('title', m->'title', 'name', m->'name', 'num', m->'num', 'url', m->'url'))
    from public.docs x, jsonb_array_elements(case when jsonb_typeof(x.data->'methods') = 'array' then x.data->'methods' else '[]'::jsonb end) m
    where x.col = 'webmeta' and x.id = '_paymethods'), '[]'::jsonb));
end $$;

create or replace function public.order_pay_receipt(p_key text, p_ref text, p_mime text, p_data text) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not public.review_ok(p_key) then return 'denied'; end if;
  if p_ref !~ '^RS[0-9]{4,7}$' or p_mime not in ('image/jpeg', 'image/png') or length(coalesce(p_data, '')) not between 2000 and 3000000 then return 'bad'; end if;
  perform pg_advisory_xact_lock(hashtext('order_pay_' || p_ref));
  if (select count(*) from public.pay_inbox where id like 'web-%' and refs @> array[p_ref] and at > now() - interval '1 day') >= 5 then return 'limit'; end if;
  insert into public.pay_inbox (id, mail_at, from_email, from_name, subject, snippet, refs, fname, mime, data)
  values ('web-' || p_ref || '-' || replace(gen_random_uuid()::text, '-', ''), now(), '', 'Website order page', 'Payment receipt for ' || p_ref, 'Uploaded by the buyer on regalspritz.com', array[p_ref], p_ref || '.jpg', p_mime, p_data);
  return 'ok';
end $$;

revoke all on function public.order_pay_read(text, text[]) from public;
revoke all on function public.order_pay_receipt(text, text, text, text) from public;
grant execute on function public.order_pay_read(text, text[]) to anon, authenticated;
grant execute on function public.order_pay_receipt(text, text, text, text) to anon, authenticated;
