-- Only fresh-test. All fake rows are rolled back; no existing rows modified.
begin;
create temporary table code_verify_ids(label text primary key, id uuid) on commit drop;
insert into code_verify_ids values ('a', extensions.gen_random_uuid()), ('b', extensions.gen_random_uuid());
grant select on code_verify_ids to authenticated;
insert into auth.users(id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id, extensions.gen_random_uuid(), 'authenticated', 'authenticated',
    'code-test-' || id || '@invalid.local', '{"role":"student"}'::jsonb,
    '{"name":"Fake Code Test"}'::jsonb, now(), now() from code_verify_ids;
insert into public.students(id, auth_user_id, name, status)
select extensions.gen_random_uuid(), id, 'Fake Code ' || label, 'active' from code_verify_ids;
select set_config('request.jwt.claim.sub', (select id::text from code_verify_ids where label='a'), true);
set local role authenticated;
insert into public.student_code_saves(user_id,context_key,language,code)
values (auth.uid(),'fake-code-check','python','print(1)');
insert into public.student_code_saves(user_id,context_key,language,code)
values (auth.uid(),'fake-code-check','python','')
on conflict(user_id,context_key) do update set user_id=excluded.user_id,
    context_key=excluded.context_key, language=excluded.language, code=excluded.code;
do $$ begin
 if (select count(*) from public.student_code_saves where user_id=auth.uid() and code='') <> 1 then
    raise exception 'Own empty draft upsert failed';
 end if;
 begin
    insert into public.student_code_saves(user_id,context_key,language,code)
    values ((select id from code_verify_ids where label='b'),'fake-cross-write','python','bad');
    raise exception 'Cross-student insert unexpectedly allowed';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
select set_config('request.jwt.claim.sub', (select id::text from code_verify_ids where label='b'), true);
set local role authenticated;
do $$ declare touched integer; begin
 if exists(select 1 from public.student_code_saves where context_key='fake-code-check') then
    raise exception 'Cross-student read unexpectedly allowed';
 end if;
 update public.student_code_saves set code='bad' where context_key='fake-code-check';
 get diagnostics touched = row_count;
 if touched <> 0 then raise exception 'Cross-student update unexpectedly allowed'; end if;
end $$;
reset role;
set local role anon;
do $$ begin
 begin
    perform 1 from public.student_code_saves limit 1;
    raise exception 'Anonymous read unexpectedly allowed';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;
select 'PASS: own empty draft/upsert, cross-student read/write block, anonymous block; fake transaction rolled back' as verification_result;
