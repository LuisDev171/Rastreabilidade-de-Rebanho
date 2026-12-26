-- Rastreabilidade de Rebanho | esquema do banco (Supabase / Postgres)
-- Como usar: Supabase > SQL Editor > cole tudo > Run.
-- Cada propriedade é isolada: ninguém enxerga dados de outra propriedade (RLS).

create table if not exists public.propriedades (
  id uuid primary key default gen_random_uuid(),
  nome text not null default 'Minha propriedade',
  criado_em timestamptz not null default now()
);

create table if not exists public.perfis (
  id uuid primary key references auth.users(id) on delete cascade,
  propriedade_id uuid not null references public.propriedades(id) on delete cascade,
  nome text not null default '',
  role text not null default 'dono' check (role in ('dono','gerente','campo')),
  criado_em timestamptz not null default now()
);

create table if not exists public.animais (
  id uuid primary key,
  propriedade_id uuid not null references public.propriedades(id) on delete cascade,
  brinco text not null,
  nome text not null default '',
  sexo text not null check (sexo in ('M','F')),
  categoria text not null default 'Outro',
  raca text not null default '',
  nascimento date,
  origem text not null default 'nascido' check (origem in ('nascido','comprado')),
  mae_brinco text not null default '',
  pasto text not null default '',
  custo_compra numeric(14,2) not null default 0,
  obs text not null default '',
  deleted boolean not null default false,
  updated_at timestamptz not null default now()
);

-- Situação do animal (pasto, peso, carência, vendido/morto) NÃO é gravada: o app calcula a partir destes eventos.
create table if not exists public.eventos (
  id uuid primary key,
  propriedade_id uuid not null references public.propriedades(id) on delete cascade,
  animal_id uuid not null,
  tipo text not null check (tipo in ('pesagem','vacina','tratamento','movimentacao','venda','morte')),
  data date not null,
  peso_kg numeric(8,2) not null default 0,
  produto text not null default '',
  dose text not null default '',
  carencia_dias integer not null default 0 check (carencia_dias between 0 and 365),
  proximo date,
  destino text not null default '',
  valor numeric(14,2) not null default 0,
  responsavel text not null default '',
  obs text not null default '',
  deleted boolean not null default false,
  updated_at timestamptz not null default now()
);

-- O brinco repetido NÃO é barrado pelo banco (dois celulares offline podem cadastrar o mesmo brinco); o app avisa em Alertas.
create index if not exists animais_sync on public.animais (propriedade_id, updated_at);
create index if not exists eventos_sync on public.eventos (propriedade_id, updated_at);
create index if not exists eventos_animal on public.eventos (animal_id, data);
create index if not exists animais_brinco on public.animais (propriedade_id, brinco);

-- Funções auxiliares (security definer evita recursão nas políticas)
create or replace function public.minha_propriedade() returns uuid
language sql stable security definer set search_path = public as
$$ select propriedade_id from public.perfis where id = auth.uid() $$;

create or replace function public.meu_role() returns text
language sql stable security definer set search_path = public as
$$ select role from public.perfis where id = auth.uid() $$;

-- updated_at sempre vem do servidor (resolve relógio errado no celular)
create or replace function public.carimbo() returns trigger language plpgsql as
$$ begin new.updated_at = now(); return new; end $$;

drop trigger if exists animais_carimbo on public.animais;
create trigger animais_carimbo before insert or update on public.animais for each row execute function public.carimbo();
drop trigger if exists eventos_carimbo on public.eventos;
create trigger eventos_carimbo before insert or update on public.eventos for each row execute function public.carimbo();

-- Novo usuário: cria a propriedade dele (dono) ou entra numa existente se foi convidado.
-- Convite: ao criar o usuário no painel, preencha "User Metadata" com
--   {"propriedade_id":"<uuid>","role":"campo","nome":"João"}
create or replace function public.novo_usuario() returns trigger
language plpgsql security definer set search_path = public as
$$
declare pid uuid; r text; n text;
begin
  n := coalesce(new.raw_user_meta_data->>'nome', split_part(new.email,'@',1));
  if (new.raw_user_meta_data->>'propriedade_id') is not null then
    pid := (new.raw_user_meta_data->>'propriedade_id')::uuid;
    r := coalesce(new.raw_user_meta_data->>'role','campo');
    if r not in ('gerente','campo') then r := 'campo'; end if;   -- convite nunca cria dono
    if not exists (select 1 from public.propriedades where id = pid) then
      raise exception 'propriedade do convite não existe';
    end if;
  else
    insert into public.propriedades (nome) values ('Propriedade de ' || n) returning id into pid;
    r := 'dono';
  end if;
  insert into public.perfis (id, propriedade_id, nome, role) values (new.id, pid, n, r);
  return new;
end $$;

drop trigger if exists ao_criar_usuario on auth.users;
create trigger ao_criar_usuario after insert on auth.users for each row execute function public.novo_usuario();

-- RLS
alter table public.propriedades enable row level security;
alter table public.perfis enable row level security;
alter table public.animais enable row level security;
alter table public.eventos enable row level security;

drop policy if exists prop_ler on public.propriedades;
create policy prop_ler on public.propriedades for select using (id = public.minha_propriedade());
drop policy if exists prop_editar on public.propriedades;
create policy prop_editar on public.propriedades for update using (id = public.minha_propriedade() and public.meu_role() = 'dono');

drop policy if exists perfis_ler on public.perfis;
create policy perfis_ler on public.perfis for select using (propriedade_id = public.minha_propriedade());

drop policy if exists an_ler on public.animais;
create policy an_ler on public.animais for select using (propriedade_id = public.minha_propriedade());
-- Todos cadastram animais (o campo registra nascimentos). Só dono e gerente editam.
drop policy if exists an_inserir on public.animais;
create policy an_inserir on public.animais for insert with check (propriedade_id = public.minha_propriedade() and (public.meu_role() in ('dono','gerente') or custo_compra = 0));
drop policy if exists an_editar on public.animais;
create policy an_editar on public.animais for update using (propriedade_id = public.minha_propriedade() and public.meu_role() in ('dono','gerente'))
  with check (propriedade_id = public.minha_propriedade());

drop policy if exists ev_ler on public.eventos;
create policy ev_ler on public.eventos for select using (propriedade_id = public.minha_propriedade());
-- O perfil campo registra pesagem, vacina, tratamento, mudança de pasto e morte, mas não venda nem valores.
drop policy if exists ev_inserir on public.eventos;
create policy ev_inserir on public.eventos for insert with check (
  propriedade_id = public.minha_propriedade()
  and (public.meu_role() in ('dono','gerente') or (public.meu_role() = 'campo' and tipo <> 'venda' and valor = 0)));
drop policy if exists ev_editar on public.eventos;
create policy ev_editar on public.eventos for update using (propriedade_id = public.minha_propriedade() and public.meu_role() in ('dono','gerente'))
  with check (propriedade_id = public.minha_propriedade());

-- Nunca apagamos de verdade: a exclusão é "deleted = true", para sincronizar com os aparelhos.
-- Sem política de DELETE = ninguém consegue apagar linhas pela API.
