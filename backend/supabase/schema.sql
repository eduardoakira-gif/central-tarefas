-- Central de Tarefas v4
-- Rode no Supabase: SQL Editor > New query > cole tudo e clique em Run.
-- Pode rodar quantas vezes quiser: só cria o que ainda não existe e não apaga dados.

create table if not exists public.centrals (
  id          text primary key,                       -- código aleatório que vai no link
  name        text not null,
  areas       jsonb not null default '[]'::jsonb,     -- [{ id, name, color }]
  settings    jsonb not null default '{}'::jsonb,     -- lembretes e resumo diário
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
alter table public.centrals add column if not exists people   jsonb not null default '[]'::jsonb; -- equipe [{ id, name }]
alter table public.centrals add column if not exists pin_salt text;
alter table public.centrals add column if not exists pin_hash text;

create table if not exists public.tasks (
  central_id  text not null references public.centrals(id) on delete cascade,
  id          text not null,
  data        jsonb not null,
  updated_at  timestamptz not null,
  primary key (central_id, id)
);

create table if not exists public.notes (
  central_id  text not null references public.centrals(id) on delete cascade,
  id          text not null,
  data        jsonb not null,
  updated_at  timestamptz not null,
  primary key (central_id, id)
);

create table if not exists public.devices (
  central_id    text not null references public.centrals(id) on delete cascade,
  endpoint      text not null,
  subscription  jsonb not null,
  timezone      text not null default 'America/Sao_Paulo',
  last_sent_at  timestamptz,
  created_at    timestamptz not null default now(),
  primary key (central_id, endpoint)
);
alter table public.devices add column if not exists last_summary_on text; -- dia do último resumo diário

create table if not exists public.ai_usage (
  central_id  text not null references public.centrals(id) on delete cascade,
  day         text not null,
  count       integer not null default 0,
  primary key (central_id, day)
);

-- RLS ligado e SEM políticas: ninguém acessa pela API pública do Supabase.
-- Só a Edge Function "api" (com a service role, que fica no servidor) lê e grava.
alter table public.centrals enable row level security;
alter table public.tasks    enable row level security;
alter table public.notes    enable row level security;
alter table public.devices  enable row level security;
alter table public.ai_usage enable row level security;

drop table if exists public.push_devices; -- tabela da versão 1, não é mais usada

-- ---------------------------------------------------------------------------
-- v4: Painel B2C (indicadores e OKRs), Financeiro do Merchan e Radar
-- ---------------------------------------------------------------------------
create table if not exists public.metrics (
  central_id  text not null references public.centrals(id) on delete cascade,
  id          text not null,
  data        jsonb not null,
  updated_at  timestamptz not null,
  primary key (central_id, id)
);

create table if not exists public.okrs (
  central_id  text not null references public.centrals(id) on delete cascade,
  id          text not null,
  data        jsonb not null,
  updated_at  timestamptz not null,
  primary key (central_id, id)
);

create table if not exists public.bills (
  central_id  text not null references public.centrals(id) on delete cascade,
  id          text not null,
  data        jsonb not null,
  updated_at  timestamptz not null,
  primary key (central_id, id)
);

create table if not exists public.campaigns (
  central_id  text not null references public.centrals(id) on delete cascade,
  id          text not null,
  data        jsonb not null,
  updated_at  timestamptz not null,
  primary key (central_id, id)
);
alter table public.campaigns enable row level security;

create table if not exists public.posts (
  central_id  text not null references public.centrals(id) on delete cascade,
  id          text not null,
  data        jsonb not null,
  updated_at  timestamptz not null,
  primary key (central_id, id)
);
alter table public.posts enable row level security;

-- v7.9: inscrições públicas de voluntários (Inferno Roxo)
alter table public.centrals add column if not exists vol_token text;
create index if not exists centrals_vol_token_idx on public.centrals (vol_token);
create table if not exists public.applicants (
  central_id  text not null references public.centrals(id) on delete cascade,
  id          text not null,
  data        jsonb not null,
  updated_at  timestamptz not null,
  primary key (central_id, id)
);
alter table public.applicants enable row level security;

-- v5.9: backlog de growth (ideias com ICE)
create table if not exists public.ideas (
  central_id  text not null references public.centrals(id) on delete cascade,
  id          text not null,
  data        jsonb not null,
  updated_at  timestamptz not null,
  primary key (central_id, id)
);
alter table public.ideas enable row level security;

create table if not exists public.crew (
  central_id  text not null references public.centrals(id) on delete cascade,
  id          text not null,
  data        jsonb not null,
  updated_at  timestamptz not null,
  primary key (central_id, id)
);
alter table public.crew enable row level security;

create table if not exists public.radar (
  central_id  text not null references public.centrals(id) on delete cascade,
  id          text not null,
  url_key     text not null default '',
  data        jsonb not null,
  created_at  timestamptz not null default now(),
  primary key (central_id, id)
);
create index if not exists radar_central_created on public.radar (central_id, created_at desc);

alter table public.centrals add column if not exists radar_last_at    timestamptz;
alter table public.centrals add column if not exists radar_last_error text;
alter table public.centrals add column if not exists radar_cursor     integer not null default 0;
alter table public.devices  add column if not exists last_radar_push_at timestamptz;
alter table public.devices  add column if not exists last_review_on text; -- dia da última revisão semanal
alter table public.centrals add column if not exists chat jsonb; -- v6.8: conversa do assistente (sincroniza entre aparelhos)
alter table public.devices  add column if not exists due_keys text; -- v6.6: lembretes de horário já enviados (JSON)
alter table public.devices  add column if not exists last_dayclose_on text; -- v5.3: dia do último lembrete de encerrar o dia

alter table public.metrics enable row level security;
alter table public.okrs    enable row level security;
alter table public.bills   enable row level security;
alter table public.radar   enable row level security;

-- v8.8: layouts de evento do escritório (mapa 3D)
create table if not exists public.layouts (
  central_id  text not null references public.centrals(id) on delete cascade,
  id          text not null,
  data        jsonb not null,
  updated_at  timestamptz not null,
  primary key (central_id, id)
);
alter table public.layouts enable row level security;

-- v11.0: vida pessoal (diário, finanças, corpo, mente) — itens podem vir criptografados do aparelho
create table if not exists public.life (
  central_id  text not null references public.centrals(id) on delete cascade,
  id          text not null,
  data        jsonb not null,
  updated_at  timestamptz not null,
  primary key (central_id, id)
);
alter table public.life enable row level security;
