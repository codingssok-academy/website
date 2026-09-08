-- Metadata/RLS verification only; actual file upload/download requires separate UI test.
begin;
create temporary table material_verify_ids(label text primary key,id uuid) on commit drop;
insert into material_verify_ids values('admin',extensions.gen_random_uuid()),('student',extensions.gen_random_uuid());
grant select on material_verify_ids to authenticated;
insert into auth.users(id,instance_id,aud,role,email,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select id,extensions.gen_random_uuid(),'authenticated','authenticated','material-test-'||id||'@invalid.local',
 jsonb_build_object('role',label),'{"name":"Fake Material Test"}'::jsonb,now(),now() from material_verify_ids;
insert into public.students(id,auth_user_id,name,status)
select extensions.gen_random_uuid(),id,'Fake Material Student','active' from material_verify_ids where label='student';
select set_config('request.jwt.claim.sub',(select id::text from material_verify_ids where label='admin'),true);
set local role authenticated;
insert into public.unit_materials(course_id,unit_id,teacher_message,uploaded_by)
values('fake-material-verification','one','Fake shared lesson',auth.uid());
reset role;
select set_config('request.jwt.claim.sub',(select id::text from material_verify_ids where label='student'),true);
set local role authenticated;
do $$ declare touched integer; begin
 if (select count(*) from public.unit_materials where course_id='fake-material-verification')<>1 then raise exception 'Active student read failed'; end if;
 begin insert into public.unit_materials(course_id,unit_id,uploaded_by) values('fake-student-write','one',auth.uid()); raise exception 'Student insert allowed';
 exception when insufficient_privilege then null; end;
 update public.unit_materials set teacher_message='bad' where course_id='fake-material-verification'; get diagnostics touched=row_count;
 if touched<>0 then raise exception 'Student update allowed'; end if;
end $$;
reset role;
set local role anon;
do $$ begin begin perform 1 from public.unit_materials limit 1; raise exception 'Anonymous read allowed'; exception when insufficient_privilege then null; end; end $$;
reset role;
do $$ begin
 if not exists(select 1 from storage.buckets where id='growth-course-materials' and public=false and file_size_limit=10485760) then raise exception 'Private bucket configuration failed'; end if;
end $$;
rollback;
select 'PASS: staff metadata write; active student read; student write and anonymous read blocked; private bucket; fake transaction rolled back' as verification_result;
