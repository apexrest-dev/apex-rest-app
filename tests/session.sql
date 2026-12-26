-- Manual integration check for the reference TEST workspace only.
-- Runs trusted processes already installed in app 10001, with no browser login.
set serveroutput on size unlimited
whenever sqlerror exit failure rollback
declare
  l_user varchar2(255);
  l_code varchar2(32767);
  l_id number;
  l_text clob;
  l_name varchar2(80) := 'rw.session.'||lower(rawtohex(sys_guid()));
  l_role number;
  l_priv number;
  procedure run_query(label varchar2,src varchar2) is
    ctx apex_exec.t_context;
    cnt number:=0;
  begin
    ctx:=apex_exec.open_query_context(p_location=>apex_exec.c_location_local_db,p_sql_query=>src,p_auto_bind_items=>true,p_max_rows=>50);
    while apex_exec.next_row(ctx) loop cnt:=cnt+1; end loop;
    apex_exec.close(ctx);
    dbms_output.put_line('PASS '||label||' ('||cnt||' rows)');
    if label='Navigation Menu' and cnt<11 then raise_application_error(-20504,'Missing hierarchy'); end if;
  exception when others then
    apex_exec.close(ctx);
    dbms_output.put_line('FAIL '||label);
    raise;
  end;
  procedure set_item(k varchar2,s varchar2) is
  begin apex_util.set_session_state(k,s,p_commit=>false); end;
  procedure run_proc(n number, proc varchar2) is
  begin
    select process_source into l_code from apex_application_page_proc where application_id=10001 and page_id=n and process_name=proc;
    apex_exec.execute_plsql(p_plsql_code=>l_code);
    dbms_output.put_line('PASS '||n||' '||proc);
  end;
begin
  if sys_context('USERENV','DB_UNIQUE_NAME')<>'FREE' or user<>'APEXREST_262_TEST'
     or upper(sys_context('USERENV','CON_NAME'))<>'FREEPDB1' then
    raise_application_error(-20504,'Expected the reference TEST connection');
  end if;
  select count(*) into l_id from apex_applications
    where application_id=10001 and owner=user and workspace=user and alias='REST-WORKSHOP';
  if l_id<>1 then raise_application_error(-20504,'Expected REST Workshop 10001'); end if;
  select user_name into l_user from apex_workspace_apex_users where is_admin='Yes'
    and account_locked='No' and workspace_name='APEXREST_262_TEST' fetch first 1 row only;
  apex_session.create_session(p_app_id=>10001,p_page_id=>140,p_username=>l_user);
  if apex_authorization.is_authorized('Administration Rights') then
    dbms_output.put_line('PASS workspace administrator');
  else raise_application_error(-20504,'Admin expected');
  end if;
  savepoint sess;
  run_proc(100,'identify-schema');
  dbms_output.put_line(v('P100_VERSION')||' schema '||v('P100_SCHEMA'));
  run_proc(105,'load-settings');
  run_proc(120,'load-definition');
  set_item('P120_NAME',l_name);
  set_item('P120_PATH','/'||l_name||'/');
  run_proc(120,'save-definition');
  l_id:=nv('P120_ID');
  if l_id is null then raise_application_error(-20504,'Module ID missing'); end if;
  run_proc(120,'load-definition');
  set_item('P130_MODULE',to_char(l_id));
  run_proc(130,'load-definition');
  set_item('P130_PATTERN','hello/:id');
  run_proc(130,'save-definition');
  run_proc(130,'load-definition');
  set_item('P140_TEMPLATE',v('P130_ID'));
  run_proc(140,'load-definition');
  apex_exec.execute_plsql(p_plsql_code=>q'[begin :P140_SOURCE:=to_clob('select :id id from dual /* ')||rpad('a',24000,'a')||rpad('b',19000,'b')||'*/'; end;]');
  run_proc(140,'save-definition');
  run_proc(140,'load-definition');
  l_text:=apex_session_state.get_clob('P140_SOURCE');
  dbms_output.put_line('CLOB size '||dbms_lob.getlength(l_text));
  if nvl(dbms_lob.getlength(l_text),0)<43000 then raise_application_error(-20504,'Unexpected CLOB size'); end if;
  set_item('P145_HANDLER',v('P140_ID'));
  run_proc(145,'load-definition');
  set_item('P145_NAME','X-Session');
  set_item('P145_BIND','x_session');
  run_proc(145,'save-definition');
  run_proc(120,'load-definition');
  run_proc(180,'load-definition');
  set_item('P180_NAME',l_name);
  run_proc(180,'save-definition');
  select id into l_role from user_ords_roles where name=l_name;
  set_item('P180_ID',to_char(l_role));
  run_proc(180,'load-definition');
  run_proc(160,'load-definition');
  set_item('P160_NAME',l_name);
  set_item('P160_ROLES',to_char(l_role));
  set_item('P160_MODULES',to_char(l_id));
  set_item('P160_PATTERNS','/'||l_name||'/other/*');
  run_proc(160,'save-definition');
  select id into l_priv from user_ords_privileges where name=l_name;
  set_item('P160_ID',to_char(l_priv));
  run_proc(160,'load-definition');
  if nvl(v('P160_ROLES'),'-')<>to_char(l_role) or nvl(v('P160_MODULES'),'-')<>to_char(l_id) then
    raise_application_error(-20504,'Role or module reference changed');
  end if;
  for r in (select page_id,region_name,region_source from apex_application_page_regions
             where application_id=10001 and query_type_code='SQL' order by page_id) loop
    run_query(r.page_id||' '||r.region_name,r.region_source);
  end loop;
  select list_query into l_code from apex_application_lists where application_id=10001 and list_name='Navigation Menu';
  run_query('Navigation Menu',l_code);
  run_proc(160,'remove-definition');
  run_proc(180,'load-definition');
  run_proc(180,'remove-definition');
  run_proc(120,'load-definition');
  run_proc(120,'remove-definition');
  select count(*) into l_id from user_ords_modules
    where name='workshop.sample' or uri_prefix='/workshop-sample/';
  if l_id=0 then
    run_proc(100,'install-sample');
    set_item('P120_ID',v('P100_SAMPLE_ID'));
    run_proc(120,'load-definition');
    run_proc(120,'Reset sample');
    run_proc(120,'load-definition');
    run_proc(120,'remove-definition');
    run_proc(200,'install-sample');
    set_item('P120_ID',v('P200_SAMPLE_ID'));
    run_proc(120,'load-definition');
    run_proc(120,'remove-definition');
  end if;
  rollback to sess;
  apex_session.delete_session;
  dbms_output.put_line('PASS real APEX session and page processes');
exception when others then
  rollback;
  if apex_application.g_instance is not null then apex_session.delete_session; end if;
  raise;
end;
/
select count(*) mods from user_ords_modules;
