import test from "node:test";
import assert from "node:assert/strict";
import {pathInputs,buildUrl,compileRequest,curlCommand,sendRequest,readBody,canSend} from "../editor/src/request.mjs";

const origin = "http://localhost:8080";
const route = {gateway:origin+"/ords/",alias:"dev",base:"/orders/",pattern:"item/:id",
  schemaType:"BASE_PATH",schemaStatus:"ENABLED",status:"PUBLISHED",method:"GET"};
const form = {path:new Map([["id","123"]]),query:[],headers:[],contentType:"application/json",body:""};
const toUrl = (pattern, variables = {}, query = []) =>
  buildUrl({...route,pattern},new Map(Object.entries(variables)),query,origin);
const prefix = origin+"/ords/dev/orders/";

test("encode values in saved URI templates without changing the route or query",()=>{
  assert.equal(toUrl("/",{}),prefix);
  assert.equal(toUrl("orders/{id}",{id:"A ?#"}),prefix+"orders/A%20%3F%23");
  assert.equal(toUrl("hello/:name",{name:"Київ"},[["lang","uk"],["tag","a+b"],["tag","a b"]]),
    prefix+"hello/%D0%9A%D0%B8%D1%97%D0%B2?lang=uk&tag=a%2Bb&tag=a+b");
  assert.equal(toUrl("books/:title,author",{title:"a,b",author:"X"}),prefix+"books/a%2Cb,X");
  assert.equal(toUrl("item/:id?"),prefix+"item/");
  assert.equal(toUrl("item/:path*",{path:"a/b"}),prefix+"item/a/b");
  assert.equal(toUrl("docs/*",{wildcard:"en/help"}),prefix+"docs/en/help");
  assert.deepEqual(pathInputs("a/:key/b/:key").map(p=>p.key),["key"]);
  assert.throws(()=>toUrl("item/:id"),/Enter a value/);
  assert.throws(()=>toUrl("item/a{key}"),/manually/);
});

test("enforce the configured origin, schema and module path",()=>{
  for (const id of ["..",".","a/b","a\\b","%2f","b;c","\n"]) {
    assert.throws(()=>toUrl("item/:id",{id}));
  }
  for (const change of [{alias:"../other"},{gateway:"https://other.invalid/ords/"},{base:"/orders/%2E%2E/"},
      {gateway:"http://user@localhost:8080/ords/"},{pattern:"item/%2F"},{schemaType:"BASE_URL"}]) {
    assert.throws(()=>buildUrl({...route,...change},form.path,[],origin));
  }
  assert.throws(()=>toUrl("items",{},[["_method","PUT"]]),/overrides/);
  assert.throws(()=>toUrl("items",{},[["","value"]]),/name/);
});

test("block reserved headers, duplicates and invalid values",()=>{
  for (const name of ["Cookie","Host","Authorization","Content-Type","X-HTTP-Method-Override",
    "Proxy-Authorization","X-Forwarded-For","Sec-Fetch-Site","Origin","Content-Length","bad key"]) {
    assert.throws(()=>compileRequest(route,{...form,headers:[[name,"v"]]},origin));
  }
  assert.throws(()=>compileRequest(route,{...form,headers:[["X-A","a"],["x-A","b"]]},origin),/Duplicate/);
  assert.throws(()=>compileRequest(route,{...form,headers:[["X-A","a\nb"]]},origin),/Invalid header/);
  assert.throws(()=>compileRequest(route,{...form,bearer:"Bearer value"},origin),/prefix/);
  assert.throws(()=>compileRequest({...route,gateway:"http://dev.invalid/ords/"},{...form,bearer:"test"},"http://dev.invalid"),/HTTPS/);
});

test("cURL quotes request data, omits actual tokens and masks custom headers",()=>{
  const body = JSON.stringify({city:"L'Aquila"});
  const req = compileRequest({...route,method:"POST"},{...form,body,bearer:"discard-me",headers:[["X-Key","private"]]},origin);
  const curl = curlCommand(req);
  assert.equal(req.headers.get("authorization"),"Bearer discard-me");
  assert.equal(req.headers.get("content-type"),"application/json");
  assert.ok(curl.includes("'\\''"));
  assert.ok(curl.includes("--data-raw"));
  assert.ok(curl.includes("<TOKEN>") && curl.includes("<VALUE>"));
  assert.doesNotMatch(curl,/discard-me|private/);
});

test("send JSON only after validating it and omit bodies on GET",()=>{
  const post = {...route,method:"POST"};
  assert.throws(()=>compileRequest(post,{...form,body:"{"},origin),/Invalid JSON/);
  assert.throws(()=>compileRequest(post,{...form,body:"x",contentType:"application/problem+json"},origin),/Invalid JSON/);
  assert.equal(compileRequest(post,{...form,body:"abc",contentType:"text/plain"},origin).body,"abc");
  assert.equal(compileRequest(route,{...form,body:"{"},origin).body,undefined);
  assert.equal(compileRequest(post,form,origin).headers.has("content-type"),false);
});

test("disabled schemas, unknown methods and unpublished handlers never call fetch",async t=>{
  const mock=t.mock.method(globalThis,"fetch",async()=>new Response("{}"));
  for (const patch of [{schemaStatus:"DISABLED"},{method:"TRACE"},{status:"NOT_PUBLISHED"},{schemaType:"BASE_URL"}]) {
    const target={...route,...patch};
    assert.ok(canSend(target));
    await assert.rejects(sendRequest(target,form,origin));
  }
  assert.equal(mock.mock.callCount(),0);
  assert.equal(canSend(route),"");
  assert.ok(curlCommand(compileRequest({...route,status:"NOT_PUBLISHED"},form,origin)).includes(prefix));
});

test("browser transfer omits ambient credentials, caches, referrers and redirects",async t=>{
  const mock=t.mock.method(globalThis,"fetch",async()=>new Response("{}"));
  const signal=new AbortController().signal;
  await sendRequest(route,form,origin,signal);
  const [url,options]=mock.mock.calls[0].arguments;
  assert.equal(url,prefix+"item/123");
  assert.equal(options.signal,signal);
  assert.equal(options.credentials,"omit");
  assert.equal(options.mode,"same-origin");
  assert.equal(options.redirect,"error");
  assert.equal(options.referrerPolicy,"no-referrer");
  assert.equal(options.cache,"no-store");
});

test("stream results within a decoded-size budget and distinguish text from binary",async()=>{
  const body=await readBody(new Response("Київ"),8);
  assert.equal(body.size,8);
  assert.equal(body.text,"Київ");
  assert.equal(body.truncated,false);
  const partial=await readBody(new Response("abcdef"),3);
  assert.equal(partial.size,3);
  assert.equal(partial.text,"abc");
  assert.equal(partial.truncated,true);
  const data=await readBody(new Response(new Uint8Array([0,2,4]),{headers:{"Content-Type":"application/octet-stream"}}));
  assert.equal(data.text,null);
  assert.equal(data.data.size,3);
  assert.equal((await readBody(new Response(null,{status:204}))).size,0);
});
