-- Dashboard-first portal. New canonical tables preserve legacy data for migration.
-- Apply only to an isolated development/staging Supabase project first.
create table public.nirf_departments (
 id uuid primary key default gen_random_uuid(), code text not null unique,
 name text not null check(length(name) between 2 and 160), created_at timestamptz not null default now()
);
create table public.nirf_memberships (
 user_id uuid primary key references auth.users(id), full_name text not null,
 role text not null check(role in ('developer','super_admin','dean','department_admin','coordinator')),
 department_id uuid references public.nirf_departments(id), is_active boolean not null default true,
 check(role not in ('department_admin','coordinator') or department_id is not null)
);
create table public.nirf_cycles (
 id uuid primary key default gen_random_uuid(), name text not null unique,
 year integer not null check(year between 2000 and 2200), created_at timestamptz not null default now()
);
create table public.nirf_categories (
 id text primary key, module text not null, name text not null, view_kind text not null,
 scope text not null, fields jsonb not null check(jsonb_typeof(fields)='array'), capacity integer not null
);
create table public.nirf_assignments (
 user_id uuid not null references public.nirf_memberships(user_id), category_id text not null references public.nirf_categories(id),
 primary key(user_id,category_id)
);
create table public.nirf_records (
 id uuid primary key default gen_random_uuid(), category_id text not null references public.nirf_categories(id),
 cycle_id uuid not null references public.nirf_cycles(id), department_id uuid references public.nirf_departments(id),
 values jsonb not null check(jsonb_typeof(values)='object'), revision integer not null default 1,
 source_row integer, created_by uuid not null default auth.uid(), updated_by uuid not null default auth.uid(),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz
);
create unique index nirf_source_binding on public.nirf_records(category_id,cycle_id,coalesce(department_id,'00000000-0000-0000-0000-000000000000'::uuid),source_row) where source_row is not null and deleted_at is null;
create index nirf_records_scope on public.nirf_records(cycle_id,category_id,department_id) where deleted_at is null;
create table public.nirf_audit (
 id bigint generated always as identity primary key, actor_id uuid not null, actor_role text not null,
 department_id uuid, category_id text, record_id uuid, action text not null,
 created_at timestamptz not null default now(), before_values jsonb, after_values jsonb, revision integer
);
create table public.nirf_config (
 id bigint generated always as identity primary key, value jsonb not null,
 created_by uuid not null default auth.uid(), created_at timestamptz not null default now()
);
create table public.nirf_evidence (
 id uuid primary key default gen_random_uuid(), record_id uuid not null references public.nirf_records(id),
 name text not null, storage_path text not null unique, created_by uuid not null default auth.uid(), created_at timestamptz not null default now()
);
create or replace function public.nirf_role() returns text language sql stable security definer set search_path=public,pg_temp as $$
 select role from nirf_memberships where user_id=auth.uid() and is_active and (role='coordinator' or auth.jwt()->>'aal'='aal2')
$$;
create or replace function public.nirf_department() returns uuid language sql stable security definer set search_path=public,pg_temp as $$
 select department_id from nirf_memberships where user_id=auth.uid() and is_active
$$;
create or replace function public.nirf_access(cat text, dept uuid, writing boolean default false) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select coalesce(
  nirf_role()='super_admin' or (not writing and nirf_role()='dean') or
  (nirf_role() in ('department_admin','coordinator') and dept=nirf_department()
   and exists(select 1 from nirf_categories c where c.id=cat and c.scope='verified-department-and-category-assignment')
   and (nirf_role()='department_admin' or exists(select 1 from nirf_assignments a where a.user_id=auth.uid() and a.category_id=cat))),false)
$$;
-- Explicit narrow grants; RLS applies to every canonical table.
do $$ declare t text; begin
 foreach t in array array['nirf_departments','nirf_memberships','nirf_cycles','nirf_categories','nirf_assignments','nirf_records','nirf_audit','nirf_config','nirf_evidence'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from anon, authenticated',t);
  execute format('grant select on public.%I to authenticated',t);
 end loop;
end $$;
create policy departments_read on nirf_departments for select to authenticated using(nirf_role() in ('super_admin','dean') or id=nirf_department());
create policy members_read on nirf_memberships for select to authenticated using(user_id=auth.uid() or nirf_role()='super_admin' or (nirf_role()='department_admin' and department_id=nirf_department()));
create policy cycles_read on nirf_cycles for select to authenticated using(nirf_role() is not null);
create policy categories_read on nirf_categories for select to authenticated using(nirf_role() is not null);
create policy assignments_read on nirf_assignments for select to authenticated using(user_id=auth.uid() or nirf_role()='super_admin' or (nirf_role()='department_admin' and exists(select 1 from nirf_memberships m where m.user_id=nirf_assignments.user_id and m.department_id=nirf_department())));
create policy records_read on nirf_records for select to authenticated using(nirf_access(category_id,department_id,false));
create policy audit_read on nirf_audit for select to authenticated using(nirf_role() in ('super_admin','dean') or (nirf_role()='developer' and actor_role='developer') or (nirf_role()='department_admin' and department_id=nirf_department()) or (nirf_role()='coordinator' and actor_id=auth.uid() and department_id=nirf_department()));
create policy config_read on nirf_config for select to authenticated using(nirf_role() is not null);
create policy evidence_read on nirf_evidence for select to authenticated using(exists(select 1 from nirf_records r where r.id=record_id and nirf_access(r.category_id,r.department_id,false)));

create or replace function public.nirf_save_record(p_category text,p_cycle uuid,p_department uuid,p_values jsonb,p_id uuid default null,p_revision integer default null,p_delete boolean default false)
returns public.nirf_records language plpgsql security definer set search_path=public,pg_temp as $$
declare oldrow nirf_records; saved nirf_records; c nirf_categories; pair record; field jsonb; dept uuid; deptcode text;
begin
 select * into c from nirf_categories where id=p_category;
 if not found or c.view_kind in ('guidance','analytics') then raise exception 'Category is read-only'; end if;
 dept:=case when nirf_role() in ('department_admin','coordinator') then nirf_department() else p_department end;
 if not nirf_access(p_category,dept,true) then raise exception 'Access denied'; end if;
 if c.scope='institutional' and dept is not null then raise exception 'Institutional category cannot be assigned to a department'; end if;
 if c.scope='trusted-identity-mapping-required' and nirf_role()<>'super_admin' then raise exception 'Trusted ownership mapping required'; end if;
 if c.scope='verified-department-and-category-assignment' and dept is null then raise exception 'Choose the owning department'; end if;
 if p_id is not null then
  select * into oldrow from nirf_records where id=p_id for update;
  if not found or oldrow.category_id<>p_category or oldrow.cycle_id<>p_cycle or oldrow.department_id is distinct from dept or not nirf_access(oldrow.category_id,oldrow.department_id,true) then raise exception 'Record unavailable'; end if;
  if oldrow.revision is distinct from p_revision then raise exception 'Revision conflict. Reload the current record.'; end if;
 end if;
 if jsonb_typeof(p_values)<>'object' or p_values='{}'::jsonb then raise exception 'Enter source values'; end if;
 if octet_length(p_values::text)>100000 then raise exception 'Record too large'; end if;
 select code into deptcode from nirf_departments where id=dept;
 for pair in select * from jsonb_each(p_values) loop
  select f into field from jsonb_array_elements(c.fields) f where f->>'key'=pair.key;
  if field is null or (field->>'computed')::boolean then raise exception 'Unknown or calculated field'; end if;
  if field->>'type'='number' then
   if jsonb_typeof(pair.value)<>'number' then raise exception 'Expected number'; end if;
   if pair.value::text::numeric<0 then raise exception 'Number cannot be negative'; end if;
  else
   if jsonb_typeof(pair.value)<>'string' or length(pair.value#>>'{}')>4000 then raise exception 'Invalid text value'; end if;
   if jsonb_array_length(field->'options')>0 and pair.value#>>'{}'<>'' and not (field->'options' @> jsonb_build_array(pair.value)) then raise exception 'Invalid source option'; end if;
   if field->>'type'='date' and pair.value#>>'{}'<>'' then perform (pair.value#>>'{}')::date; end if;
  end if;
  if (field->>'department')::boolean and deptcode is not null and pair.value#>>'{}'<>deptcode then raise exception 'Department value does not match authorized scope'; end if;
 end loop;
 if p_id is null then
  if p_delete then raise exception 'Cannot delete a missing record'; end if;
  insert into nirf_records(category_id,cycle_id,department_id,values) values(p_category,p_cycle,dept,p_values) returning * into saved;
 else
  update nirf_records set values=p_values,revision=revision+1,updated_by=auth.uid(),updated_at=now(),deleted_at=case when p_delete then now() else null end where id=p_id returning * into saved;
 end if;
 insert into nirf_audit(actor_id,actor_role,department_id,category_id,record_id,action,before_values,after_values,revision)
 values(auth.uid(),nirf_role(),dept,p_category,saved.id,case when p_delete then 'record.deleted' when p_id is null then 'record.created' when oldrow.deleted_at is not null then 'record.restored' else 'record.updated' end,oldrow.values,saved.values,saved.revision);
 return saved;
end $$;
create or replace function public.nirf_overview(p_cycle uuid default null,p_department uuid default null)
returns table(category_id text,department_id uuid,records bigint,last_updated timestamptz)
language sql stable security invoker set search_path=public,pg_temp as $$
 select r.category_id,r.department_id,count(*),max(r.updated_at) from nirf_records r
 where deleted_at is null and (p_cycle is null or cycle_id=p_cycle) and (p_department is null or r.department_id=p_department)
 group by r.category_id,r.department_id
$$;
create or replace function public.nirf_distribution(p_category text,p_cycle uuid,p_department uuid,p_field text)
returns table(label text,records bigint) language sql stable security invoker set search_path=public,pg_temp as $$
 select coalesce(nullif(values->>p_field,''),'Not recorded'),count(*) from nirf_records r
 where deleted_at is null and category_id=p_category and (p_cycle is null or cycle_id=p_cycle) and (p_department is null or department_id=p_department)
 group by 1 order by 2 desc limit 30
$$;
create or replace function public.nirf_admin_action(p_action text,p_data jsonb) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare target nirf_memberships; dept uuid; cat text;
begin
 if p_action='department.create' and nirf_role()='super_admin' then
  insert into nirf_departments(code,name) values(upper(p_data->>'code'),p_data->>'name');
 elsif p_action='cycle.create' and nirf_role()='super_admin' then
  insert into nirf_cycles(name,year) values(p_data->>'name',(p_data->>'year')::integer);
 elsif p_action='config.publish' and nirf_role()='developer' then
  if jsonb_typeof(p_data)<>'object' or length(p_data->>'institutionName') not between 2 and 160 or p_data->>'palette' not in ('forest','navy') then raise exception 'Invalid branding configuration'; end if;
  insert into nirf_config(value) values(jsonb_build_object('institutionName',p_data->>'institutionName','palette',p_data->>'palette'));
 elsif p_action in ('assignment.set','member.disable') then
  select * into target from nirf_memberships where user_id=(p_data->>'user_id')::uuid;
  if not found or not (nirf_role()='super_admin' and target.role in ('dean','department_admin','coordinator') or nirf_role()='department_admin' and target.role='coordinator' and target.department_id=nirf_department()) then raise exception 'Access denied'; end if;
  dept:=target.department_id;
  if p_action='member.disable' then update nirf_memberships set is_active=false where user_id=target.user_id;
  else
   cat:=p_data->>'category_id';
   if target.role<>'coordinator' or not exists(select 1 from nirf_categories where id=cat and scope='verified-department-and-category-assignment') then raise exception 'Invalid assignment'; end if;
   insert into nirf_assignments(user_id,category_id) values(target.user_id,cat) on conflict do nothing;
  end if;
 else raise exception 'Action denied'; end if;
 insert into nirf_audit(actor_id,actor_role,department_id,action) values(auth.uid(),nirf_role(),dept,p_action);
end $$;
-- The public API may only invoke these narrowly scoped, authenticated functions.
revoke all on function public.nirf_save_record(text,uuid,uuid,jsonb,uuid,integer,boolean) from public;
revoke all on function public.nirf_admin_action(text,jsonb) from public;
grant execute on function public.nirf_save_record(text,uuid,uuid,jsonb,uuid,integer,boolean),public.nirf_admin_action(text,jsonb) to authenticated;
revoke all on function public.nirf_overview(uuid,uuid),public.nirf_distribution(text,uuid,uuid,text),public.nirf_access(text,uuid,boolean),public.nirf_role(),public.nirf_department() from public;
grant execute on function public.nirf_overview(uuid,uuid),public.nirf_distribution(text,uuid,uuid,text),public.nirf_access(text,uuid,boolean),public.nirf_role(),public.nirf_department() to authenticated;
-- No direct write grants exist for records, audit events or membership tables.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('nirf-evidence','nirf-evidence',false,10485760,array['application/pdf','image/png','image/jpeg']) on conflict(id) do nothing;
create policy nirf_evidence_objects_read on storage.objects for select to authenticated using(bucket_id='nirf-evidence' and exists(select 1 from nirf_evidence e join nirf_records r on r.id=e.record_id where e.storage_path=name and nirf_access(r.category_id,r.department_id,false)));
