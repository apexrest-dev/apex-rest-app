create or replace package rest_workshop_import authid current_user as
  -- Recognizes the literal, single-module subset of ORDS_EXPORT. No SQL evaluation.
  procedure read_sql(p_file clob, p_id out number);
end rest_workshop_import;
/

create or replace package body rest_workshop_import as
  procedure read_sql(p_file clob, p_id out number) is
    type arg_list is table of clob index by varchar2(64);
    args arg_list;
    pos pls_integer := 1;
    total pls_integer := dbms_lob.getlength(p_file);
    tok varchar2(128);
    operation varchar2(64);
    mod_name varchar2(255);
    uri varchar2(600);
    method varchar2(10);
    tpl_id number;
    handler_id number;
    seen_origins boolean := false;

    procedure expect(ok boolean, message varchar2) is
    begin
      if ok then return; end if;
      raise_application_error(-20001,message||' (offset '||pos||').');
    end;

    -- Offsets into the database CLOB are UTF-16 code units, even for
    -- supplementary characters in SQL literals. Tokens outside strings are ASCII.
    procedure advance is
      chunk varchar2(512);
      skip pls_integer;
    begin
      tok := null;
      while pos<=total loop
        chunk := dbms_lob.substr(p_file,128,pos);
        if substr(chunk,1,2)='--' then
          skip := dbms_lob.instr(p_file,chr(10),pos+2);
          pos := case when skip=0 then total+1 else skip+1 end;
        elsif regexp_like(chunk,'^[[:space:]]') then
          pos := pos + length2(regexp_substr(chunk,'^[[:space:]]+'));
        else
          tok := upper(regexp_substr(chunk,'^([a-zA-Z0-9_]+|=>|[|][|]|.)'));
          expect(tok is not null,'Invalid token');
          pos := pos + length2(tok);
          return;
        end if;
      end loop;
    end;

    procedure eat(expected varchar2) is
    begin
      expect(tok=expected,'Expected '||expected||' in an ORDS module export');
      advance;
    end;

    function literal return clob is
      value_text clob;
      segment clob;
      closing pls_integer;
      start_at pls_integer;
    begin
      if tok='NULL' then
        advance;
        return null;
      elsif regexp_like(tok,'^[[:digit:]]+$') then
        value_text := tok;
        advance;
        return value_text;
      end if;
      loop
        expect(tok='''','Only quoted literals, integers and NULL are allowed');
        start_at := pos;
        loop
          closing := dbms_lob.instr(p_file,'''',pos);
          expect(closing>0,'Unterminated string');
          pos := closing+1;
          exit when pos>total or dbms_lob.substr(p_file,1,pos)<>'''';
          pos := pos+1;
        end loop;
        if closing>start_at then
          dbms_lob.createtemporary(segment,true,dbms_lob.call);
          dbms_lob.copy(segment,p_file,closing-start_at,1,start_at);
          value_text := value_text || replace(segment,'''''','''');
          dbms_lob.freetemporary(segment);
        end if;
        advance;
        exit when tok is null or tok<>'||';
        advance;
      end loop;
      return value_text;
    end;

    procedure arguments(allowed varchar2) is
      k varchar2(64);
    begin
      args.delete;
      eat('(');
      loop
        k := tok;
        expect(k is not null and instr(' '||allowed||' ',' '||k||' ')>0,'Unexpected argument');
        expect(not args.exists(k),'Duplicate argument');
        advance;
        eat('=>');
        args(k) := literal;
        exit when tok is null or tok<>',';
        advance;
      end loop;
      eat(')');
      eat(';');
    end;

    function arg(k varchar2, fallback varchar2 default null) return varchar2 is
    begin
      if not args.exists(k) then return fallback; end if;
      expect(nvl(dbms_lob.getlength(args(k)),0)<=4000,'Argument is too long');
      return dbms_lob.substr(args(k),4000,1);
    end;

    function int_arg(k varchar2, fallback number default null) return number is
      s varchar2(4000) := arg(k);
    begin
      if s is null then return fallback; end if;
      expect(regexp_like(s,'^[[:digit:]]{1,10}$'),'Expected a nonnegative integer');
      return to_number(s);
    end;

    procedure same_module is
    begin
      expect(p_id is not null and arg('P_MODULE_NAME')=mod_name,'Unexpected module reference');
    end;

    procedure read_call is
    begin
      eat('ORDS');
      eat('.');
      operation := tok;
      advance;
      case operation
        when 'DEFINE_MODULE' then
          expect(p_id is null,'Upload only one new module at a time');
          arguments('P_MODULE_NAME P_BASE_PATH P_ITEMS_PER_PAGE P_STATUS P_COMMENTS');
          mod_name := arg('P_MODULE_NAME');
          rest_workshop_api.save_module(p_id,null,mod_name,arg('P_BASE_PATH'),
            int_arg('P_ITEMS_PER_PAGE',25),'NOT_PUBLISHED',null,arg('P_COMMENTS'));
        when 'SET_MODULE_ORIGINS_ALLOWED' then
          arguments('P_MODULE_NAME P_ORIGINS_ALLOWED');
          same_module;
          expect(not seen_origins,'Duplicate origin policy');
          ords.set_module_origins_allowed(mod_name,arg('P_ORIGINS_ALLOWED'));
          seen_origins := true;
        when 'DEFINE_TEMPLATE' then
          arguments('P_MODULE_NAME P_PATTERN P_PRIORITY P_ETAG_TYPE P_ETAG_QUERY P_COMMENTS');
          same_module;
          tpl_id := null;
          handler_id := null;
          uri := arg('P_PATTERN');
          rest_workshop_api.save_template(tpl_id,null,p_id,uri,int_arg('P_PRIORITY',0),
            arg('P_ETAG_TYPE','HASH'),arg('P_ETAG_QUERY'),arg('P_COMMENTS'));
        when 'DEFINE_HANDLER' then
          arguments('P_MODULE_NAME P_PATTERN P_METHOD P_SOURCE_TYPE P_ITEMS_PER_PAGE P_MIMES_ALLOWED P_MLE_ENV_NAME P_COMMENTS P_SOURCE');
          same_module;
          expect(tpl_id is not null and arg('P_PATTERN')=uri,'Unexpected template reference');
          expect(args.exists('P_SOURCE'),'Handler source is required');
          handler_id := null;
          method := arg('P_METHOD','GET');
          rest_workshop_api.save_handler(handler_id,null,tpl_id,method,arg('P_SOURCE_TYPE','json/collection'),
            args('P_SOURCE'),int_arg('P_ITEMS_PER_PAGE'),arg('P_MIMES_ALLOWED'),arg('P_MLE_ENV_NAME'),arg('P_COMMENTS'));
        when 'DEFINE_PARAMETER' then
          arguments('P_MODULE_NAME P_PATTERN P_METHOD P_NAME P_BIND_VARIABLE_NAME P_SOURCE_TYPE P_PARAM_TYPE P_ACCESS_METHOD P_COMMENTS');
          same_module;
          expect(handler_id is not null and arg('P_PATTERN')=uri and arg('P_METHOD')=method,
                 'Unexpected handler reference');
          rest_workshop_api.save_parameter(null,null,handler_id,arg('P_NAME'),arg('P_BIND_VARIABLE_NAME'),
            arg('P_SOURCE_TYPE','HEADER'),arg('P_PARAM_TYPE','STRING'),arg('P_ACCESS_METHOD','IN'),arg('P_COMMENTS'));
        else
          expect(false,'Export one module without schema settings, privileges or client definitions');
      end case;
    end;
  begin
    savepoint rw_import_module;
    p_id := null;
    advance;
    if tok='SET' then
      eat('SET'); eat('DEFINE'); eat('OFF');
      if tok=';' then advance; end if;
    end if;
    if tok='DECLARE' then
      eat('DECLARE');
      while tok in ('L_ROLES','L_MODULES','L_PATTERNS') loop
        advance;
        eat('OWA'); eat('.'); eat('VC_ARR'); eat(';');
      end loop;
    end if;
    eat('BEGIN');
    while tok='ORDS' loop read_call; end loop;
    expect(p_id is not null,'Expected a module definition');
    if tok='COMMIT' then eat('COMMIT'); eat(';'); end if;
    if tok='EXCEPTION' then
      eat('EXCEPTION'); eat('WHEN'); eat('OTHERS'); eat('THEN');
      eat('ROLLBACK'); eat(';'); eat('RAISE'); eat(';');
    end if;
    eat('END');
    if tok=';' then advance; end if;
    if tok='/' then advance; end if;
    expect(tok is null,'Unexpected input after the module export');
  exception when others then
    rollback to rw_import_module;
    raise;
  end;
end rest_workshop_import;
/
