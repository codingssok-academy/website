-- Fresh-test only. Append-only student execution history, not trusted grading.
begin;
create table public.code_submissions (
    id uuid primary key default extensions.gen_random_uuid(),
    user_id uuid not null references public.profiles(id) on delete cascade,
    language text not null check(char_length(language) between 1 and 50),
    code text not null check(octet_length(code)<=1048576),
    output text not null default '' check(octet_length(output)<=1048576),
    stdout text check(octet_length(stdout)<=1048576),
    status text not null default 'pending' check(status in ('pending','success','error')),
    problem_id text check(char_length(problem_id) between 1 and 300),
    result text check(result in ('정답','부분 정답','오답')),
    score integer check(score between 0 and 100),
    created_at timestamptz not null default now()
);
create index code_submissions_student_recent on public.code_submissions(user_id,created_at desc);
create index code_submissions_student_problem on public.code_submissions(user_id,problem_id,created_at desc);
alter table public.code_submissions enable row level security;
revoke all on public.code_submissions from anon,authenticated;
grant select on public.code_submissions to authenticated;
grant insert(user_id,language,code,output,stdout,status,problem_id,result,score) on public.code_submissions to authenticated;
grant all on public.code_submissions to service_role;
create policy code_submissions_read_self on public.code_submissions for select to authenticated
    using(public.codingssok_is_active_student_user(user_id));
create policy code_submissions_insert_self on public.code_submissions for insert to authenticated
    with check(public.codingssok_is_active_student_user(user_id));
create function private.normalize_code_submission() returns trigger language plpgsql set search_path='' as $$
begin
    if new.result is not null then
        new.status := case when new.result='정답' then 'success' else 'error' end;
    end if;
    return new;
end;
$$;
create trigger normalize_code_submission before insert on public.code_submissions
    for each row execute function private.normalize_code_submission();
comment on table public.code_submissions is 'Private append-only execution history. Client-reported score/result is not trusted grading and does not award XP or publish to parents.';
commit;
