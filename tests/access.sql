-- Run from a fresh SQLcl session on the local REST Workshop test schema.
-- This block never calls ROTATE_CLIENT_SECRET (it commits in ORDS 26.3.2).
-- The temporary GET definition is rolled back before leaving this session.
whenever sqlerror exit failure rollback
set define off serveroutput on size unlimited sqlblanklines on
declare
  k varchar2(64) := 'rw.access.'||lower(rawtohex(sys_guid()));
  m number; h number; t number; r number; p number; a number; c number; n number;
  u varchar2(4000); rev varchar2(512); old_rev varchar2(512); tmp number;
  d json_object_t := json_object_t();
  procedure ok(b boolean, label varchar2) is
  begin
    if b then dbms_output.put_line('PASS '||label);
    else raise_application_error(-20500,'Failed: '||label); end if;
  end;
  function stamp(kind varchar2,id number) return varchar2 is
  begin return rest_workshop_access.revision(kind,id); end;
  procedure bad_save(label varchar2) is
  begin
    rest_workshop_access.save_client(d.to_string,tmp);
    ok(false,label);
  exception when others then ok(sqlcode=-20811,label); end;
  procedure bad_par(seconds number, label varchar2) is
  begin
    rest_workshop_access.generate_par(h,rev,seconds,u,tmp);
    ok(false,label);
  exception when others then ok(sqlcode=-20811,label); end;
begin
  if user<>'APEXREST_262_TEST' or sys_context('USERENV','CON_NAME')<>'FREEPDB1'
    or upper(sys_context('USERENV','DB_UNIQUE_NAME'))<>'FREE' then
    raise_application_error(-20599,'Use only the local REST Workshop TEST schema.');
  end if;
  savepoint access_checks;
  ords.define_module(k,'/'||k||'/',p_status=>'NOT_PUBLISHED');
  ords.define_template(k,'greet/:name');
  ords.define_handler(k,'greet/:name','GET','json/item','select :name greeting from dual');
  select mo.id,te.id,ha.id into m,t,h from user_ords_modules mo join user_ords_templates te
    on te.module_id=mo.id join user_ords_handlers ha on ha.template_id=te.id where mo.name=k;
  rest_workshop_api.save_role(null,null,k||'.role');
  select id into r from user_ords_roles where name=k||'.role';
  rest_workshop_api.save_privilege(null,null,k||'.priv','Test',null,null,to_char(r),to_char(m),null);
  select id into p from user_ords_privileges where name=k||'.priv';

  rev:=stamp('HANDLER',h);
  bad_par(60,'unpublished handler rejected');
  ords.publish_module(k,'PUBLISHED');
  bad_par(60,'stale route rejected');
  rev:=stamp('HANDLER',h);
  bad_par(0,'zero duration rejected');
  bad_par(1.5,'fractional duration rejected');
  bad_par(2147483648,'oversized duration rejected');
  rest_workshop_access.generate_par(h,rev,600,u,a);
  ok(instr(u,'/_/par/')>0 and instr(u,'/greet/:name')>0,'handler URL preserves placeholder');
  select ords_par.par_expiration_by_alias(alias) into n from user_ords_par where id=a and handler_id=h;
  ok(n between 1 and 600,'ORDS expiry in seconds');
  begin
    rest_workshop_access.revoke_par(a,'wrong');
    ok(false,'wrong PAR revision');
  exception when others then ok(sqlcode=-20811,'wrong PAR revision rejected'); end;
  begin
    rest_workshop_api.remove_entry('HANDLER',h,rest_workshop_api.revision('HANDLER',h));
    ok(false,'handler deletion');
  exception when others then ok(sqlcode=-20001,'handler protected while PAR exists'); end;
  rest_workshop_access.revoke_par(a,stamp('PAR',a));
  select count(*) into n from user_ords_par where id=a;
  ok(n=0,'PAR revoked by schema-local ID');
  rest_workshop_access.generate_par(h,rev,1,u,a);
  dbms_session.sleep(2);
  select ords_par.par_expiration_by_alias(alias) into n from user_ords_par where id=a;
  ok(n<=0,'expired link reports no remaining time');
  rest_workshop_access.revoke_par(a,stamp('PAR',a));

  d.put('name',k);
  d.put('email','tester@example.invalid');
  d.put('description','Round trip ✓');
  d.put('flow','client_credentials');
  d.put('auth','CLIENT_SECRET_BASIC');
  d.put('tokenDuration','720');
  d.put('roles',json_array_t('["'||r||'"]'));
  d.put('privileges',json_array_t('["'||p||'"]'));
  rest_workshop_access.save_client(d.to_string,c);
  select count(*) into n from user_ords_clients where id=c and token_duration=720
    and description='Round trip ✓' and client_id is not null and auth_flow='CLIENT_CRED'
    and client_secret_issued_on is null;
  ok(n=1,'confidential client created without a secret');
  select count(*) into n from user_ords_client_roles where client_id=c and role_id=r;
  ok(n=1,'direct client role granted');
  select count(*) into n from user_ords_client_privileges where client_priv_client_id=c and priv_id=p;
  ok(n=1,'client privilege set');
  bad_save('duplicate client rejected');
  old_rev:=stamp('CLIENT',c);
  d.put('id',to_char(c));
  d.put('rev',old_rev);
  d.put('roles',json_array_t('["99999999999999999999999"]'));
  bad_save('unknown role rejected');
  ok(stamp('CLIENT',c)=old_rev,'failed edit preserved configuration');
  d.put('roles',json_array_t('[]'));
  d.put('privileges',json_array_t('[]'));
  d.put('name',k||'.v2');
  d.put('tokenDuration','-1');
  bad_save('negative duration rejected');
  d.put('tokenDuration','300');
  rest_workshop_access.save_client(d.to_string,c);
  select count(*) into n from user_ords_clients where id=c and name=k||'.v2' and token_duration=300;
  ok(n=1,'rename and update in place');
  select (select count(*) from user_ords_client_roles where client_id=c)+
    (select count(*) from user_ords_client_privileges where client_priv_client_id=c) into n from dual;
  ok(n=0,'roles and privileges removed');
  bad_save('stale client update rejected');
  begin
    rest_workshop_access.delete_client(c,old_rev); ok(false,'stale delete');
  exception when others then ok(sqlcode=-20811,'stale client delete rejected'); end;
  rest_workshop_access.delete_client(c,stamp('CLIENT',c));
  select count(*) into n from user_ords_clients where id=c;
  ok(n=0,'client deleted');
  d.remove('id'); d.remove('rev');
  d.put('name',k||'.public'); d.put('auth','NONE');
  bad_save('secretless client credentials rejected');
  d.put('flow','authorization_code');
  d.put('redirect','http://example.invalid/bad');
  bad_save('unsafe redirect rejected');
  d.put('redirect','https://example.invalid/callback');
  d.put('origins','https://example.invalid');
  rest_workshop_access.save_client(d.to_string,c);
  select count(*) into n from user_ords_clients where id=c and auth_flow='AUTH_CODE'
    and token_endpoint_auth_method='NONE' and redirect_uri='https://example.invalid/callback';
  ok(n=1,'public PKCE client registered');
  begin
    rest_workshop_access.issue_secret(c,stamp('CLIENT',c),u); ok(false,'public client secret');
  exception when others then ok(sqlcode=-20811,'secret issuance refused for public client'); end;
  rollback to access_checks;
  select (select count(*) from user_ords_clients where name like k||'%')+
    (select count(*) from user_ords_modules where name=k) into n from dual;
  ok(n=0,'rollback left no test definitions');
end;
/
rollback;
