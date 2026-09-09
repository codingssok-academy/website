begin;
create temporary table approval_ids(label text primary key, id uuid) on commit drop;
insert into approval_ids select label, extensions.gen_random_uuid() from unnest(array['admin','teacher','approve','reject']) label;
grant select on approval_ids to authenticated;
insert into auth.users(id,instance_id,aud,role,email,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select id,extensions.gen_random_uuid(),'authenticated','authenticated','approval-'||id||'@invalid.local',
'{}'::jsonb,'{"name":"Fake Approval Test"}'::jsonb,now(),now() from approval_ids;
update public.profiles p set role=case when i.label in ('admin','teacher') then i.label else 'student' end,
approval_status=case when i.label in ('admin','teacher') then 'approved' else 'pending' end
from approval_ids i where p.id=i.id;
insert into public.students(auth_user_id,name,status)
select id,'Fake Approval Student','pending' from approval_ids where label in ('approve','reject');
select set_config('request.jwt.claim.sub',(select id::text from approval_ids where label='teacher'),true);
set local role authenticated;
do $$ begin
 begin perform public.growth_api_signup_requests(); raise exception 'Teacher list allowed'; exception when insufficient_privilege then null; end;
 begin perform public.growth_api_decide_signup((select id from approval_ids where label='approve'),'approve'); raise exception 'Teacher approval allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select set_config('request.jwt.claim.sub',(select id::text from approval_ids where label='admin'),true);
set local role authenticated;
do $$ begin
 if not exists(select 1 from jsonb_array_elements(public.growth_api_signup_requests()) item where item->>'id'=(select id::text from approval_ids where label='approve')) then raise exception 'Pending listing failed'; end if;
 perform public.growth_api_decide_signup((select id from approval_ids where label='approve'),'approve');
 perform public.growth_api_decide_signup((select id from approval_ids where label='reject'),'reject');
 begin perform public.growth_api_decide_signup((select id from approval_ids where label='approve'),'approve'); raise exception 'Duplicate allowed'; exception when invalid_parameter_value then null; end;
 begin perform public.growth_api_decide_signup((select id from approval_ids where label='teacher'),'approve'); raise exception 'Teacher target allowed'; exception when invalid_parameter_value then null; end;
end $$;
reset role;
do $$ begin
 if not exists(select 1 from public.profiles p join public.students s on s.auth_user_id=p.id where p.id=(select id from approval_ids where label='approve') and p.approval_status='approved' and s.status='active') then raise exception 'Approval states differ'; end if;
 if not exists(select 1 from public.profiles p join public.students s on s.auth_user_id=p.id where p.id=(select id from approval_ids where label='reject') and p.approval_status='rejected' and s.status='deactivated') then raise exception 'Rejection states differ'; end if;
end $$;
select set_config('request.jwt.claim.sub',(select id::text from approval_ids where label='approve'),true);
set local role authenticated;
do $$ begin
 begin perform public.growth_api_signup_requests(); raise exception 'Student list allowed'; exception when insufficient_privilege then null; end;
 begin perform public.growth_api_decide_signup((select id from approval_ids where label='reject'),'approve'); raise exception 'Student approval allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$ begin
 begin perform public.growth_api_signup_requests(); raise exception 'Anonymous list allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;
select 'PASS: approval/rejection states; teacher/student/anonymous isolation; duplicate and nonstudent rejection; rolled back' as verification_result;
