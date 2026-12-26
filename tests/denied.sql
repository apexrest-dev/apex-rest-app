-- Run from a fresh SQLcl connection to the reference TEST workspace.
whenever sqlerror exit failure rollback
set serveroutput on
declare
  l_subject varchar2(80) := 'RW_DENIED_'||rawtohex(sys_guid());
  l_allowed boolean;
  l_count number;
begin
  select count(*) into l_count from apex_applications
    where application_id=10001 and owner=user and workspace='APEXREST_262_TEST' and alias='REST-WORKSHOP';
  if l_count<>1 then raise_application_error(-20504,'Expected REST Workshop TEST'); end if;
  apex_session.create_session(p_app_id=>10001,p_page_id=>200,p_username=>l_subject);
  if nvl(sys_context('APEX$SESSION','APP_USER'),'-')<>l_subject
     or sys_context('APEX$SESSION','WORKSPACE_ID') is null then
    raise_application_error(-20504,'Missing independent session context');
  end if;
  l_allowed := apex_authorization.is_authorized('Administration Rights');
  if l_allowed is null or l_allowed then raise_application_error(-20504,'Expected access denial'); end if;
  apex_session.delete_session;
  dbms_output.put_line('PASS unprivileged user denied');
exception when others then
  if apex_application.g_instance is not null then apex_session.delete_session; end if;
  raise;
end;
/
