import test from "node:test";
import assert from "node:assert/strict";
import {checkJson, formatJson, selectedJson, MAX_BYTES} from "../editor/src/json.mjs";
import {prepareChecks, runChecks, parsePath} from "../editor/src/checks.mjs";
import {scanBinds, queryHints} from "../editor/src/binds.mjs";

test("formatting keeps Oracle integers, exact exponents, key order and duplicate keys", () => {
  const raw = '{"2":9007199254740993,"1":-2.1000E+03,"tags":[],"same":{},"same":null}';
  assert.equal(formatJson(formatJson(raw), true),raw);
  assert.equal(formatJson('{}'),"{}");
  assert.equal(formatJson('[" ",{},true,false,null]'), '[\n  " ",\n  {},\n  true,\n  false,\n  null\n]');
});

test("commas, braces, escaped quotes, unicode and slash escapes inside strings survive", () => {
  const raw = String.raw`{"Київ":"  , } \" \\ \t \n \u03bb \/ ","n":-0}`;
  assert.equal(formatJson(formatJson(raw),true), raw);
  assert.equal(formatJson(' \r\n " " '), '" "');
});

test("validate before formatting and limit pathological indentation", () => {
  assert.equal(checkJson("{\n  \"x\": }").line,2);
  assert.equal(checkJson("null").kind,"null");
  assert.equal(checkJson('{"a":1}').count,1);
  assert.throws(() => formatJson('{"k": }'),/Invalid JSON/);
  assert.throws(() => formatJson(""),/Enter a JSON/);
  assert.throws(() => formatJson('"' + "x".repeat(MAX_BYTES) + '"'),/2 MiB/);
  assert.throws(() => formatJson("[".repeat(2000)+"]".repeat(2000)), /4 MiB/);
});

test("select a nested value by position and copy its lossless path", () => {
  const text = '{"a/b~":[0,null,{"a.b\\\"":9007199254740993}]}';
  const located = selectedJson(text,text.indexOf("900"));
  assert.equal(located.pointer,'/a~1b~0/2/a.b"');
  assert.equal(located.jsonPath,'$["a/b~"][2]["a.b\\""]');
  assert.equal(text.slice(located.from,located.to),"9007199254740993");
  assert.equal(selectedJson(text,text.indexOf("null")).jsonPath,'$["a/b~"][1]');
  assert.equal(selectedJson(text,0).jsonPath,"$");
  assert.deepEqual(parsePath(located.jsonPath),["a/b~",2,'a.b"']);
});

test("SQL bind hints exclude Oracle quoted literals, identifiers, comments and assignments", () => {
  const source = `declare
    l_data clob := :body_text;
    l_tag varchar2(99) := q'[ John's :ignore ]';
    l_note varchar2(99) := 'Don''t bind :literal';
    begin
      -- :line_comment
      select ":column" into l_tag from dual where :Name is not null;
      /* :block_comment */
      :status_code := 201;
      p(:name, :X_Request);
    end;`;
  const binds = scanBinds(source);
  assert.deepEqual(binds.map(b=>b.label),["body_text","Name","status_code","X_Request"]);
  assert.deepEqual(binds.map(b=>b.implicit),[true,false,true,false]);
  for (const b of binds) assert.equal(source[b.at],":");
});

test("only additional named GET inputs are suggested", () => {
  const route = {type:"json/item",method:"GET",source:"select :id, :trace_header, :current_user, :Lang, :lang, :fetch_offset from dual",
    params:[{name:"X-Trace",bind:"TRACE_HEADER"}]};
  const path = new Map([["id","123"]]);
  assert.deepEqual(queryHints(route,path),["Lang"]);
  assert.deepEqual(queryHints({...route,method:"POST"},path),[]);
  assert.deepEqual(queryHints({...route,type:"mle/javascript"},path),[]);
});

test("status and JSON path assertions retain numeric precision and JSON scalar type", () => {
  const data = {text:'{"items":[{"id":9007199254740993,"next":null,"city":"Київ"}]}'};
  const check = (path,expected) => runChecks(prepareChecks({status:"200",path,expected}),200,data).map(r=>r.pass);
  assert.deepEqual(check("$.items[0].id","9007199254740993"), [true,true]);
  assert.deepEqual(check("$.items[0].id","9007199254740992"), [true,false]);
  assert.deepEqual(check("$.items[0].next",""), [true,true]);
  assert.deepEqual(check("$.items[0].next",'"null"'), [true,false]);
  assert.deepEqual(check("$.items[0].city",'"Київ"'), [true,true]);
  assert.deepEqual(check("$.missing",""), [true,false]);
  assert.deepEqual(check("$.items[0]",'{"id":9007199254740993, "next": null, "city":"Київ"}'), [true,true]);
  assert.deepEqual(check("$.toString",""),[true,false]);
  assert.deepEqual(runChecks({status:"200"},404,data).map(r=>r.pass),[false]);
  assert.deepEqual(runChecks({},200,data),[]);
});

test("invalid checks never execute expressions or ignore ambiguous values", () => {
  for (const s of ["$.items[*]", "$.items[foo()]", "$.items[-1]", "name", "$.()", "$[01]"]) {
    assert.throws(()=>parsePath(s),/JSON path/);
  }
  assert.throws(()=>prepareChecks({status:"800"}),/status/);
  assert.throws(()=>prepareChecks({expected:"true"}),/path/);
  assert.throws(()=>prepareChecks({path:"$.k",expected:"unquoted"}),/double quotes/);
  const c = prepareChecks({path:"$.key"});
  for (const data of [{text:'{"key":1,"key":2}'},{text:null},{text:"<body>"},{text:'{"key":123}',truncated:true}]) {
    assert.equal(runChecks(c,200,data)[0].pass,false);
  }
});

test("implicit ORDS names are case-sensitive and spelling mistakes stay out of query hints",()=>{
  const source = "select :current_user, :CURRENT_USER, :Lang, :lang, :BODY_TEXT, :body_json from dual";
  assert.deepEqual(scanBinds(source).filter(b=>b.implicit).map(b=>b.label),["current_user","body_json"]);
  assert.deepEqual(scanBinds(source).filter(b=>b.caseMismatch).map(b=>b.label),["CURRENT_USER","BODY_TEXT"]);
  assert.deepEqual(queryHints({method:"GET",source,params:[]},new Map()),["Lang"]);
});
