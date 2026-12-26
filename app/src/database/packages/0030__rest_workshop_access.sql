create or replace package rest_workshop_access authid current_user as
  -- IDs are decimal strings in the browser. Secrets are output values only.
  function revision(p_kind varchar2, p_id number) return varchar2;
  procedure generate_par(p_handler number, p_rev varchar2, p_seconds number,
    p_uri out varchar2, p_id out number);
  procedure revoke_par(p_id number, p_rev varchar2);
  procedure save_client(p_document varchar2, p_id out number);
  procedure issue_secret(p_id number, p_rev varchar2, p_secret out varchar2);
  procedure delete_client(p_id number, p_rev varchar2);
  procedure ajax(p_action varchar2);
end rest_workshop_access;
/

create or replace package body rest_workshop_access as
  -- Never select a stored secret, even to construct a change stamp.
  cursor clients(p_id number) is
    select c.id,c.name,c.description,c.auth_flow,c.token_endpoint_auth_method,
           c.client_id,c.redirect_uri,c.support_email,c.support_uri,c.allowed_origins,
           c.token_duration,c.refresh_duration,c.code_duration,c.updated_on,
           c.client_secret_issued_on,c.client_secret_2_issued_on
      from user_ords_clients c
      join user_ords_schemas s on s.id=c.schema_id
     where (p_id is null or c.id=p_id)
       and c.apex_application_id is null and lower(c.name) not like 'oracle.%'
     order by lower(c.name),c.id;

  cursor handlers(p_id number) is
    select h.id,h.method,h.updated_on,t.uri_template,m.name,m.uri_prefix,m.status,
           s.status schema_status,s.pattern,s.type schema_type
      from user_ords_handlers h
      join user_ords_templates t on t.id=h.template_id
      join user_ords_modules m on m.id=t.module_id
      join user_ords_schemas s on s.id=m.schema_id
     where (p_id is null or h.id=p_id)
     order by m.name,t.uri_template,h.method;

  procedure require(p_pass boolean, p_message varchar2) is
  begin
    if p_pass then return; end if;
    raise_application_error(-20811,p_message);
  end;

  function client_row(p_id number) return clients%rowtype is
    r clients%rowtype;
  begin
    require(p_id is not null,'Select an OAuth client.');
    open clients(p_id);
    fetch clients into r;
    close clients;
    require(r.id is not null,'This client is unavailable. Refresh the list.');
    return r;
  end;

  function editable(p_client clients%rowtype) return boolean is
    n number;
  begin
    if p_client.auth_flow not in ('CLIENT_CRED','AUTH_CODE')
       or p_client.token_endpoint_auth_method not in ('CLIENT_SECRET_BASIC','NONE') then
      return false;
    end if;
    -- Never silently clear a system or foreign grant when replacing privileges.
    select count(*) into n from user_ords_client_roles cr
      where cr.client_id=p_client.id and not exists (
        select 1 from user_ords_roles r join user_ords_schemas s on s.id=r.schema_id
         where r.id=cr.role_id and lower(r.name) not like 'oracle.%');
    if n<>0 then return false; end if;
    select count(*) into n from user_ords_client_privileges cp
      where cp.client_priv_client_id=p_client.id and not exists (
        select 1 from user_ords_privileges p join user_ords_schemas s on s.id=p.schema_id
         where p.id=cp.priv_id and lower(p.name) not like 'oracle.%' and instr(p.name,',')=0);
    return n=0;
  end;

  function client_stamp(c clients%rowtype) return varchar2 is
    fields apex_t_varchar2 := apex_t_varchar2('client',to_char(c.id),c.name,c.client_id,
      c.description,c.auth_flow,c.token_endpoint_auth_method,c.allowed_origins,c.redirect_uri,
      c.support_email,c.support_uri,to_char(c.token_duration),to_char(c.refresh_duration),
      to_char(c.code_duration),to_char(c.updated_on,'YYYYMMDDHH24MISS'),
      to_char(c.client_secret_issued_on,'YYYYMMDDHH24MISSFF6'),
      to_char(c.client_secret_2_issued_on,'YYYYMMDDHH24MISSFF6'));
  begin
    for g in (select 'R'||role_id k,role_name n from user_ords_client_roles where client_id=c.id
              union all
              select 'P'||priv_id,name from user_ords_client_privileges where client_priv_client_id=c.id
              order by 1) loop
      fields.extend;
      fields(fields.count):=g.k||'/'||g.n;
    end loop;
    return apex_util.get_hash(fields,false);
  end;

  function handler_stamp(h handlers%rowtype) return varchar2 is
  begin
    return apex_util.get_hash(apex_t_varchar2('handler',to_char(h.id),h.method,h.name,
      h.uri_prefix,h.uri_template,h.status,h.schema_status,h.pattern,h.schema_type,
      to_char(h.updated_on,'YYYYMMDDHH24MISS')),false);
  end;

  function par_stamp(p_id number, p_alias varchar2) return varchar2 is
  begin
    return apex_util.get_hash(apex_t_varchar2('par',to_char(p_id),p_alias),false);
  end;

  function revision(p_kind varchar2, p_id number) return varchar2 is
    l_alias user_ords_par.alias%type;
  begin
    require(p_id is not null,'Select a record first.');
    if p_kind='CLIENT' then return client_stamp(client_row(p_id)); end if;
    if p_kind='PAR' then
      select alias into l_alias from user_ords_par where id=p_id;
      return par_stamp(p_id,l_alias);
    end if;
    if p_kind='HANDLER' then
      for h in handlers(p_id) loop return handler_stamp(h); end loop;
    end if;
    raise_application_error(-20811,'This record is unavailable. Refresh the list.');
  end;

  procedure check_stamp(p_expected varchar2,p_received varchar2) is
  begin
    require(p_expected=p_received,'This definition changed. Refresh and review it before continuing.');
  end;

  procedure generate_par(p_handler number, p_rev varchar2, p_seconds number,
    p_uri out varchar2, p_id out number) is
    doc clob;
    l_alias varchar2(255);
    h handlers%rowtype;
  begin
    require(p_handler is not null,'Select a handler.');
    open handlers(p_handler);
    fetch handlers into h;
    close handlers;
    require(h.id is not null,'The handler no longer exists. Refresh the list.');
    check_stamp(handler_stamp(h),p_rev);
    require(h.status='PUBLISHED' and h.schema_status='ENABLED' and h.schema_type='BASE_PATH',
      'Publish the module and enable a base-path schema before generating a link.');
    require(p_seconds=trunc(p_seconds) and p_seconds between 1 and 2147483647,
      'Enter a positive duration in whole seconds (maximum 2147483647).');
    savepoint rw_par_create;
    begin
      doc:=ords_par.define_for_handler(p_module_name=>h.name,p_pattern=>h.uri_template,
        p_method=>h.method,p_duration=>p_seconds);
      select json_value(doc,'$.uri' returning varchar2(4000) error on error),
             json_value(doc,'$.alias' error on error)
        into p_uri,l_alias from dual;
      require(p_uri is not null and instr(p_uri,'/_/par/')>0,'ORDS did not return a usable PAR URL.');
      select id into p_id from user_ords_par where alias=l_alias and handler_id=h.id;
    exception when others then
      rollback to rw_par_create;
      raise;
    end;
  end;

  procedure revoke_par(p_id number, p_rev varchar2) is
    l_alias user_ords_par.alias%type;
  begin
    -- Resolve the alias from this parsing schema. No token is submitted.
    select alias into l_alias from user_ords_par where id=p_id;
    check_stamp(par_stamp(p_id,l_alias),p_rev);
    ords_par.revoke_par_by_alias(p_par_alias=>l_alias);
  end;

  function number_field(p_input varchar2, p_optional boolean default false) return number is
  begin
    if p_optional and p_input is null then return null; end if;
    require(regexp_like(p_input,'^[1-9][0-9]{0,37}$'),'Expected a positive whole number.');
    return to_number(p_input);
  end;

  function seconds_field(p_input varchar2) return number is
    n number := number_field(p_input,true);
  begin
    require(n is null or n<=2147483647,'Duration exceeds the maximum number of seconds.');
    return n;
  end;

  function checked_client(p_id number, p_rev varchar2) return clients%rowtype is
    c clients%rowtype := client_row(p_id);
  begin
    require(editable(c),'Manage clients with reserved grants or unsupported flows in ORDS.');
    check_stamp(client_stamp(c),p_rev);
    return c;
  end;

  -- Require an absolute callback. Plain HTTP is limited to loopback development.
  function web_url(p_value varchar2) return boolean is
  begin
    return lengthb(p_value)<=2000 and not regexp_like(p_value,'[[:space:][:cntrl:]#\\]')
      and regexp_like(p_value,
        '^(https://[[:alnum:].-]+|http://(localhost|127\.0\.0\.1|\[::1\]))(:[0-9]{1,5})?([/?].*)?$','i');
  end;

  procedure save_client(p_document varchar2, p_id out number) is
    doc json_object_t := json_object_t.parse(p_document);
    l_previous clients%rowtype;
    l_name varchar2(32767) := trim(doc.get_string('name'));
    l_description varchar2(32767) := trim(doc.get_string('description'));
    l_email varchar2(32767) := trim(doc.get_string('email'));
    l_redirect varchar2(32767) := trim(doc.get_string('redirect'));
    l_support varchar2(32767) := trim(doc.get_string('support'));
    l_origins varchar2(32767) := trim(doc.get_string('origins'));
    l_flow varchar2(100) := doc.get_string('flow');
    l_auth varchar2(100) := doc.get_string('auth');
    l_token number := seconds_field(doc.get_string('tokenDuration'));
    l_refresh number := seconds_field(doc.get_string('refreshDuration'));
    l_code number := seconds_field(doc.get_string('codeDuration'));
    l_count number;
    l_id number;
    l_entry varchar2(255);
    l_privileges varchar2(32767);
    l_roles json_array_t := doc.get_array('roles');
    l_scopes json_array_t := doc.get_array('privileges');
    type grants_t is table of varchar2(255) index by varchar2(38);
    wanted grants_t;
    scopes grants_t;
    k varchar2(38);
  begin
    p_id:=number_field(doc.get_string('id'),true);
    require(l_name is not null and lengthb(l_name)<=255 and lower(l_name) not like 'oracle.%'
      and not regexp_like(l_name,'[[:cntrl:]]'),'Enter a non-reserved client name (up to 255 bytes).');
    require(lengthb(l_email)<=255 and regexp_like(l_email,'^[^@[:space:]]+@[^@[:space:]]+$'),
      'Enter a valid support email.');
    require(l_description is null or lengthb(l_description)<=4000,'Description exceeds 4000 bytes.');
    require(l_support is null or web_url(l_support),'Enter a valid HTTPS support URL.');
    require(l_flow in ('client_credentials','authorization_code'),'Choose a supported grant type.');
    require(l_auth='CLIENT_SECRET_BASIC' or (l_auth='NONE' and l_flow='authorization_code'),
      'Public clients must use authorization code with PKCE.');
    if l_flow='authorization_code' then
      require(web_url(l_redirect),'Enter an HTTPS callback URL or an HTTP loopback URL without a fragment.');
    else
      require(l_redirect is null,'Client credentials do not use a redirect URI.');
    end if;
    require(l_origins is null or lengthb(l_origins)<=4000,'Allowed origins exceed 4000 bytes.');
    if l_origins is not null then
      for o in (select column_value origin from table(apex_string.split(l_origins,','))) loop
        require(web_url(o.origin) and not regexp_like(o.origin,'^https?://[^/]*[/\?]','i'),
          'Use comma-separated HTTPS origins without a path. HTTP is allowed for loopback only.');
      end loop;
    end if;
    if p_id is not null then
      l_previous:=checked_client(p_id,doc.get_string('rev'));
      require(l_previous.auth_flow=case l_flow when 'client_credentials' then 'CLIENT_CRED' else 'AUTH_CODE' end
        and l_previous.token_endpoint_auth_method=l_auth,'Grant type and client authentication cannot be changed.');
    else
      require(doc.get_string('rev') is null,'Missing client ID.');
    end if;
    select count(*) into l_count from user_ords_clients
     where lower(name)=lower(l_name) and (p_id is null or id<>p_id);
    require(l_count=0,'A client with this name already exists.');
    require(l_roles is not null and l_scopes is not null,'Submit the complete set of roles and privileges.');
    for i in 0..l_scopes.get_size-1 loop
      l_id:=number_field(l_scopes.get_string(i));
      select p.name into l_entry from user_ords_privileges p join user_ords_schemas s on s.id=p.schema_id
       where p.id=l_id and lower(p.name) not like 'oracle.%' and instr(p.name,',')=0;
      require(not scopes.exists(to_char(l_id)),'Duplicate privilege.');
      scopes(to_char(l_id)):=l_entry;
      if l_privileges is not null then l_privileges:=l_privileges||','; end if;
      l_privileges:=l_privileges||l_entry;
    end loop;
    for i in 0..l_roles.get_size-1 loop
      l_id:=number_field(l_roles.get_string(i));
      select r.name into l_entry from user_ords_roles r join user_ords_schemas s on s.id=r.schema_id
       where r.id=l_id and lower(r.name) not like 'oracle.%';
      require(not wanted.exists(to_char(l_id)),'Duplicate role.');
      wanted(to_char(l_id)):=l_entry;
    end loop;
    savepoint rw_client_save;
    begin
      if p_id is null then
        ords_security.register_client(p_name=>l_name,p_grant_type=>l_flow,p_support_email=>l_email,
          p_description=>l_description,p_privilege_names=>l_privileges,p_origins_allowed=>l_origins,
          p_redirect_uri=>l_redirect,p_support_uri=>l_support,p_token_duration=>l_token,
          p_refresh_duration=>l_refresh,p_code_duration=>l_code,p_token_endpoint_auth_method=>l_auth);
        select id into p_id from user_ords_clients where name=l_name;
      else
        ords_security.update_client(p_name=>l_previous.name,p_new_name=>l_name,
          p_description=>l_description,p_privilege_names=>l_privileges,p_origins_allowed=>l_origins,
          p_redirect_uri=>l_redirect,p_support_email=>l_email,p_support_uri=>l_support,
          p_token_duration=>l_token,p_refresh_duration=>l_refresh,p_code_duration=>l_code,
          p_token_endpoint_auth_method=>l_auth);
      end if;
      for g in (select role_id,role_name from user_ords_client_roles where client_id=p_id) loop
        k:=to_char(g.role_id);
        if wanted.exists(k) then
          wanted.delete(k);
        else
          ords_security.revoke_client_role(p_client_name=>l_name,p_role_name=>g.role_name);
        end if;
      end loop;
      k:=wanted.first;
      while k is not null loop
        ords_security.grant_client_role(p_client_name=>l_name,p_role_name=>wanted(k));
        k:=wanted.next(k);
      end loop;
    exception when others then
      rollback to rw_client_save;
      raise;
    end;
  exception when no_data_found then
    raise_application_error(-20811,'A selected client, role or privilege is unavailable. Refresh the list.');
  end;

  procedure issue_secret(p_id number, p_rev varchar2, p_secret out varchar2) is
    c clients%rowtype := checked_client(p_id,p_rev);
  begin
    require(c.token_endpoint_auth_method='CLIENT_SECRET_BASIC','A public PKCE client cannot have a secret.');
    -- ORDS 26.3.2 commits during rotation. Use only in a dedicated request.
    p_secret:=ords_security.rotate_client_secret(p_name=>c.name,p_revoke_existing=>true,p_revoke_sessions=>true);
    require(p_secret is not null,'ORDS did not return the new secret. Refresh and check the client.');
  end;

  procedure delete_client(p_id number, p_rev varchar2) is
    c clients%rowtype := checked_client(p_id,p_rev);
  begin
    ords_security.delete_client(p_name=>c.name);
  end;

  procedure list_pars is
    n number;
  begin
    apex_json.write('gateway',apex_util.host_url('APEX_PATH'));
    apex_json.write('modulesUrl',apex_page.get_url(p_page=>110,p_clear_cache=>'110'));
    apex_json.open_array('handlers');
    for h in handlers(null) loop
      apex_json.open_object;
      apex_json.write('id',to_char(h.id));
      apex_json.write('rev',handler_stamp(h));
      apex_json.write('module',h.name);
      apex_json.write('method',h.method);
      apex_json.write('path',h.uri_prefix||h.uri_template);
      apex_json.write('published',h.status='PUBLISHED');
      apex_json.write('enabled',h.schema_status='ENABLED' and h.schema_type='BASE_PATH');
      apex_json.write('url',apex_page.get_url(p_page=>200,p_clear_cache=>'200',
        p_items=>'P200_ID',p_values=>to_char(h.id)));
      apex_json.close_object;
    end loop;
    apex_json.close_array;
    apex_json.open_array('links');
    for a in (select a.id,a.alias,a.handler_id,o.object_alias,a.created_on from user_ords_par a
              left join user_ords_enabled_objects o on o.id=a.object_id order by a.created_on desc,a.id desc) loop
      n:=ords_par.par_expiration_by_alias(a.alias);
      apex_json.open_object;
      apex_json.write('id',to_char(a.id));
      apex_json.write('handler',to_char(a.handler_id));
      apex_json.write('object',a.object_alias);
      apex_json.write('rev',par_stamp(a.id,a.alias));
      apex_json.write('created',to_char(a.created_on,'YYYY-MM-DD HH24:MI:SS'));
      apex_json.write('seconds',greatest(0,nvl(n,0)));
      apex_json.close_object;
    end loop;
    apex_json.close_array;
  end;

  procedure list_clients is
  begin
    for s in (select pattern from user_ords_schemas where type='BASE_PATH' and status='ENABLED') loop
      apex_json.write('gateway',apex_util.host_url('APEX_PATH'));
      apex_json.write('alias',s.pattern);
    end loop;
    apex_json.write('rolesUrl',apex_page.get_url(p_page=>170,p_clear_cache=>'170'));
    apex_json.write('privilegesUrl',apex_page.get_url(p_page=>150,p_clear_cache=>'150'));
    apex_json.open_array('roles');
    for r in (select r.id,r.name from user_ords_roles r join user_ords_schemas s on s.id=r.schema_id
              where lower(r.name) not like 'oracle.%' order by lower(r.name)) loop
      apex_json.open_object;
      apex_json.write('id',to_char(r.id));
      apex_json.write('name',r.name);
      apex_json.close_object;
    end loop;
    apex_json.close_array;
    apex_json.open_array('privileges');
    for p in (select p.id,p.name from user_ords_privileges p join user_ords_schemas s on s.id=p.schema_id
              where lower(p.name) not like 'oracle.%' and instr(p.name,',')=0 order by lower(p.name)) loop
      apex_json.open_object;
      apex_json.write('id',to_char(p.id));
      apex_json.write('name',p.name);
      apex_json.close_object;
    end loop;
    apex_json.close_array;
    apex_json.open_array('clients');
    for c in clients(null) loop
      apex_json.open_object;
      apex_json.write('id',to_char(c.id));
      apex_json.write('rev',client_stamp(c));
      apex_json.write('editable',editable(c));
      apex_json.write('name',c.name);
      apex_json.write('clientId',c.client_id);
      apex_json.write('flow',case c.auth_flow when 'CLIENT_CRED' then 'client_credentials'
        when 'AUTH_CODE' then 'authorization_code' else c.auth_flow end);
      apex_json.write('auth',c.token_endpoint_auth_method);
      apex_json.write('description',c.description);
      apex_json.write('email',c.support_email);
      apex_json.write('support',c.support_uri);
      apex_json.write('origins',c.allowed_origins);
      apex_json.write('redirect',c.redirect_uri);
      apex_json.write('tokenDuration',c.token_duration);
      apex_json.write('refreshDuration',c.refresh_duration);
      apex_json.write('codeDuration',c.code_duration);
      apex_json.write('hasSecret',c.client_secret_issued_on is not null or c.client_secret_2_issued_on is not null);
      apex_json.open_array('roles');
      for g in (select role_id from user_ords_client_roles where client_id=c.id order by role_id) loop
        apex_json.write(to_char(g.role_id));
      end loop;
      apex_json.close_array;
      apex_json.open_array('privileges');
      for g in (select priv_id from user_ords_client_privileges where client_priv_client_id=c.id order by priv_id) loop
        apex_json.write(to_char(g.priv_id));
      end loop;
      apex_json.close_array;
      apex_json.close_object;
    end loop;
    apex_json.close_array;
  end;

  function request_key return varchar2 is
  begin
    return apex_util.get_hash(apex_t_varchar2('rest-workshop-access',v('APP_ID'),v('APP_PAGE_ID'),
      v('APP_SESSION'),v('APP_USER')),true);
  end;

  procedure ajax(p_action varchar2) is
    l_data json_object_t;
    l_id number;
    l_par_id number;
    l_result varchar2(32767);
    l_read boolean := p_action in ('LIST_PARS','LIST_CLIENTS');
    l_message varchar2(4000);
  begin
    -- Each page process binds its own literal verb. No client-supplied dispatch.
    require(apex_authentication.is_authenticated and apex_authorization.is_authorized('Administration Rights')
      and owa_util.get_cgi_env('REQUEST_METHOD')='POST'
      and ((apex_application.g_flow_step_id=220 and p_action in ('LIST_PARS','GENERATE_PAR','REVOKE_PAR'))
        or (apex_application.g_flow_step_id=230 and p_action in
              ('LIST_CLIENTS','SAVE_CLIENT','ISSUE_SECRET','DELETE_CLIENT'))),
      'Sign in as a workspace developer and reopen this page.');
    if not l_read then
      require(apex_application.g_x02=request_key,'Refresh the page before making this change.');
      begin
        l_data:=json_object_t.parse(apex_application.g_x01);
        if p_action='SAVE_CLIENT' then
          save_client(apex_application.g_x01,l_id);
        else
          l_id:=number_field(l_data.get_string('id'));
          case p_action
            when 'GENERATE_PAR' then
              generate_par(l_id,l_data.get_string('rev'),number_field(l_data.get_string('seconds')),
                           l_result,l_par_id);
              l_id:=l_par_id;
            when 'REVOKE_PAR' then revoke_par(l_id,l_data.get_string('rev'));
            when 'ISSUE_SECRET' then issue_secret(l_id,l_data.get_string('rev'),l_result);
            when 'DELETE_CLIENT' then delete_client(l_id,l_data.get_string('rev'));
          end case;
        end if;
      exception
        when others then
          -- Do not propagate ORDS diagnostics or partial credentials to the browser.
          l_result:=null;
          l_message:=case sqlcode
            when -20811 then substr(sqlerrm,12)
            when 100 then 'This record is unavailable. Refresh the list.'
            when -1 then 'This name is already in use.'
            else 'ORDS could not complete this operation. Refresh and check the definition before retrying.'
          end;
      end;
    end if;
    apex_json.initialize_output(p_http_cache=>false,p_indent=>0);
    apex_json.open_object;
    if l_message is not null then
      apex_json.write('problem',l_message);
    elsif l_read then
      apex_json.write('key',request_key);
      apex_json.write('schema',sys_context('USERENV','CURRENT_SCHEMA'));
      if p_action='LIST_PARS' then list_pars; else list_clients; end if;
    else
      apex_json.write('id',to_char(l_id));
      if p_action='GENERATE_PAR' then apex_json.write('uri',l_result);
      elsif p_action='ISSUE_SECRET' then apex_json.write('secret',l_result);
      end if;
    end if;
    apex_json.close_object;
  end;
end rest_workshop_access;
/
