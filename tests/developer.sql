-- Run in a fresh SQLcl session when a non-admin developer exists in the TEST workspace.
-- APEX_SESSION checks authorization. Test the actual login separately in the browser.
whenever sqlerror exit failure rollback
set serveroutput on
declare
  l_subject apex_workspace_apex_users.user_name%type;
  l_allowed boolean;
begin
  if user <> 'APEXREST_262_TEST' or sys_context('USERENV','DB_UNIQUE_NAME') <> 'FREE'
     or upper(sys_context('USERENV','CON_NAME')) <> 'FREEPDB1' then
    raise_application_error(-20504,'Expected the reference TEST connection');
  end if;
  select min(u.user_name) into l_subject
    from apex_workspace_apex_users u
    join apex_applications a on a.workspace_id = u.workspace_id
   where a.application_id = 10001 and a.alias = 'REST-WORKSHOP'
     and a.workspace = user and a.owner = user
     and u.account_locked = 'No' and u.is_admin = 'No' and u.is_application_developer = 'Yes'
     and u.available_schemas = (select count(*) from apex_workspace_schemas s where s.workspace_id = a.workspace_id);
  if l_subject is null then
    raise_application_error(-20504,'This check requires an unlocked non-admin developer with full schema access.');
  end if;
  apex_session.create_session(p_app_id=>10001,p_page_id=>200,p_username=>l_subject);
  l_allowed := apex_authorization.is_authorized('Administration Rights');
  if nvl(sys_context('APEX$SESSION','APP_USER'),'-') <> l_subject or l_allowed is null or not l_allowed then
    raise_application_error(-20504,'Expected developer access');
  end if;
  apex_session.delete_session;
  dbms_output.put_line('PASS workspace developer without administration rights');
exception when others then
  if apex_application.g_instance is not null then apex_session.delete_session; end if;
  raise;
end;
/
