-- Migración 002: Sesiones multi-moderador, sorteos en directo y auditoría completa
-- Ejecutar en Supabase SQL Editor

create extension if not exists pgcrypto;

create table if not exists public.draws (
  id uuid primary key default gen_random_uuid(),
  title text,
  draw_year int not null,
  min_num int not null default 1 check (min_num >= 0),
  max_num int not null default 40 check (max_num > min_num),
  pool_size int not null,
  excluded_numbers int[] not null default '{}',
  no_repeat_enabled boolean not null default false,
  no_repeat_window int not null default 3 check (no_repeat_window >= 1),
  spin_mode text not null default 'manual' check (spin_mode in ('manual', 'auto')),
  baffles_enabled boolean not null default true,
  winner_num int,
  rng_method text not null default 'node:crypto.randomInt',
  status text not null default 'draft' check (status in ('draft', 'running', 'completed', 'stopped', 'closed')),
  animation_start_ms bigint,
  animation_duration_ms int not null default 6500,
  started_by text,
  started_at timestamptz,
  completed_at timestamptz,
  stopped_by text,
  stopped_at timestamptz,
  closed_by text,
  closed_at timestamptz,
  close_reason text check (close_reason in ('manual', 'auto_timeout', 'stopped')),
  deleted_at timestamptz,
  deleted_by text,
  delete_reason text,
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Trigger para mantener updated_at actualizado automáticamente
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_draws_set_updated_at on public.draws;
create trigger trg_draws_set_updated_at
  before update on public.draws
  for each row
  execute function public.set_updated_at();

-- Solo un sorteo puede estar 'running' a la vez
create unique index if not exists uq_draws_single_running
  on public.draws (status)
  where status = 'running' and deleted_at is null;

create index if not exists idx_draws_public_year
  on public.draws (draw_year, created_at desc)
  where status in ('completed', 'closed') and deleted_at is null and winner_num is not null;

create table if not exists public.moderator_leases (
  id int primary key check (id = 1),
  holder_name text,
  holder_session_id text,
  draw_id uuid references public.draws(id) on delete set null,
  expires_at timestamptz,
  updated_at timestamptz not null default now()
);

insert into public.moderator_leases (id) values (1) on conflict (id) do nothing;

create table if not exists public.admin_audit_logs (
  id bigserial primary key,
  event_type text not null,
  actor_name text,
  draw_id uuid references public.draws(id) on delete set null,
  event_year int not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_year_created
  on public.admin_audit_logs (event_year, created_at desc);

alter table public.draws enable row level security;
alter table public.moderator_leases enable row level security;
alter table public.admin_audit_logs enable row level security;

-- Lectura pública solo de sorteos válidos no borrados
drop policy if exists "draws_read_public_valid" on public.draws;
create policy "draws_read_public_valid"
  on public.draws for select to anon, authenticated
  using (status in ('completed', 'closed') and deleted_at is null and winner_num is not null);

-- moderator_leases y admin_audit_logs: sin políticas para anon/authenticated (solo service_role)

do $$
begin
  alter publication supabase_realtime add table public.draws;
exception
  when duplicate_object then null;
end;
$$;
