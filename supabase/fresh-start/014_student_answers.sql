-- Fresh test only. Private working answers, not published parent feedback.
begin;
create table public.student_answers (
    id uuid primary key default extensions.gen_random_uuid(),
    user_id uuid not null references public.profiles(id) on delete cascade,
    page_path text not null check (char_length(page_path) between 1 and 500),
    field_index integer not null check (field_index between 0 and 100000),
    answer_text text not null default '' check (char_length(answer_text) <= 10000),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique(user_id, page_path, field_index)
);
alter table public.student_answers enable row level security;
revoke all on public.student_answers from anon, authenticated;
grant select on public.student_answers to authenticated;
grant insert (user_id,page_path,field_index,answer_text,updated_at) on public.student_answers to authenticated;
grant update (user_id,page_path,field_index,answer_text,updated_at) on public.student_answers to authenticated;
grant all on public.student_answers to service_role;
create policy student_answers_read_self on public.student_answers for select to authenticated
    using (public.codingssok_is_active_student_user(user_id));
create policy student_answers_insert_self on public.student_answers for insert to authenticated
    with check (public.codingssok_is_active_student_user(user_id));
create policy student_answers_update_self on public.student_answers for update to authenticated
    using (public.codingssok_is_active_student_user(user_id))
    with check (public.codingssok_is_active_student_user(user_id));
create function private.touch_student_answer() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end;
$$;
create trigger touch_student_answer before update on public.student_answers
    for each row execute function private.touch_student_answer();
comment on table public.student_answers is 'Private student answers. No automatic parent publication or XP awards.';
commit;
