-- Fake transaction only; no existing student data changed.
begin;
create temporary table submission_verify_ids(label text primary key,id uuid) on commit drop;
insert into submission_verify_ids values('a',extensions.gen_random_uuid()),('b',extensions.gen_random_uuid());
grant select on submission_verify_ids to authenticated;
insert into auth.users(id,instance_id,aud,role,email,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select id,extensions.gen_random_uuid(),'authenticated','authenticated','submission-test-'||id||'@invalid.local',
    '{"role":"student"}'::jsonb,'{"name":"Fake Submission Test"}'::jsonb,now(),now() from submission_verify_ids;
insert into public.students(id,auth_user_id,name,status)
select extensions.gen_random_uuid(),id,'Fake Submission '||label,'active' from submission_verify_ids;
select set_config('request.jwt.claim.sub',(select id::text from submission_verify_ids where label='a'),true);
set local role authenticated;
insert into public.code_submissions(user_id,language,code,output,status) values(auth.uid(),'python','print(1)','1','success');
insert into public.code_submissions(user_id,language,code,stdout,problem_id,result,score)
values(auth.uid(),'python','print(2)','2','fake-bank','정답',100);
do $$ begin
 if (select count(*) from public.code_submissions where user_id=auth.uid() and status='success')<>2 then raise exception 'Payload compatibility failed'; end if;
 begin
  insert into public.code_submissions(user_id,language,code) values((select id from submission_verify_ids where label='b'),'python','bad');
  raise exception 'Cross insert allowed';
 exception when insufficient_privilege then null; end;
 begin update public.code_submissions set code='bad' where user_id=auth.uid(); raise exception 'Update allowed';
 exception when insufficient_privilege then null; end;
 begin delete from public.code_submissions where user_id=auth.uid(); raise exception 'Delete allowed';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
select set_config('request.jwt.claim.sub',(select id::text from submission_verify_ids where label='b'),true);
set local role authenticated;
do $$ begin
 if exists(select 1 from public.code_submissions where user_id=(select id from submission_verify_ids where label='a')) then raise exception 'Cross read allowed'; end if;
end $$;
reset role;
set local role anon;
do $$ begin
 begin perform 1 from public.code_submissions limit 1; raise exception 'Anonymous read allowed';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;
select 'PASS: execution/bank payloads; cross read/insert blocked; update/delete/anonymous blocked; fake transaction rolled back' as verification_result;
