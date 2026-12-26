create or replace package rest_workshop_api authid current_user as
  -- No cross-schema switches, dynamic SQL, grants or commits. The caller owns the transaction.
  function handle_error(p_error apex_error.t_error) return apex_error.t_error_result;
  function revision(p_kind varchar2, p_id number) return varchar2;
  procedure save_module(p_id in out number, p_rev varchar2, p_name varchar2, p_path varchar2,
    p_size number, p_status varchar2, p_origins varchar2, p_comments varchar2);
  procedure save_template(p_id in out number, p_rev varchar2, p_module number,
    p_pattern varchar2, p_priority number, p_etag varchar2, p_query varchar2, p_comments varchar2);
  procedure save_handler(p_id in out number, p_rev varchar2, p_template number,
    p_method varchar2, p_type varchar2, p_source clob, p_size number, p_mimes varchar2,
    p_env varchar2, p_comments varchar2);
  procedure save_parameter(p_id number, p_rev varchar2, p_handler number,
    p_name varchar2, p_bind varchar2, p_source varchar2, p_type varchar2,
    p_access varchar2, p_comments varchar2);
  procedure save_role(p_id number, p_rev varchar2, p_name varchar2);
  procedure save_privilege(p_id number, p_rev varchar2, p_name varchar2, p_label varchar2,
    p_description varchar2, p_comments varchar2, p_roles varchar2, p_modules varchar2, p_patterns varchar2);
  procedure save_object(p_id number, p_rev varchar2, p_object varchar2, p_alias varchar2, p_auth varchar2);
  procedure configure_schema(p_rev varchar2, p_alias varchar2, p_enabled varchar2, p_auth varchar2);
  procedure remove_entry(p_kind varchar2, p_id number, p_rev varchar2);
  function export_module_json(p_id number) return clob;
  procedure import_module(p_doc clob, p_id out number);
  procedure install_sample(p_id out number);
end rest_workshop_api;
/

create or replace package body rest_workshop_api as
  function handle_error(p_error apex_error.t_error) return apex_error.t_error_result is
    l_result apex_error.t_error_result := apex_error.init_error_result(p_error);
  begin
    if p_error.ora_sqlcode in (-20001,-20002) and not p_error.is_internal_error then
      l_result.message := apex_escape.html(regexp_replace(
        apex_error.get_first_ora_error_text(p_error), '^ORA-[[:digit:]]+: *', ''));
    elsif p_error.ora_sqlcode = -1403 then
      l_result.message := 'This definition is unavailable. Reopen it from the list.';
    elsif p_error.ora_sqlcode is not null or
          (p_error.is_internal_error and not p_error.is_common_runtime_error) then
      l_result.message := 'Request failed. Check the definition and ORDS settings, then retry. See APEX debug for details.';
    end if;
    l_result.additional_info := null;
    return l_result;
  end;

  procedure require(p_ok boolean, p_message varchar2) is
  begin
    if p_ok then return; end if;
    raise_application_error(-20001, p_message);
  end;

  -- One consistent read of all descendants. A DEFINE_* call can remove the
  -- entire subtree, including handler bind variables, even on a simple edit.
  function export_module_json(p_id number) return clob is
    l_doc clob;
  begin
    select json_object(
      'format' value 'rest-workshop/1', 'name' value m.name,
      'path' value m.uri_prefix, 'size' value m.items_per_page,
      'status' value m.status, 'comments' value m.comments, 'origins' value m.origins_allowed,
      'templates' value coalesce((
        select json_arrayagg(json_object(
          'pattern' value t.uri_template, 'priority' value t.priority,
          'etag' value t.etag_type, 'query' value t.etag_query, 'comments' value t.comments,
          'handlers' value coalesce((
            select json_arrayagg(json_object(
              'method' value h.method, 'type' value h.source_type, 'source' value h.source,
              'size' value h.items_per_page, 'mimes' value h.mimes_allowed,
              'env' value h.mle_env_name, 'comments' value h.comments,
              'parameters' value coalesce((
                select json_arrayagg(json_object(
                  'name' value p.name, 'bind' value p.bind_variable_name,
                  'source' value p.source_type, 'type' value p.param_type,
                  'access' value p.access_method, 'comments' value p.comments
                  returning clob) order by p.name returning clob)
                  from user_ords_parameters p where p.handler_id = h.id
              ), to_clob('[]')) format json
              returning clob) order by h.method returning clob)
              from user_ords_handlers h where h.template_id = t.id
          ), to_clob('[]')) format json
          returning clob) order by t.uri_template returning clob)
          from user_ords_templates t where t.module_id = m.id
      ), to_clob('[]')) format json returning clob)
      into l_doc from user_ords_modules m where m.id = p_id;
    return l_doc;
  end;

  function module_for(p_kind varchar2, p_id number) return number is
    l_module number;
  begin
    case p_kind
      when 'MODULE' then l_module := p_id;
      when 'TEMPLATE' then
        select module_id into l_module from user_ords_templates where id = p_id;
      when 'HANDLER' then
        select t.module_id into l_module from user_ords_handlers h
          join user_ords_templates t on h.template_id = t.id where h.id = p_id;
      when 'PARAMETER' then
        select t.module_id into l_module from user_ords_parameters p
          join user_ords_handlers h on h.id = p.handler_id
          join user_ords_templates t on t.id = h.template_id where p.id = p_id;
    end case;
    return l_module;
  end;

  function revision(p_kind varchar2, p_id number) return varchar2 is
    l_doc clob;
    l_hash varchar2(256);
    l_pos pls_integer := 1;
    l_part varchar2(32767);
    l_mid number;
  begin
    if p_kind = 'SCHEMA' then
      select json_arrayagg(json_object(s.*) returning clob) into l_doc from user_ords_schemas s;
    elsif p_id is null then
      return null;
    elsif p_kind in ('MODULE','TEMPLATE','HANDLER','PARAMETER') then
      l_mid := module_for(p_kind,p_id);
      l_doc := export_module_json(l_mid);
      for r in (select privilege_id from user_ords_privilege_modules
                 where module_id=l_mid order by privilege_id) loop
        l_doc := l_doc || ':' || to_char(r.privilege_id);
      end loop;
    elsif p_kind = 'ROLE' then
      select json_object(r.* returning clob) into l_doc from user_ords_roles r where id=p_id;
      for r in (select privilege_id from user_ords_privilege_roles where role_id=p_id order by 1) loop
        l_doc := l_doc || ':' || to_char(r.privilege_id);
      end loop;
    elsif p_kind = 'PRIVILEGE' then
      select json_object('definition' value json_object(p.* returning clob),
        'roles' value (select json_arrayagg(role_id order by role_id returning clob)
                         from user_ords_privilege_roles where privilege_id=p.id),
        'modules' value (select json_arrayagg(module_id order by module_id returning clob)
                           from user_ords_privilege_modules where privilege_id=p.id),
        'patterns' value (select json_arrayagg(pattern order by pattern returning clob)
                            from user_ords_privilege_mappings where privilege_id=p.id)
        returning clob) into l_doc from user_ords_privileges p where id=p_id;
    elsif p_kind = 'OBJECT' then
      select json_object(o.* returning clob) into l_doc from user_ords_enabled_objects o where id=p_id;
    else
      raise_application_error(-20001, 'Unknown resource.');
    end if;
    l_hash := apex_util.get_hash(apex_t_varchar2(p_kind,to_char(p_id)), false);
    while l_pos <= dbms_lob.getlength(l_doc) loop
      l_part := dbms_lob.substr(l_doc, 6000, l_pos);
      l_hash := apex_util.get_hash(apex_t_varchar2(l_hash,l_part), false);
      l_pos := l_pos + length2(l_part);
    end loop;
    return l_hash;
  exception
    when no_data_found then raise_application_error(-20002,'This definition no longer exists. Reload the list.');
  end;

  procedure check_revision(p_kind varchar2, p_id number, p_rev varchar2) is
  begin
    if p_id is null and p_kind != 'SCHEMA' then
      require(p_rev is null, 'Missing resource ID. Reload the page.');
    else
      require(revision(p_kind,p_id) = p_rev, 'The definition changed. Reload before saving or deleting.');
    end if;
  end;

  procedure check_page_size(p_size number) is
  begin
    require(p_size >= 0 and p_size = trunc(p_size), 'Page size must be a nonnegative integer.');
  end;

  procedure check_dependencies(p_module number, p_template number default null, p_handler number default null) is
    l_count number;
  begin
    select count(*) into l_count from user_ords_par a
      join user_ords_handlers h on h.id = a.handler_id
      join user_ords_templates t on t.id = h.template_id
      where t.module_id=p_module and (p_template is null or t.id=p_template)
        and (p_handler is null or h.id=p_handler);
    require(l_count=0,'A pre-authenticated request depends on this handler. Remove it in ORDS first.');
  end;

  procedure put_parameters(p_name varchar2, p_pattern varchar2, p_method varchar2,
                           p_params json_array_t, p_skip varchar2 default null) is
    l_p json_object_t;
    l_key varchar2(100);
    l_count number;
  begin
    for i in 0..p_params.get_size-1 loop
      l_p := treat(p_params.get(i) as json_object_t);
      l_key := l_p.get_string('name');
      if p_skip is not null and l_key=p_skip then continue; end if;
      require(l_key is not null, 'Missing parameter name.');
      select count(*) into l_count from user_ords_parameters p
        join user_ords_handlers h on h.id=p.handler_id
        join user_ords_templates t on t.id=h.template_id
        join user_ords_modules m on m.id=t.module_id
        where m.name=p_name and t.uri_template=p_pattern and h.method=p_method and p.name=l_key;
      require(l_count=0,'Duplicate parameter name.');
      ords.define_parameter(p_name,p_pattern,p_method,l_key,l_p.get_string('bind'),
        l_p.get_string('source'),l_p.get_string('type'),l_p.get_string('access'),l_p.get_string('comments'));
    end loop;
  end;

  procedure put_handlers(p_name varchar2, p_pattern varchar2, p_handlers json_array_t) is
    l_h json_object_t;
    l_seen apex_t_varchar2 := apex_t_varchar2();
    l_method varchar2(10);
  begin
    for i in 0..p_handlers.get_size-1 loop
      l_h := treat(p_handlers.get(i) as json_object_t);
      l_method := l_h.get_string('method');
      require(l_method is not null and l_method not member of l_seen,'Missing or duplicate method.');
      l_seen.extend;
      l_seen(l_seen.count) := l_method;
      ords.define_handler(p_name,p_pattern,l_method,l_h.get_string('type'),
        l_h.get_clob('source'),l_h.get_number('size'),l_h.get_string('mimes'),
        l_h.get_string('env'),l_h.get_string('comments'));
      put_parameters(p_name,p_pattern,l_method,l_h.get_array('parameters'));
    end loop;
  end;

  procedure put_templates(p_name varchar2, p_templates json_array_t) is
    l_t json_object_t;
    l_pattern varchar2(600);
    l_seen apex_t_varchar2 := apex_t_varchar2();
  begin
    for i in 0..p_templates.get_size-1 loop
      l_t := treat(p_templates.get(i) as json_object_t);
      l_pattern := l_t.get_string('pattern');
      require(l_pattern is not null and l_pattern not member of l_seen,'Missing or duplicate template pattern.');
      l_seen.extend;
      l_seen(l_seen.count) := l_pattern;
      ords.define_template(p_name,l_pattern,l_t.get_number('priority'),l_t.get_string('etag'),
        l_t.get_string('query'),l_t.get_string('comments'));
      put_handlers(p_name,l_pattern,l_t.get_array('handlers'));
    end loop;
  end;

  function get_template(p_module number, p_pattern varchar2) return json_object_t is
    l_doc json_object_t := json_object_t.parse(export_module_json(p_module));
    l_templates json_array_t := l_doc.get_array('templates');
    l_t json_object_t;
  begin
    for i in 0..l_templates.get_size-1 loop
      l_t := treat(l_templates.get(i) as json_object_t);
      if l_t.get_string('pattern') = p_pattern then return l_t; end if;
    end loop;
    raise_application_error(-20002,'Template no longer exists.');
  end;

  function get_handler(p_module number, p_pattern varchar2, p_method varchar2) return json_object_t is
    l_t json_object_t := get_template(p_module,p_pattern);
    l_handlers json_array_t := l_t.get_array('handlers');
    l_h json_object_t;
  begin
    for i in 0..l_handlers.get_size-1 loop
      l_h := treat(l_handlers.get(i) as json_object_t);
      if l_h.get_string('method') = p_method then return l_h; end if;
    end loop;
    raise_application_error(-20002,'Handler no longer exists.');
  end;

  procedure compare_children(p_old json_array_t, p_new json_array_t) is
  begin
    require(dbms_lob.compare(p_old.to_clob,p_new.to_clob)=0,
            'ORDS changed a nested definition. No changes were saved.');
  end;

  procedure save_module(p_id in out number, p_rev varchar2, p_name varchar2, p_path varchar2,
    p_size number, p_status varchar2, p_origins varchar2, p_comments varchar2) is
    l_old user_ords_modules%rowtype;
    l_doc json_object_t;
    l_after json_object_t;
    l_count number;
  begin
    check_revision('MODULE',p_id,p_rev);
    require(trim(p_name) is not null and trim(p_path) is not null,'Enter a name and a base path.');
    require(p_status in ('PUBLISHED','NOT_PUBLISHED'),'Invalid module status.');
    check_page_size(p_size);
    select count(*) into l_count from user_ords_modules
      where (p_id is null or id<>p_id) and (name=p_name or trim(both '/' from uri_prefix)=trim(both '/' from p_path));
    require(l_count=0,'A module already uses this name or path.');
    if p_id is not null then
      select * into l_old from user_ords_modules where id=p_id;
      if l_old.items_per_page<>p_size or nvl(l_old.comments,chr(0))<>nvl(p_comments,chr(0)) then
        check_dependencies(p_id);
        require(l_old.pre_hook is null, 'Cannot rebuild a module with a pre-hook.');
        l_doc := json_object_t.parse(export_module_json(p_id));
      end if;
      if l_old.name<>p_name or l_old.uri_prefix<>p_path then
        ords.rename_module(l_old.name,p_name,p_path);
      end if;
    end if;
    if p_id is null or l_doc is not null then
      ords.define_module(p_name,p_path,p_size,p_status,p_comments);
      if l_doc is not null then
        put_templates(p_name,l_doc.get_array('templates'));
        l_after := json_object_t.parse(export_module_json(p_id));
        compare_children(l_doc.get_array('templates'),l_after.get_array('templates'));
      end if;
    elsif l_old.status<>p_status then
      ords.publish_module(p_name,p_status);
    end if;
    if p_origins is not null or l_old.origins_allowed is not null then
      ords.set_module_origins_allowed(p_name,p_origins);
    end if;
    select id into p_id from user_ords_modules where name=p_name;
  end;

  procedure save_template(p_id in out number, p_rev varchar2, p_module number,
    p_pattern varchar2, p_priority number, p_etag varchar2, p_query varchar2, p_comments varchar2) is
    l_name user_ords_modules.name%type;
    l_old varchar2(600);
    l_t json_object_t;
    l_count number;
  begin
    check_revision('TEMPLATE',p_id,p_rev);
    require(p_priority between 0 and 9 and trunc(p_priority)=p_priority,'Priority must be 0 to 9.');
    require(p_etag in ('HASH','QUERY','NONE'),'Invalid ETag type.');
    require(p_etag<>'QUERY' or trim(p_query) is not null,'Enter the ETag query.');
    require(trim(p_pattern) is not null,'Enter a URI pattern. Use / for the root.');
    select name into l_name from user_ords_modules where id=p_module;
    select count(*) into l_count from user_ords_templates where module_id=p_module
      and uri_template=p_pattern and (p_id is null or id<>p_id);
    require(l_count=0,'This URI pattern already exists.');
    if p_id is not null then
      select uri_template into l_old from user_ords_templates where id=p_id and module_id=p_module;
      check_dependencies(p_module,p_id);
      l_t := get_template(p_module,l_old);
      if l_old<>p_pattern then ords.delete_template(l_name,l_old); end if;
    end if;
    ords.define_template(l_name,p_pattern,p_priority,p_etag,
                         case when p_etag='QUERY' then p_query end,p_comments);
    if l_t is not null then
      put_handlers(l_name,p_pattern,l_t.get_array('handlers'));
      compare_children(l_t.get_array('handlers'),get_template(p_module,p_pattern).get_array('handlers'));
    end if;
    select id into p_id from user_ords_templates where module_id=p_module and uri_template=p_pattern;
  end;

  procedure save_handler(p_id in out number, p_rev varchar2, p_template number,
    p_method varchar2, p_type varchar2, p_source clob, p_size number, p_mimes varchar2,
    p_env varchar2, p_comments varchar2) is
    l_module number;
    l_name varchar2(255);
    l_pattern varchar2(600);
    l_method varchar2(10);
    l_h json_object_t;
    l_count number;
  begin
    check_revision('HANDLER',p_id,p_rev);
    require(p_method in ('GET','POST','PUT','DELETE'),'Choose an HTTP method.');
    require(p_type is not null and dbms_lob.getlength(p_source)>0,'Enter a source type and handler source.');
    require(p_method='GET' or p_type in ('plsql/block','mle/javascript'),'Use PL/SQL or JavaScript for a write method.');
    if p_size is not null then check_page_size(p_size); end if;
    select m.id,m.name,t.uri_template into l_module,l_name,l_pattern from user_ords_templates t
      join user_ords_modules m on m.id=t.module_id where t.id=p_template;
    select count(*) into l_count from user_ords_handlers where template_id=p_template
      and method=p_method and (p_id is null or id<>p_id);
    require(l_count=0,'This template already has a handler for the selected method.');
    if p_id is not null then
      select method into l_method from user_ords_handlers where id=p_id and template_id=p_template;
      check_dependencies(l_module,p_template,p_id);
      l_h := get_handler(l_module,l_pattern,l_method);
      if l_method<>p_method then ords.delete_handler(l_name,l_pattern,l_method); end if;
    end if;
    ords.define_handler(l_name,l_pattern,p_method,p_type,p_source,p_size,p_mimes,p_env,p_comments);
    if l_h is not null then
      put_parameters(l_name,l_pattern,p_method,l_h.get_array('parameters'));
      compare_children(l_h.get_array('parameters'),get_handler(l_module,l_pattern,p_method).get_array('parameters'));
    end if;
    select id into p_id from user_ords_handlers where template_id=p_template and method=p_method;
  end;

  -- ORDS has no public DELETE_PARAMETER. Recreate only its handler, then
  -- restore the other parameters. No arbitrary SQL from the editor is run here.
  procedure omit_parameter(p_id number) is
    l_module number;
    l_name varchar2(255);
    l_pattern varchar2(600);
    l_key varchar2(100);
    l_h user_ords_handlers%rowtype;
    l_doc json_object_t;
  begin
    select m.id,m.name,t.uri_template,p.name into l_module,l_name,l_pattern,l_key
      from user_ords_parameters p join user_ords_handlers h on h.id=p.handler_id
      join user_ords_templates t on t.id=h.template_id join user_ords_modules m on m.id=t.module_id
      where p.id=p_id;
    select * into l_h from user_ords_handlers where id=(select handler_id from user_ords_parameters where id=p_id);
    check_dependencies(l_module,l_h.template_id,l_h.id);
    l_doc := get_handler(l_module,l_pattern,l_h.method);
    ords.define_handler(l_name,l_pattern,l_h.method,l_h.source_type,l_h.source,
      l_h.items_per_page,l_h.mimes_allowed,l_h.mle_env_name,l_h.comments);
    put_parameters(l_name,l_pattern,l_h.method,l_doc.get_array('parameters'),l_key);
  end;

  procedure save_parameter(p_id number, p_rev varchar2, p_handler number,
    p_name varchar2, p_bind varchar2, p_source varchar2, p_type varchar2,
    p_access varchar2, p_comments varchar2) is
    l_name varchar2(255);
    l_pattern varchar2(600);
    l_method varchar2(10);
    l_old varchar2(100);
    l_count number;
  begin
    check_revision('PARAMETER',p_id,p_rev);
    require(trim(p_name) is not null,'Enter a parameter name.');
    select m.name,t.uri_template,h.method into l_name,l_pattern,l_method
      from user_ords_handlers h join user_ords_templates t on t.id=h.template_id
      join user_ords_modules m on m.id=t.module_id where h.id=p_handler;
    select count(*) into l_count from user_ords_parameters where handler_id=p_handler
      and (upper(name)=upper(p_name) or upper(bind_variable_name)=upper(p_bind))
      and (p_id is null or id<>p_id);
    require(l_count=0,'This name or bind variable is already in use.');
    if p_id is not null then
      select name into l_old from user_ords_parameters where id=p_id and handler_id=p_handler;
      if l_old<>p_name then omit_parameter(p_id); end if;
    end if;
    ords.define_parameter(l_name,l_pattern,l_method,p_name,p_bind,p_source,p_type,p_access,p_comments);
  end;

  function local_security_name(p_kind varchar2, p_id number) return varchar2 is
    l_name varchar2(255);
  begin
    if p_kind='ROLE' then
      select name into l_name from user_ords_roles
        where id=p_id and schema_id in (select id from user_ords_schemas);
    else
      select name into l_name from user_ords_privileges
        where id=p_id and schema_id in (select id from user_ords_schemas);
    end if;
    require(lower(l_name) not like 'oracle.%','ORDS-managed definitions are read-only.');
    return l_name;
  exception when no_data_found then
    raise_application_error(-20001,'Only local definitions can be edited.');
  end;

  procedure save_role(p_id number, p_rev varchar2, p_name varchar2) is
    l_old varchar2(255);
    l_count number;
  begin
    check_revision('ROLE',p_id,p_rev);
    require(trim(p_name) is not null and lower(p_name) not like 'oracle.%','Enter a non-reserved role name.');
    select count(*) into l_count from user_ords_roles where name=p_name and (p_id is null or id<>p_id);
    require(l_count=0,'Role already exists.');
    if p_id is null then
      ords.create_role(p_name);
    else
      l_old := local_security_name('ROLE',p_id);
      if l_old<>p_name then ords.rename_role(l_old,p_name); end if;
    end if;
  end;

  procedure save_privilege(p_id number, p_rev varchar2, p_name varchar2, p_label varchar2,
    p_description varchar2, p_comments varchar2, p_roles varchar2, p_modules varchar2, p_patterns varchar2) is
    l_old varchar2(255);
    l_roles owa.vc_arr;
    l_modules owa.vc_arr;
    l_patterns owa.vc_arr;
    l_ids apex_t_varchar2;
    l_count number;
  begin
    check_revision('PRIVILEGE',p_id,p_rev);
    require(trim(p_name) is not null and lower(p_name) not like 'oracle.%','Enter a non-reserved privilege name.');
    select count(*) into l_count from user_ords_privileges where name=p_name and (p_id is null or id<>p_id);
    require(l_count=0,'Privilege already exists.');
    l_ids := apex_string.split(p_roles,':');
    for i in 1..l_ids.count loop
      select name into l_roles(i) from user_ords_roles where id=to_number(l_ids(i));
    end loop;
    l_ids := apex_string.split(p_modules,':');
    for i in 1..l_ids.count loop
      select name into l_modules(i) from user_ords_modules where id=to_number(l_ids(i));
      select count(*) into l_count from user_ords_privilege_modules
        where module_id=to_number(l_ids(i)) and (p_id is null or privilege_id<>p_id);
      require(l_count=0,'A selected module already has a different privilege.');
    end loop;
    l_ids := apex_string.split(replace(p_patterns,chr(13)),chr(10));
    for i in 1..l_ids.count loop
      if trim(l_ids(i)) is not null then
        require(substr(trim(l_ids(i)),1,1)='/','Resource patterns must start with /.');
        l_patterns(l_patterns.count+1) := trim(l_ids(i));
      end if;
    end loop;
    if p_id is not null then
      l_old := local_security_name('PRIVILEGE',p_id);
      if l_old<>p_name then ords.rename_privilege(l_old,p_name); end if;
    end if;
    ords.define_privilege(p_name,l_roles,l_patterns,l_modules,p_label,p_description,p_comments);
  end;

  procedure save_object(p_id number, p_rev varchar2, p_object varchar2, p_alias varchar2, p_auth varchar2) is
    l_type varchar2(128);
    l_count number;
  begin
    check_revision('OBJECT',p_id,p_rev);
    require(p_auth in ('Y','N') and trim(p_alias) is not null,'Enter an alias and access policy.');
    require(upper(p_object) not in ('REST_WORKSHOP_API','REST_WORKSHOP_IMPORT'),'The administration package cannot be exposed.');
    select object_type into l_type from user_objects
      where object_name=p_object and object_type in ('TABLE','VIEW','PROCEDURE','FUNCTION','PACKAGE')
        and status='VALID' and generated='N';
    select count(*) into l_count from user_ords_enabled_objects
      where (parsing_object=p_object or lower(object_alias)=lower(p_alias)) and (p_id is null or id<>p_id);
    require(l_count=0,'This object or alias is already enabled.');
    if p_id is not null then
      select count(*) into l_count from user_ords_enabled_objects where id=p_id and parsing_object=p_object;
      require(l_count=1,'The selected database object changed.');
    end if;
    ords.enable_object(p_enabled=>true,p_object=>p_object,p_object_type=>l_type,
                       p_object_alias=>p_alias,p_auto_rest_auth=>p_auth='Y');
  end;

  procedure configure_schema(p_rev varchar2, p_alias varchar2, p_enabled varchar2, p_auth varchar2) is
    l_count number;
  begin
    check_revision('SCHEMA',null,p_rev);
    require(p_enabled in ('Y','N') and p_auth in ('Y','N'),'Choose both access settings.');
    require(regexp_like(p_alias,'^[a-zA-Z0-9][a-zA-Z0-9._-]*$'),'Use a single URL path segment for the schema alias.');
    select count(*) into l_count from user_ords_schemas where type<>'BASE_PATH';
    require(l_count=0,'Manage non-path URL mappings with ORDS.');
    ords.enable_schema(p_enabled=>p_enabled='Y',p_url_mapping_type=>'BASE_PATH',
                       p_url_mapping_pattern=>p_alias,p_auto_rest_auth=>p_auth='Y');
  end;

  procedure remove_entry(p_kind varchar2, p_id number, p_rev varchar2) is
    l_name varchar2(255);
    l_pattern varchar2(600);
    l_method varchar2(10);
    l_count number;
  begin
    require(p_id is not null,'Choose a definition to remove.');
    check_revision(p_kind,p_id,p_rev);
    case p_kind
      when 'MODULE' then
        check_dependencies(p_id);
        select name into l_name from user_ords_modules where id=p_id;
        ords.delete_module(l_name);
      when 'TEMPLATE' then
        check_dependencies(module_for('TEMPLATE',p_id),p_id);
        select m.name,t.uri_template into l_name,l_pattern from user_ords_templates t
          join user_ords_modules m on m.id=t.module_id where t.id=p_id;
        ords.delete_template(l_name,l_pattern);
      when 'HANDLER' then
        check_dependencies(module_for('HANDLER',p_id),null,p_id);
        select m.name,t.uri_template,h.method into l_name,l_pattern,l_method
          from user_ords_handlers h join user_ords_templates t on t.id=h.template_id
          join user_ords_modules m on m.id=t.module_id where h.id=p_id;
        ords.delete_handler(l_name,l_pattern,l_method);
      when 'PARAMETER' then omit_parameter(p_id);
      when 'ROLE' then
        l_name := local_security_name('ROLE',p_id);
        select count(*) into l_count from user_ords_privilege_roles where role_id=p_id;
        require(l_count=0,'Remove this role from privileges first.');
        select count(*) into l_count from user_ords_client_roles where role_id=p_id;
        require(l_count=0,'Remove this role from OAuth clients first.');
        ords.delete_role(l_name);
      when 'PRIVILEGE' then
        l_name := local_security_name('PRIVILEGE',p_id);
        select count(*) into l_count from user_ords_client_privileges where priv_id=p_id;
        require(l_count=0,'Remove this privilege from OAuth clients first.');
        ords.delete_privilege(l_name);
      when 'OBJECT' then
        select parsing_object into l_name from user_ords_enabled_objects where id=p_id;
        select count(*) into l_count from user_ords_par where object_id=p_id;
        require(l_count=0,'Remove pre-authenticated requests for this object first.');
        ords.drop_rest_for_object(l_name);
      else raise_application_error(-20001,'Unknown resource.');
    end case;
  end;

  procedure import_module(p_doc clob, p_id out number) is
    l_doc json_object_t;
    l_after clob;
    l_count number;
    l_name varchar2(255);
  begin
    select count(*) into l_count from dual where p_doc is json strict with unique keys;
    require(l_count=1,'Upload one valid REST Workshop JSON module.');
    l_doc := json_object_t.parse(p_doc);
    require(l_doc.get_string('format')='rest-workshop/1','Unsupported module document.');
    l_name := l_doc.get_string('name');
    p_id := null;
    save_module(p_id,null,l_name,l_doc.get_string('path'),l_doc.get_number('size'),
                'NOT_PUBLISHED',l_doc.get_string('origins'),l_doc.get_string('comments'));
    put_templates(l_name,l_doc.get_array('templates'));
    l_after := export_module_json(p_id);
    select count(*) into l_count from dual
      where json_equal(json_query(p_doc,'$.templates' returning clob),
                       json_query(l_after,'$.templates' returning clob));
    require(l_count=1,'Imported templates differ from the document. Check the source and ORDS version.');
  end;

  procedure install_sample(p_id out number) is
    l_tid number;
    l_hid number;
  begin
    p_id := null;
    save_module(p_id,null,'workshop.sample','/workshop-sample/',25,'NOT_PUBLISHED',null,'REST Workshop sample');
    save_template(l_tid,null,p_id,'greeting/:name',0,'HASH',null,'A single greeting');
    save_handler(l_hid,null,l_tid,'GET',ords.source_type_collection_item,
                 q'[select 'Hello, ' || :name as greeting from dual]',null,null,null,null);
  end;
end rest_workshop_api;
/
