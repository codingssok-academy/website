-- TEST DATABASE ONLY. Requires 019. Fake data only; always rolled back.
begin;
create temporary table display_verify_ids(label text primary key, id uuid not null) on commit drop;
insert into display_verify_ids select label, extensions.gen_random_uuid()
from unnest(array['admin','teacher','parent','pending_admin','student','old_student']) label;
grant select on display_verify_ids to anon, authenticated, service_role;
insert into auth.users(id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id, extensions.gen_random_uuid(), 'authenticated', 'authenticated',
       'display-verify-' || id || '@invalid.local', '{}'::jsonb,
       '{"name":"Fake Display Account"}'::jsonb, now(), now()
from display_verify_ids where label in ('admin','teacher','parent','pending_admin');
update public.profiles p set role = case when i.label='pending_admin' then 'admin' else i.label end,
    approval_status = case when i.label='pending_admin' then 'pending' else 'approved' end
from display_verify_ids i where p.id=i.id;
insert into public.students(id, name, status)
select id, 'Fake Display Student', 'active' from display_verify_ids where label in ('student','old_student');
-- Simulate an old hash-only code. No attempt is made to recover it.
insert into private.student_access_credentials(student_id,purpose,secret_hash)
values ((select id from display_verify_ids where label='old_student'), 'parent_access',
        extensions.crypt('13579',extensions.gen_salt('bf',10)));

set local role anon;
select set_config('request.jwt.claim.role','anon',true);
do $$ begin
    begin
        perform public.codingssok_admin_list_parent_code_display((select id from display_verify_ids where label='admin'));
        raise exception 'Anonymous RPC allowed';
    exception when insufficient_privilege then null; end;
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.role','authenticated',true);
do $$ begin
    begin
        perform public.codingssok_admin_list_parent_code_display((select id from display_verify_ids where label='admin'));
        raise exception 'Client RPC allowed';
    exception when insufficient_privilege then null; end;
    begin
        perform secret from private.parent_code_display_key;
        raise exception 'Client key access allowed';
    exception when insufficient_privilege then null; end;
end $$;
reset role;

set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
do $$ declare s uuid; a uuid; n integer; v text; begin
    select id into s from display_verify_ids where label='student';
    select id into a from display_verify_ids where label='admin';
    perform public.codingssok_issue_student_access_code(s,'parent_access','01234');
    perform public.codingssok_issue_student_access_code(s,'student_login','2468');
    select code into v from public.codingssok_admin_list_parent_code_display(a) where student_id=s;
    if v is distinct from '01234' then raise exception 'Display roundtrip failed'; end if;
    if not exists (select 1 from public.codingssok_verify_student_access_code('Fake Display Student','student_login','2468') where student_id=s) then
        raise exception 'Student password authentication changed';
    end if;
    if not exists (select 1 from public.codingssok_verify_student_access_code('Fake Display Student','parent_access','01234') where student_id=s) then
        raise exception 'Parent authentication changed';
    end if;
    select count(*) into n from public.codingssok_admin_list_parent_code_display(a)
    where student_id=(select id from display_verify_ids where label='old_student');
    if n <> 0 then raise exception 'Old hash-only code unexpectedly displayed'; end if;
    if exists (select 1 from display_verify_ids i cross join lateral
               public.codingssok_admin_list_parent_code_display(i.id) d
               where i.label in ('teacher','parent','pending_admin','student')) then
        raise exception 'Non-approved-admin display allowed';
    end if;
    begin
        perform secret from private.parent_code_display_key;
        raise exception 'Service direct key access allowed';
    exception when insufficient_privilege then null; end;
    perform public.codingssok_issue_student_access_code(s,'parent_access','56789');
    select code into v from public.codingssok_admin_list_parent_code_display(a) where student_id=s;
    if v is distinct from '56789' then raise exception 'Reissue display failed'; end if;
    perform public.codingssok_revoke_student_access_code(s,'parent_access');
    if exists (select 1 from public.codingssok_admin_list_parent_code_display(a) where student_id=s) then
        raise exception 'Revoked code displayed';
    end if;
end $$;
reset role;
do $$ begin
    if exists (select 1 from private.parent_code_display where student_id=(select id from display_verify_ids where label='student')) then
        raise exception 'Revoked ciphertext remains';
    end if;
end $$;

set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
select public.codingssok_issue_student_access_code((select id from display_verify_ids where label='student'),'parent_access','01234');
reset role;
-- A change through another credential-writing path must never show a stale copy.
update public.students set status='deactivated'
where id=(select id from display_verify_ids where label='student');
set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
do $$ begin
    if exists (select 1 from public.codingssok_admin_list_parent_code_display((select id from display_verify_ids where label='admin'))
               where student_id=(select id from display_verify_ids where label='student')) then
        raise exception 'Deactivated student code displayed';
    end if;
end $$;
reset role;
update public.students set status='active'
where id=(select id from display_verify_ids where label='student');
update private.student_access_credentials set secret_hash=extensions.crypt('99999',extensions.gen_salt('bf',10))
where student_id=(select id from display_verify_ids where label='student') and purpose='parent_access';
set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
do $$ begin
    if exists (select 1 from public.codingssok_admin_list_parent_code_display((select id from display_verify_ids where label='admin'))
               where student_id=(select id from display_verify_ids where label='student')) then
        raise exception 'Stale code displayed';
    end if;
end $$;
reset role;
rollback;
select 'PASS: parent display checks passed; fake data rolled back.' as verification_result;
