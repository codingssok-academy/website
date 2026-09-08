-- Fresh-test only. No existing rows modified; all fake records rolled back.
begin;
create temporary table answer_verify_ids(label text primary key, id uuid) on commit drop;
insert into answer_verify_ids values ('a',extensions.gen_random_uuid()),('b',extensions.gen_random_uuid());
grant select on answer_verify_ids to authenticated;
insert into auth.users(id,instance_id,aud,role,email,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select id,extensions.gen_random_uuid(),'authenticated','authenticated','answer-test-'||id||'@invalid.local',
    '{"role":"student"}'::jsonb,'{"name":"Fake Answer Test"}'::jsonb,now(),now() from answer_verify_ids;
insert into public.students(id,auth_user_id,name,status)
select extensions.gen_random_uuid(),id,'Fake Answer '||label,'active' from answer_verify_ids;
select set_config('request.jwt.claim.sub',(select id::text from answer_verify_ids where label='a'),true);
set local role authenticated;
insert into public.student_answers(user_id,page_path,field_index,answer_text,updated_at)
values(auth.uid(),'/fake-answer-test',0,'draft',now());
insert into public.student_answers(user_id,page_path,field_index,answer_text,updated_at)
values(auth.uid(),'/fake-answer-test',0,'',now()) on conflict(user_id,page_path,field_index)
do update set user_id=excluded.user_id,page_path=excluded.page_path,field_index=excluded.field_index,
    answer_text=excluded.answer_text,updated_at=excluded.updated_at;
do $$ begin
 if (select count(*) from public.student_answers where page_path='/fake-answer-test' and answer_text='')<>1 then raise exception 'Own empty answer failed'; end if;
 begin
  insert into public.student_answers(user_id,page_path,field_index,answer_text) values((select id from answer_verify_ids where label='b'),'/fake-cross',0,'bad');
  raise exception 'Cross insert allowed';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
select set_config('request.jwt.claim.sub',(select id::text from answer_verify_ids where label='b'),true);
set local role authenticated;
do $$ declare touched integer; begin
 if exists(select 1 from public.student_answers where page_path='/fake-answer-test') then raise exception 'Cross read allowed'; end if;
 update public.student_answers set answer_text='bad' where page_path='/fake-answer-test';
 get diagnostics touched=row_count;
 if touched<>0 then raise exception 'Cross update allowed'; end if;
end $$;
reset role;
set local role anon;
do $$ begin
 begin perform 1 from public.student_answers limit 1; raise exception 'Anonymous read allowed';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;
select 'PASS: own answer/empty upsert; cross-student read/insert/update blocked; anonymous blocked; fake transaction rolled back' as verification_result;
