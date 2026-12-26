import test from "node:test";
import assert from "node:assert/strict";
import {parLink,remaining,timeLeft,clientChange,profileOf,canIssue,tokenEndpoint} from "../editor/src/access-model.mjs";

const origin = "https://api.example.test";
const relative = "test/_/par/example/orders/:id";
test("PAR URLs use the actual ORDS context and keep URI parameters", () => {
  assert.equal(parLink("/service/ords/",relative,origin),origin+"/service/ords/"+relative);
  assert.equal(parLink(origin+"/ords","/"+relative,origin),origin+"/ords/"+relative);
});

test("PARs never cross origins or escape their path", () => {
  for (const gateway of ["https://other.example.test/","//external.invalid/","http://api.example.test/",
                         "https://name@api.example.test/ords","/ords/?x","/ords/#x"]) {
    assert.throws(() => parLink(gateway,relative,origin));
  }
  for (const path of ["https://external.test/"+relative,"//"+relative,relative+"/..",relative+"/%2e.",
                      "not-a-par", "test/_/par//path",relative+"\\test",relative+"#path"]) {
    assert.throws(() => parLink("/ords/",path,origin));
  }
});

test("expiration updates from elapsed time even after timer throttling", () => {
  assert.equal(remaining(60,-5),60);
  assert.equal(remaining(60,501),60);
  assert.equal(remaining(60,59999),1);
  assert.equal(remaining(60,90000),0);
  assert.equal(timeLeft(0),"Expired");
  assert.equal(timeLeft(90),"1m 30s left");
  assert.equal(timeLeft(3601),"1h 0m left");
  assert.equal(timeLeft(86400),"1d 0h left");
});

const fields = {profile:"machine",name:" Test ",email:"dev@example.test",support:"",
  redirect:"https://example.test/return",description:"Description",origins:"https://test.dev, https://test.org",
  tokenDuration:"120",refreshDuration:"600",codeDuration:"300"};
test("confidential service registration excludes browser-only fields and credentials", () => {
  const change = clientChange(undefined,{...fields,secret:"forbidden"},["412"],[]);
  assert.equal(change.flow,"client_credentials");
  assert.equal(change.auth,"CLIENT_SECRET_BASIC");
  assert.equal(change.name,"Test");
  assert.equal(change.redirect,"");
  assert.equal(change.refreshDuration,"");
  assert.equal(change.origins,"https://test.dev,https://test.org");
  assert.deepEqual(change.roles,["412"]);
  assert(!("secret" in change));
  assert.equal(profileOf(change)[0],"machine");
});

test("public and confidential authorization code profiles stay distinct", () => {
  const large = "9999999999999999999991";
  for (const profile of ["web","public"]) {
    const change = clientChange({id:large,rev:"rev1"},{...fields,profile},[],[large]);
    assert.equal(change.id,large);
    assert.deepEqual(change.privileges,[large]);
    assert.equal(change.rev,"rev1");
    assert.equal(change.flow,"authorization_code");
    assert.equal(change.auth,profile==="web" ? "CLIENT_SECRET_BASIC" : "NONE");
    assert.equal(change.redirect,fields.redirect);
    assert.equal(change.refreshDuration,"600");
    assert.equal(profileOf(change)[0],profile);
  }
  assert.equal(profileOf({flow:"other"}),undefined);
});

test("issuing credentials in the UI requires HTTPS or a loopback host", () => {
  for (const host of ["http://localhost:8080","http://127.0.0.1:8080","http://[::1]:8080",origin]) assert(canIssue(host));
  assert(!canIssue("http://intranet.example"));
  assert(!canIssue("http://localhost.example.com"));
  assert(!canIssue("http://localhost@example.com/"));
});

test("token endpoint respects the schema and rejects unrelated gateway origins", () => {
  assert.equal(tokenEndpoint("/opt/ords/","dev-1",origin),origin+"/opt/ords/dev-1/oauth/token");
  for (const alias of ["","..","/test","name#x","?bad","dev/test"]) {
    assert.equal(tokenEndpoint("/ords/",alias,origin),"");
  }
  assert.equal(tokenEndpoint("https://external.test/ords/","dev",origin),"");
  assert.equal(tokenEndpoint("/ords/","dev","http://intranet.example"),"");
});
