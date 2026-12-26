"""Print SQLcl input to parse the authored queries and process blocks without executing them."""
from pathlib import Path
import re

app = Path(__file__).resolve().parents[1] / "app/src/apex/rest-workshop"
print("""whenever sqlerror exit failure rollback
set define off serveroutput on size unlimited sqlblanklines on
declare
  failures number := 0;
  total number := 0;
  procedure inspect(label varchar2, source_text varchar2) is
    cur integer := dbms_sql.open_cursor;
  begin
    total := total+1;
    dbms_sql.parse(cur,source_text,dbms_sql.native);
    dbms_sql.close_cursor(cur);
  exception when others then
    failures := failures+1;
    dbms_output.put_line(label||' '||sqlerrm);
    if dbms_sql.is_open(cur) then dbms_sql.close_cursor(cur); end if;
  end;
begin""")
for path in sorted(app.rglob("*.apx")):
    text = path.read_text()
    for match in re.finditer(
        r"^ *`{3}(sql|plsql)[ \t]*\n(.*?)^ *`{3}|^ *(sqlQuery|plsqlCode|upgradeWhenSqlQuery): +([^\n]+)",
        text, re.M | re.S,
    ):
        lang, source, kind, inline = match.groups()
        if inline:
            lang, source = "plsql" if kind == "plsqlCode" else "sql", inline
        source = source.strip()
        if lang == "plsql" and source.startswith(":"):
            source = "begin " + source + " end;"
        if path.name == "authorizations.apx":
            source = "declare function auth return boolean is begin " + source + " end; begin null; end;"
        if lang == "sql" and not re.match(r"(?i)^(select|with)\s", source):
            raise ValueError(f"Only SELECT queries may be parsed: {path.name}")
        if lang == "plsql" and not re.match(r"(?i)^(declare|begin)\s", source):
            raise ValueError(f"Only PL/SQL blocks may be parsed: {path.name}")
        if "~'" in source:
            raise ValueError("Change the quote delimiter")
        line = text.count("\n", 0, match.start()) + (1 if inline else 2)
        print(f"  inspect('{path.name} line {line}',q'~{source}~');")
print("""  dbms_output.put_line(total||' parse checks, '||failures||' failures');
  if failures>0 or total=0 then raise_application_error(-20503,'SQL and PL/SQL parse checks failed'); end if;
end;
/
rollback;
""")
