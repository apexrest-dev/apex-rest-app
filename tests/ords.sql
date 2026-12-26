-- Run as the parsing schema in an isolated REST-enabled TEST environment.
-- Only touches unique test definitions. The savepoint proves no implicit commit.
whenever sqlerror exit failure rollback
set define off serveroutput on size unlimited
declare
  m number;
  t number;
  h number;
  h2 number;
  p number;
  priv number;
  rol number;
  n number;
  copy_id number;
  old_rev varchar2(256);
  src clob;
  doc clob;
  export_sql clob;
  key_name varchar2(60) := 'rw.test.'||lower(rawtohex(sys_guid()));
  base_path varchar2(80) := '/'||key_name||'/';
  procedure check_that(ok boolean, what varchar2) is
  begin
    if ok then dbms_output.put_line('PASS '||what);
    else raise_application_error(-20500, 'Failed: '||what); end if;
  end;
  function rev(kind varchar2, id number) return varchar2 is
  begin return rest_workshop_api.revision(kind,id); end;
  procedure find_children is
  begin
    select id into t from user_ords_templates where module_id=m;
    select id into h from user_ords_handlers where template_id=t and method='GET';
    select id into h2 from user_ords_handlers where template_id=t and method='POST';
    select id into p from user_ords_parameters where handler_id=h and name='X-Entity';
  end;
begin
  savepoint workshop_test;
  rest_workshop_api.save_module(m,null,key_name,base_path,25,'NOT_PUBLISHED','https://example.test','test');
  rest_workshop_api.save_template(t,null,m,'items/:id',1,'HASH',null,'item');
  src := to_clob('select :id id from dual /* ') || rpad('a',28000,'a') || rpad('b',9000,'b') || ' Україна */';
  rest_workshop_api.save_handler(h,null,t,'GET','json/item',src,15,null,null,'long source');
  rest_workshop_api.save_handler(h2,null,t,'POST','plsql/block','begin null; end;',null,'application/json',null,null);
  rest_workshop_api.save_parameter(null,null,h,'X-Entity','entity','HEADER','STRING','IN','header');
  rest_workshop_api.save_parameter(null,null,h,'X-Other','other','HEADER','STRING','IN',null);
  find_children;
  old_rev := rev('MODULE',m);
  rest_workshop_api.save_parameter(p,rev('PARAMETER',p),h,'X-Entity','entity2','HEADER','STRING','IN',null);
  begin
    rest_workshop_api.save_module(m,old_rev,key_name,base_path,3,'NOT_PUBLISHED',null,null);
    check_that(false,'stale parent rejected');
  exception when others then
    check_that(sqlcode=-20001 and instr(sqlerrm,'definition changed')>0,'stale parent rejected');
  end;
  begin
    rest_workshop_api.save_handler(copy_id,null,t,'GET','json/item',src,15,null,null,null);
    check_that(false,'duplicate HTTP method rejected');
  exception when others then
    check_that(sqlcode=-20001 and instr(sqlerrm,'already has a handler')>0,'duplicate HTTP method rejected');
  end;
  rest_workshop_api.save_role(null,null,key_name);
  select id into rol from user_ords_roles where name=key_name;
  rest_workshop_api.save_privilege(null,null,key_name,'Test','Description',null,to_char(rol),to_char(m),base_path||'*');
  select id into priv from user_ords_privileges where name=key_name;
  rest_workshop_api.save_handler(h,rev('HANDLER',h),t,'GET','json/item',src,12,null,null,'edited');
  find_children;
  rest_workshop_api.save_template(t,rev('TEMPLATE',t),m,'items/:key',2,'NONE',null,'renamed');
  find_children;
  rest_workshop_api.save_module(m,rev('MODULE',m),key_name||'.v2',base_path,50,'NOT_PUBLISHED','https://example.test','changed');
  find_children;
  select count(*) into n from user_ords_handlers where id=h and dbms_lob.compare(source,src)=0;
  check_that(n=1,'CLOB over 32 KB survives three nested edits');
  select count(*) into n from user_ords_parameters where handler_id=h and bind_variable_name='entity2';
  check_that(n=1,'parameter binding survives ancestor edits');
  select count(*) into n from user_ords_privilege_modules where module_id=m and privilege_id=priv;
  check_that(n=1,'module privilege survives redefinition');
  select count(*) into n from user_ords_modules where id=m and origins_allowed='https://example.test';
  check_that(n=1,'CORS origins survive redefinition');
  rest_workshop_api.save_role(rol,rev('ROLE',rol),key_name||'.editor');
  rest_workshop_api.save_privilege(priv,rev('PRIVILEGE',priv),key_name||'.access','Edit',null,null,
    to_char(rol),to_char(m),base_path||'items/*'||chr(10)||base_path||'detail/*');
  select id into priv from user_ords_privileges where name=key_name||'.access';
  select count(*) into n from user_ords_privilege_mappings where privilege_id=priv;
  check_that(n=2,'privilege patterns and renaming');
  begin
    rest_workshop_api.remove_entry('ROLE',rol,rev('ROLE',rol));
    check_that(false,'assigned role protected');
  exception when others then
    check_that(sqlcode=-20001 and instr(sqlerrm,'privileges first')>0,'assigned role protected');
  end;
  doc := rest_workshop_api.export_module_json(m);
  begin
    rest_workshop_api.import_module(doc,copy_id);
    check_that(false,'duplicate import rejected');
  exception when others then
    check_that(sqlcode=-20001 and instr(sqlerrm,'already uses')>0,'duplicate import rejected');
  end;
  begin
    rest_workshop_api.import_module(to_clob('begin null; end;'),copy_id);
    check_that(false,'non-JSON input rejected');
  exception when others then
    check_that(sqlcode=-20001,'non-JSON input rejected');
  end;
  export_sql := ords_export.export_module(key_name||'.v2',false,true,false,true);
  check_that(dbms_lob.instr(export_sql,'ORDS.DEFINE_HANDLER')>0,'native ORDS SQL export');
  rest_workshop_api.remove_entry('PRIVILEGE',priv,rev('PRIVILEGE',priv));
  rest_workshop_api.remove_entry('ROLE',rol,rev('ROLE',rol));
  rest_workshop_api.remove_entry('PARAMETER',p,rev('PARAMETER',p));
  select count(*) into n from user_ords_parameters where handler_id=h and name='X-Other';
  check_that(n=1,'deleting a parameter preserves siblings');
  rest_workshop_api.remove_entry('HANDLER',h2,rev('HANDLER',h2));
  rest_workshop_api.remove_entry('TEMPLATE',t,rev('TEMPLATE',t));
  rest_workshop_api.remove_entry('MODULE',m,rev('MODULE',m));
  rest_workshop_api.import_module(doc,copy_id);
  select count(*) into n from user_ords_modules where id=copy_id and status='NOT_PUBLISHED';
  check_that(n=1 and dbms_lob.compare(rest_workshop_api.export_module_json(copy_id),doc)=0,
             'complete unpublished JSON round trip');
  export_sql := ords_export.export_module(key_name||'.v2',false,false,false,true);
  rest_workshop_api.remove_entry('MODULE',copy_id,rev('MODULE',copy_id));
  begin
    rest_workshop_import.read_sql(export_sql||chr(10)||'select 1 from dual;',copy_id);
    check_that(false,'extra SQL rejected');
  exception when others then
    check_that(sqlcode=-20001 and instr(sqlerrm,'Unexpected input')>0,'extra SQL rejected');
  end;
  select count(*) into n from user_ords_modules where name=key_name||'.v2';
  check_that(n=0,'late import failure leaves no partial module');
  rest_workshop_import.read_sql(export_sql,copy_id);
  check_that(dbms_lob.compare(rest_workshop_api.export_module_json(copy_id),doc)=0,
             'ORDS SQL round trip including split strings and quotes');
  rollback to workshop_test;
  select count(*) into n from user_ords_modules where name like key_name||'%';
  check_that(n=0,'all test definitions rolled back');
exception when others then
  rollback to workshop_test;
  raise;
end;
/
rollback;
