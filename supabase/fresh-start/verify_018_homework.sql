-- Run only in an explicitly approved fresh test database after 018_homework.sql.
-- Generated fake fixtures only. Every fixture and mutation is rolled back.
begin;
create temporary table homework_verify_ids(label text primary key, id uuid not null) on commit drop;
insert into homework_verify_ids
select label, extensions.gen_random_uuid() from unnest(array[
    'admin', 'teacher', 'other_teacher', 'pending_teacher', 'student_a', 'student_b', 'parent',
    'student_a_id', 'student_b_id', 'homework_a', 'homework_b'
]) label;
grant select, update on homework_verify_ids to authenticated;

insert into auth.users(id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id, extensions.gen_random_uuid(), 'authenticated', 'authenticated',
    'homework-verify-' || id || '@invalid.local', '{}'::jsonb,
    '{"name":"Fake Homework Account"}'::jsonb, now(), now()
from homework_verify_ids where label in ('admin','teacher','other_teacher','pending_teacher','student_a','student_b','parent');
update public.profiles p set
    role = case when i.label = 'admin' then 'admin' when i.label like '%teacher' then 'teacher'
                when i.label = 'parent' then 'parent' else 'student' end,
    approval_status = case when i.label = 'pending_teacher' then 'pending' else 'approved' end
from homework_verify_ids i where p.id = i.id;
-- Deliberately identical display names: authorization must use canonical IDs.
insert into public.students(id, auth_user_id, profile_id, name, status)
select s.id, u.id, u.id, 'Fake Homework Student', 'active'
from homework_verify_ids s join homework_verify_ids u on s.label = u.label || '_id'
where u.label in ('student_a', 'student_b');
insert into public.teacher_student_assignments(teacher_id, student_id, status)
select t.id, s.id, 'active' from homework_verify_ids t cross join homework_verify_ids s
where t.label in ('teacher', 'pending_teacher') and s.label = 'student_a_id';
insert into public.parent_student_links(parent_user_id, student_id, status)
select p.id, s.id, 'active' from homework_verify_ids p cross join homework_verify_ids s
where p.label = 'parent' and s.label = 'student_a_id';

select set_config('request.jwt.claim.sub', (select id::text from homework_verify_ids where label='admin'), true);
set local role authenticated;
do $$ declare v_id uuid; begin
    insert into public.student_homework(student_id, title)
    values ((select id from homework_verify_ids where label='student_b_id'), 'Fake admin homework') returning id into v_id;
    update homework_verify_ids set id=v_id where label='homework_b';
end $$;
reset role;

select set_config('request.jwt.claim.sub', (select id::text from homework_verify_ids where label='teacher'), true);
set local role authenticated;
do $$ declare v_row public.student_homework%rowtype; begin
    insert into public.student_homework(student_id,title,description,content_type,content_url,due_date)
    values ((select id from homework_verify_ids where label='student_a_id'), 'Fake teacher homework',
            'Fake exercise only', 'text', 'https://example.invalid/fake-homework', current_date)
    returning * into v_row;
    update homework_verify_ids set id=v_row.id where label='homework_a';
    if v_row.student_name <> 'Fake Homework Student' or v_row.assigned_by <> auth.uid()
       or v_row.status <> 'pending' or v_row.completed_at is not null then
        raise exception 'Canonical homework defaults failed';
    end if;
    begin
        insert into public.student_homework(student_id,title)
        values ((select id from homework_verify_ids where label='student_b_id'),'Forbidden cross-student homework');
        raise exception 'Unassigned teacher insert allowed';
    exception when insufficient_privilege then null; end;
    begin
        insert into public.student_homework(student_id,title,status)
        values ((select id from homework_verify_ids where label='student_a_id'),'Forged state','completed');
        raise exception 'Caller-supplied status allowed';
    exception when insufficient_privilege then null; end;
    begin
        insert into public.student_homework(student_id,title,assigned_by,student_name)
        values ((select id from homework_verify_ids where label='student_a_id'),'Forged author',auth.uid(),'Forged name');
        raise exception 'Caller-supplied author or name allowed';
    exception when insufficient_privilege then null; end;
    begin
        perform public.growth_api_set_homework_status((select id from homework_verify_ids where label='homework_a'),null);
        raise exception 'Null status allowed';
    exception when invalid_parameter_value then null; end;
    begin
        perform public.growth_api_set_homework_status((select id from homework_verify_ids where label='homework_a'),'deleted');
        raise exception 'Unsupported status allowed';
    exception when invalid_parameter_value then null; end;
end $$;
reset role;

select set_config('request.jwt.claim.sub', (select id::text from homework_verify_ids where label='student_a'), true);
set local role authenticated;
do $$ declare v_first jsonb; v_again jsonb; v_receipt jsonb; begin
    if (select count(*) from public.student_homework where id in
        (select id from homework_verify_ids where label in ('homework_a','homework_b'))) <> 1 then
        raise exception 'Same-name students were not isolated';
    end if;
    begin
        insert into public.student_homework(student_id,title)
        values ((select id from homework_verify_ids where label='student_a_id'),'Student self-assignment');
        raise exception 'Student insert allowed';
    exception when insufficient_privilege then null; end;
    begin
        update public.student_homework set status='completed', completed_at=now()
        where id=(select id from homework_verify_ids where label='homework_a');
        raise exception 'Direct status update allowed';
    exception when insufficient_privilege then null; end;
    begin
        delete from public.student_homework where id=(select id from homework_verify_ids where label='homework_a');
        raise exception 'Direct homework delete allowed';
    exception when insufficient_privilege then null; end;
    begin
        insert into public.homework_completions(homework_ref,student_id,student_name,completed_by,completed_at)
        values ((select id from homework_verify_ids where label='homework_a'),
                (select id from homework_verify_ids where label='student_a_id'),'Forged receipt',auth.uid(),now());
        raise exception 'Direct completion receipt insert allowed';
    exception when insufficient_privilege then null; end;
    begin
        perform public.growth_api_set_homework_status((select id from homework_verify_ids where label='homework_b'),'completed');
        raise exception 'Cross-student completion allowed';
    exception when insufficient_privilege then null; end;
    begin
        perform public.growth_api_set_homework_status((select id from homework_verify_ids where label='homework_a'),'pending');
        raise exception 'Student pending status allowed';
    exception when insufficient_privilege then null; end;
    begin
        perform public.growth_api_set_homework_status((select id from homework_verify_ids where label='homework_a'),'overdue');
        raise exception 'Student overdue status allowed';
    exception when insufficient_privilege then null; end;

    v_first := public.growth_api_set_homework_status((select id from homework_verify_ids where label='homework_a'),'completed');
    if v_first->>'status' <> 'completed' or v_first->>'completed_at' is null
       or v_first->>'student_id' <> (select id::text from homework_verify_ids where label='student_a_id') then
        raise exception 'Owner completion did not return the saved row';
    end if;
    select to_jsonb(c) into v_receipt from public.homework_completions c
    where homework_ref=(select id from homework_verify_ids where label='homework_a');
    if v_receipt is null or v_receipt->>'completed_by' <> auth.uid()::text
       or v_receipt->>'completed_at' <> v_first->>'completed_at' then
        raise exception 'Completion receipt actor or timestamp mismatch';
    end if;
    v_again := public.growth_api_set_homework_status((select id from homework_verify_ids where label='homework_a'),'completed');
    if v_first is distinct from v_again
       or v_receipt is distinct from (select to_jsonb(c) from public.homework_completions c
           where homework_ref=(select id from homework_verify_ids where label='homework_a')) then
        raise exception 'Duplicate completion changed the row or receipt';
    end if;
    begin update public.homework_completions set completed_by=auth.uid(); raise exception 'Direct receipt update allowed';
    exception when insufficient_privilege then null; end;
    begin delete from public.homework_completions; raise exception 'Direct receipt delete allowed';
    exception when insufficient_privilege then null; end;
end $$;
reset role;

-- Other student, linked parent, unassigned teacher, and unapproved assigned teacher cannot see or complete A.
do $$ declare v_label text; begin
    foreach v_label in array array['student_b','parent','other_teacher','pending_teacher'] loop
        perform set_config('request.jwt.claim.sub',(select id::text from homework_verify_ids where label=v_label),true);
        execute 'set local role authenticated';
        if exists(select 1 from public.student_homework where id=(select id from homework_verify_ids where label='homework_a'))
           or exists(select 1 from public.homework_completions where homework_ref=(select id from homework_verify_ids where label='homework_a')) then
            raise exception 'Unauthorized homework or receipt read allowed: %',v_label;
        end if;
        begin
            perform public.growth_api_set_homework_status((select id from homework_verify_ids where label='homework_a'),'completed');
            raise exception 'Unauthorized completion allowed: %',v_label;
        exception when insufficient_privilege then null; end;
        execute 'reset role';
    end loop;
end $$;

select set_config('request.jwt.claim.sub', (select id::text from homework_verify_ids where label='teacher'), true);
set local role authenticated;
do $$ declare v_result jsonb; begin
    -- A repeated teacher completion must retain the original student's receipt.
    perform public.growth_api_set_homework_status((select id from homework_verify_ids where label='homework_a'),'completed');
    if not exists(select 1 from public.homework_completions
        where homework_ref=(select id from homework_verify_ids where label='homework_a')
          and completed_by=(select id from homework_verify_ids where label='student_a')) then
        raise exception 'Repeated teacher completion overwrote original actor';
    end if;
    v_result := public.growth_api_set_homework_status((select id from homework_verify_ids where label='homework_a'),'pending');
    if v_result->>'completed_at' is not null or exists(select 1 from public.homework_completions
        where homework_ref=(select id from homework_verify_ids where label='homework_a')) then
        raise exception 'Reopen left a stale completion receipt';
    end if;
    v_result := public.growth_api_set_homework_status((select id from homework_verify_ids where label='homework_a'),'overdue');
    if v_result->>'status' <> 'overdue' or v_result->>'completed_at' is not null then
        raise exception 'Teacher overdue update failed';
    end if;
    begin
        perform public.growth_api_set_homework_status((select id from homework_verify_ids where label='homework_b'),'completed');
        raise exception 'Unassigned teacher completion allowed';
    exception when insufficient_privilege then null; end;
end $$;
reset role;

select set_config('request.jwt.claim.sub', (select id::text from homework_verify_ids where label='student_a'), true);
set local role authenticated;
do $$ begin
    perform public.growth_api_set_homework_status((select id from homework_verify_ids where label='homework_a'),'completed');
    if (select count(*) from public.homework_completions where homework_ref=(select id from homework_verify_ids where label='homework_a')) <> 1 then
        raise exception 'Recompletion did not produce exactly one receipt';
    end if;
end $$;
reset role;

-- Revoke the profile approval, then the active student state, then teacher assignment.
update public.profiles set approval_status='pending' where id=(select id from homework_verify_ids where label='student_a');
set local role authenticated;
do $$ begin
    if exists(select 1 from public.student_homework where id=(select id from homework_verify_ids where label='homework_a')) then
        raise exception 'Unapproved student read allowed';
    end if;
    begin perform public.growth_api_set_homework_status((select id from homework_verify_ids where label='homework_a'),'completed');
        raise exception 'Unapproved student completion allowed';
    exception when insufficient_privilege then null; end;
end $$;
reset role;
update public.profiles set approval_status='approved' where id=(select id from homework_verify_ids where label='student_a');
update public.students set status='deactivated' where id=(select id from homework_verify_ids where label='student_a_id');
set local role authenticated;
do $$ begin
    if exists(select 1 from public.student_homework where id=(select id from homework_verify_ids where label='homework_a')) then
        raise exception 'Deactivated student read allowed';
    end if;
    begin perform public.growth_api_set_homework_status((select id from homework_verify_ids where label='homework_a'),'completed');
        raise exception 'Deactivated student completion allowed';
    exception when insufficient_privilege then null; end;
end $$;
reset role;
update public.students set status='active' where id=(select id from homework_verify_ids where label='student_a_id');
update public.teacher_student_assignments set status='inactive'
where teacher_id=(select id from homework_verify_ids where label='teacher')
  and student_id=(select id from homework_verify_ids where label='student_a_id');
select set_config('request.jwt.claim.sub', (select id::text from homework_verify_ids where label='teacher'), true);
set local role authenticated;
do $$ begin
    if exists(select 1 from public.student_homework where id=(select id from homework_verify_ids where label='homework_a')) then
        raise exception 'Inactive teacher assignment read allowed';
    end if;
    begin perform public.growth_api_set_homework_status((select id from homework_verify_ids where label='homework_a'),'pending');
        raise exception 'Inactive teacher assignment write allowed';
    exception when insufficient_privilege then null; end;
end $$;
reset role;

select set_config('request.jwt.claim.sub', (select id::text from homework_verify_ids where label='admin'), true);
set local role authenticated;
do $$ declare v_result jsonb; begin
    v_result := public.growth_api_set_homework_status((select id from homework_verify_ids where label='homework_b'),'completed');
    if v_result->>'status' <> 'completed' then raise exception 'Administrator completion failed'; end if;
    begin perform public.growth_api_set_homework_status((select id from homework_verify_ids where label='student_a_id'),'completed');
        raise exception 'Missing homework was reported as success';
    exception when insufficient_privilege then null; end;
end $$;
reset role;

select set_config('request.jwt.claim.sub','',true);
set local role anon;
do $$ begin
    begin perform 1 from public.student_homework; raise exception 'Anonymous homework read allowed';
    exception when insufficient_privilege then null; end;
    begin perform 1 from public.homework_completions; raise exception 'Anonymous receipt read allowed';
    exception when insufficient_privilege then null; end;
    begin perform public.growth_api_set_homework_status(null,'completed'); raise exception 'Anonymous RPC allowed';
    exception when insufficient_privilege then null; end;
end $$;
reset role;
-- Emit PASS before rollback: an aborted transaction must not print a false PASS.
select 'PASS: canonical homework ownership; role/approval/assignment isolation; direct mutation blocked; idempotent completion and reopen receipts; all fake changes will now roll back' as verification_result;
rollback;
