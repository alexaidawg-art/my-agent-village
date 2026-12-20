create table if not exists village_state (
  id text primary key,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists agent_memory (
  slug text primary key,
  body text not null,
  updated_at timestamptz not null default now()
);
