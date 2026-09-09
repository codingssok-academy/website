-- Fresh database only. Apply after 001 through 017.
-- Website homework, canonical students.id ownership, and current completion receipts.
-- No seed data, Notion references, or changes to earlier migrations.
begin;

create table public.student_homework (
    id uuid primary key default extensions.gen_random_uuid(),
    student_id uuid not null references public.students(id) on delete cascade,
    student_name text not null check (char_length(btrim(student_name)) between 1 and 60),
    title text not null check (char_length(btrim(title)) between 1 and 200),
    description text check (description is null or char_length(description) <= 2000),
    content_type text not null default 'text'
        check (content_type in ('text', 'link', 'video', 'file', 'quiz', 'code')),
    content_url text check (
        content_url is null or (
            char_length(content_url) <= 500
            and content_url ~* '^https?://[^/@[:space:]]+([/?#][^[:space:]]*)?$'
        )
    ),
    due_date date,
    status text not null default 'pending' check (status in ('pending', 'completed', 'overdue')),
    assigned_by uuid not null references auth.users(id) on delete restrict,
    assigned_at timestamptz not null default now(),
    completed_at timestamptz,
    updated_at timestamptz not null default now(),
    unique (id, student_id),
    constraint student_homework_completion_timestamp check (
        (status = 'completed' and completed_at is not null)
        or (status <> 'completed' and completed_at is null)
    )
);

create index student_homework_student_assigned_idx
    on public.student_homework (student_id, assigned_at desc, id);

create table public.homework_completions (
    homework_ref uuid primary key,
    student_id uuid not null references public.students(id) on delete cascade,
    student_name text not null check (char_length(btrim(student_name)) between 1 and 60),
    completed_by uuid not null references auth.users(id) on delete restrict,
    completed_at timestamptz not null,
    foreign key (homework_ref, student_id)
        references public.student_homework(id, student_id) on delete cascade
);

create index homework_completions_student_idx
    on public.homework_completions (student_id, completed_at desc);

-- The older can_read_student helper also permits parents and does not by itself
-- require an approved student profile. Homework has a narrower explicit audience.
create function public.codingssok_can_read_homework_student(p_student_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
    select exists (
        select 1 from public.students s
        where s.id = p_student_id and s.status = 'active'
          and (
              (public.codingssok_is_teacher_or_admin()
               and public.codingssok_can_manage_student(s.id))
              or (public.codingssok_current_role() = 'student' and s.auth_user_id = auth.uid())
          )
    )
$$;

create function private.prepare_website_homework()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
    v_student_name text;
begin
    if auth.uid() is null
       or not public.codingssok_is_teacher_or_admin()
       or not public.codingssok_can_manage_student(new.student_id) then
        raise exception 'Homework access denied' using errcode = '42501';
    end if;
    select s.name into v_student_name from public.students s
    where s.id = new.student_id and s.status = 'active' for share;
    if not found then
        raise exception 'Homework access denied' using errcode = '42501';
    end if;
    new.student_name := v_student_name;
    new.assigned_by := auth.uid();
    new.assigned_at := now();
    new.updated_at := now();
    new.status := 'pending';
    new.completed_at := null;
    return new;
end;
$$;

create trigger student_homework_prepare_insert
before insert on public.student_homework
for each row execute function private.prepare_website_homework();

alter table public.student_homework enable row level security;
alter table public.homework_completions enable row level security;
revoke all on public.student_homework from public, anon, authenticated;
revoke all on public.homework_completions from public, anon, authenticated;
grant select on public.student_homework to authenticated;
grant select on public.homework_completions to authenticated;
grant insert (student_id, title, description, content_type, content_url, due_date)
    on public.student_homework to authenticated;
grant all on public.student_homework to service_role;
grant all on public.homework_completions to service_role;

create policy student_homework_read_scoped on public.student_homework
for select to authenticated
using (public.codingssok_can_read_homework_student(student_id));

create policy student_homework_insert_managed on public.student_homework
for insert to authenticated
with check (
    public.codingssok_is_teacher_or_admin()
    and public.codingssok_can_manage_student(student_id)
    and public.codingssok_can_read_homework_student(student_id)
    and assigned_by = auth.uid()
    and status = 'pending' and completed_at is null
);

create policy homework_completions_read_scoped on public.homework_completions
for select to authenticated
using (public.codingssok_can_read_homework_student(student_id));

-- Only this RPC may change status for authenticated callers. The row lock makes
-- concurrent/repeated completions idempotent and keeps the receipt atomic.
create function public.growth_api_set_homework_status(p_homework_id uuid, p_status text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
    v_actor_id uuid := auth.uid();
    v_homework public.student_homework%rowtype;
    v_is_manager boolean;
    v_completed_at timestamptz;
begin
    if v_actor_id is null then
        raise exception 'Homework access denied' using errcode = '42501';
    end if;
    if p_homework_id is null or p_status is null or p_status not in ('pending', 'completed', 'overdue') then
        raise exception 'Invalid homework status request' using errcode = '22023';
    end if;

    select h.* into v_homework from public.student_homework h
    where h.id = p_homework_id
      and public.codingssok_can_read_homework_student(h.student_id)
    for update;
    if not found then
        -- Do not distinguish a missing record from another student's record.
        raise exception 'Homework access denied' using errcode = '42501';
    end if;

    v_is_manager := public.codingssok_is_teacher_or_admin()
        and public.codingssok_can_manage_student(v_homework.student_id);
    if not v_is_manager and p_status <> 'completed' then
        raise exception 'Students may only complete their homework' using errcode = '42501';
    end if;
    if v_homework.status = p_status then
        return to_jsonb(v_homework);
    end if;

    v_completed_at := case when p_status = 'completed' then clock_timestamp() else null end;
    update public.student_homework h
    set status = p_status, completed_at = v_completed_at, updated_at = clock_timestamp()
    where h.id = v_homework.id
    returning h.* into v_homework;

    if p_status = 'completed' then
        insert into public.homework_completions (
            homework_ref, student_id, student_name, completed_by, completed_at
        ) values (
            v_homework.id, v_homework.student_id, v_homework.student_name, v_actor_id, v_completed_at
        ) on conflict (homework_ref) do update
        set student_id = excluded.student_id, student_name = excluded.student_name,
            completed_by = excluded.completed_by, completed_at = excluded.completed_at;
    else
        -- This table represents current completion, not an immutable event log.
        -- Reopening removes its current receipt; a later completion gets a new one.
        delete from public.homework_completions where homework_ref = v_homework.id;
    end if;
    return to_jsonb(v_homework);
end;
$$;

revoke all on function private.prepare_website_homework() from public, anon, authenticated;
revoke all on function public.codingssok_can_read_homework_student(uuid) from public, anon, authenticated;
revoke all on function public.growth_api_set_homework_status(uuid, text) from public, anon, authenticated;
grant execute on function public.codingssok_can_read_homework_student(uuid) to authenticated;
grant execute on function public.growth_api_set_homework_status(uuid, text) to authenticated;

comment on table public.student_homework is
    'Website homework scoped to an active canonical student; assigned staff create, owner students complete through the locked RPC.';
comment on table public.homework_completions is
    'One current completion receipt per homework. Reopening removes the receipt. No Notion or public anonymous access.';
commit;
