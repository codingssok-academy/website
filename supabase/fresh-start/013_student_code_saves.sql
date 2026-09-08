-- Fresh test schema only. Apply after 001-012; no real data or credentials.
begin;
create table public.student_code_saves (
    id uuid primary key default extensions.gen_random_uuid(),
    user_id uuid not null references public.profiles(id) on delete cascade,
    context_key text not null check (char_length(context_key) between 1 and 300),
    language text not null check (char_length(language) between 1 and 50),
    code text not null default '' check (octet_length(code) <= 1048576),
    run_count integer not null default 0 check (run_count >= 0),
    last_run_result text check (last_run_result in ('passed', 'failed', 'error')),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (user_id, context_key)
);
alter table public.student_code_saves enable row level security;
revoke all on public.student_code_saves from anon, authenticated;
grant select on public.student_code_saves to authenticated;
grant insert (user_id, context_key, language, code) on public.student_code_saves to authenticated;
grant update (user_id, context_key, code, language, run_count, last_run_result) on public.student_code_saves to authenticated;
grant all on public.student_code_saves to service_role;

create policy student_code_saves_read_self on public.student_code_saves
    for select to authenticated
    using (public.codingssok_is_active_student_user(user_id));
create policy student_code_saves_insert_self on public.student_code_saves
    for insert to authenticated
    with check (public.codingssok_is_active_student_user(user_id));
create policy student_code_saves_update_self on public.student_code_saves
    for update to authenticated
    using (public.codingssok_is_active_student_user(user_id))
    with check (public.codingssok_is_active_student_user(user_id));

create function private.touch_student_code_save()
returns trigger language plpgsql set search_path = '' as $$
begin
    new.updated_at := now();
    return new;
end;
$$;
create trigger touch_student_code_save before update on public.student_code_saves
    for each row execute function private.touch_student_code_save();
comment on table public.student_code_saves is
    'Private student draft code. Not automatically published to parents. Execution counters do not award XP.';
commit;
