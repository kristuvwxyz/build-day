-- Christmas party date vote (K, Dec 17, 2026).
-- How to use: Supabase dashboard -> SQL Editor -> New query -> paste ALL of this -> Run. Safe to run again.
--
-- Votes live in webmeta/_pv_<id> (same place the RS OS Home card already uses).
--   * Team members vote from RS OS Home (normal app save).
--   * Former employees (team record set to inactive) can still sign in with the email code; RS OS shows them
--     only the Christmas Party card. They read and vote through party_state() / party_vote() below.
--   * Llamas Accounting votes on the public card (os.regalspritz.com/party/card.html) without signing in,
--     through party_public() / party_vote_public(): one vote per name, at most 80 Llamas votes.
-- Every vote is final once saved. Only the owner / CEO can reset one (in RS OS, the x next to the name).

-- A former team member (status inactive), matched to the signed-in account the same way my_member() does.
create or replace function public.party_guest() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('_id', d.id, 'name', d.data->>'name', 'nickname', d.data->>'nickname') from public.docs d
  where d.col = 'team' and coalesce(d.data->>'status', 'active') = 'inactive' and (
    d.data->>'uid' = auth.uid()::text
    or (coalesce(auth.jwt()->>'email', '') <> '' and lower(auth.jwt()->>'email') = any (regexp_split_to_array(lower(coalesce(d.data->>'email', '')), '[\s,;]+')))
    or (length(regexp_replace(coalesce(auth.jwt()->>'phone', ''), '\D', '', 'g')) >= 10
        and right(regexp_replace(coalesce(d.data->>'phone', ''), '\D', '', 'g'), 10) = right(regexp_replace(auth.jwt()->>'phone', '\D', '', 'g'), 10))
  ) limit 1
$$;

-- Every party vote, names and answers only.
create or replace function public.party_votes() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.data->>'name', 'company', coalesce(d.data->>'company', 'Regal Spritz'), 'picks', d.data->'picks') order by d.updated_at), '[]'::jsonb)
  from public.docs d where d.col = 'webmeta' and d.id like '\_pv\_%' and d.data ? 'picks'
$$;

-- For a signed-in former employee: who they are + all votes. Null for anyone else who isn't on the team.
create or replace function public.party_state() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null then null
    when public.party_guest() is null and not public.is_member() then null
    else jsonb_build_object('me', coalesce(public.party_guest(), (select jsonb_build_object('_id', m->>'_id', 'name', m->>'name', 'nickname', m->>'nickname') from (select public.my_member() m) x)),
                            'votes', public.party_votes()) end
$$;

-- Keep only known answers for the four dates.
create or replace function public.party_clean(p jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each_text(coalesce(p, '{}'::jsonb)) as e(k, v)
  where k in ('d20261226', 'd20261227', 'd20261228', 'd20261229') and v in ('yes', 'maybe', 'no')
$$;

-- A former employee's own vote (once).
create or replace function public.party_vote(p_picks jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare g jsonb := public.party_guest(); pk jsonb := public.party_clean(p_picks); vid text;
begin
  if g is null then return 'not allowed'; end if;
  if (select count(*) from jsonb_object_keys(pk)) < 4 then return 'answer all dates'; end if;
  vid := '_pv_' || (g->>'_id');
  if exists (select 1 from public.docs where path = 'webmeta/' || vid) then return 'already voted'; end if;
  insert into public.docs (path, col, id, data) values ('webmeta/' || vid, 'webmeta', vid,
    jsonb_build_object('ref', vid, 'name', coalesce(nullif(g->>'nickname', ''), g->>'name'), 'company', 'Regal Spritz', 'former', true, 'picks', pk,
      'at', (extract(epoch from now()) * 1000)::bigint, 'by', 'self (former team member)'));
  return 'ok';
end $$;

-- Public card: all votes (names + answers), no sign-in needed.
create or replace function public.party_public() returns jsonb
language sql stable security definer set search_path = public as $$ select public.party_votes() $$;

-- Public card: a Llamas Accounting vote, once per name.
create or replace function public.party_vote_public(p_name text, p_picks jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare nm text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')); pk jsonb := public.party_clean(p_picks); vid text;
begin
  if length(nm) < 2 or length(nm) > 40 or nm ~ '[<>{}]' then return 'bad name'; end if;
  if (select count(*) from jsonb_object_keys(pk)) < 4 then return 'answer all dates'; end if;
  if exists (select 1 from public.docs where col = 'webmeta' and id like '\_pv\_%' and coalesce(data->>'company', '') = 'Llamas Accounting' and lower(data->>'name') = lower(nm)) then return 'already voted'; end if;
  if (select count(*) from public.docs where col = 'webmeta' and id like '\_pv\_l%') >= 80 then return 'full'; end if;
  vid := '_pv_l' || substr(md5(lower(nm) || clock_timestamp()::text), 1, 12);
  insert into public.docs (path, col, id, data) values ('webmeta/' || vid, 'webmeta', vid,
    jsonb_build_object('ref', vid, 'name', nm, 'company', 'Llamas Accounting', 'picks', pk, 'at', (extract(epoch from now()) * 1000)::bigint, 'by', 'party card'));
  return 'ok';
end $$;

revoke all on function public.party_guest(), public.party_votes(), public.party_clean(jsonb) from public, anon, authenticated;
grant execute on function public.party_state(), public.party_vote(jsonb) to authenticated;
grant execute on function public.party_public(), public.party_vote_public(text, jsonb) to anon, authenticated;
