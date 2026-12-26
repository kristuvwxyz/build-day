-- Party boards that Sir Bri and K can edit from a private link (K, Dec 26, 2026). Safe to run again.
-- The page text is encrypted in the browser. Only a hash of each edit code is kept here.
create table if not exists public.party_boards (id text primary key, body text, ver int not null default 0, edit_hash text not null, updated_at timestamptz not null default now());
create table if not exists public.party_board_history (id text not null, ver int not null, body text, saved_at timestamptz not null default now(), primary key (id, ver));
alter table public.party_boards enable row level security;
alter table public.party_board_history enable row level security;
revoke all on public.party_boards, public.party_board_history from anon, authenticated;
insert into public.party_boards (id, edit_hash) values ('team', '6265c5bed19adb082400851d82a6e23dd26be45c8da7d1b2c7434b0c3d1c194e'), ('bosses', 'acbcb3c41dc946843c35e2c7ec805dfb943efbb98f4e1461fa2f9708e7a99dd0') on conflict (id) do nothing;

create or replace function public.party_board_get(p_id text, p_have int) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('ver', b.ver, 'body', case when b.ver > p_have then b.body end) from public.party_boards b where b.id = p_id
$$;

create or replace function public.party_board_save(p_id text, p_code text, p_ver int, p_body text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b public.party_boards;
begin
  select * into b from public.party_boards where id = p_id for update;
  if not found or b.edit_hash <> encode(sha256(convert_to(coalesce(p_code, ''), 'utf8')), 'hex') then return jsonb_build_object('error', 'denied'); end if;
  if b.ver <> p_ver then return jsonb_build_object('error', 'changed', 'ver', b.ver); end if;
  if length(coalesce(p_body, '')) not between 1000 and 3000000 or p_body !~ '^[A-Za-z0-9+/=]+$' then return jsonb_build_object('error', 'bad'); end if;
  update public.party_boards set body = p_body, ver = b.ver + 1, updated_at = now() where id = p_id;
  insert into public.party_board_history (id, ver, body) values (p_id, b.ver + 1, p_body);
  delete from public.party_board_history where id = p_id and ver <= b.ver - 29;
  return jsonb_build_object('ver', b.ver + 1);
end $$;
revoke all on function public.party_board_get(text, int), public.party_board_save(text, text, int, text) from public;
grant execute on function public.party_board_get(text, int), public.party_board_save(text, text, int, text) to anon, authenticated;
