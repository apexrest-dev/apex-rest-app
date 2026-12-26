import {checkJson, MAX_BYTES, bytes} from "./json.mjs";

const methods = ["GET", "POST", "PUT", "DELETE"];
const name = /^[A-Za-z_][\w$.-]*$/;
const invalid = message => { throw new Error(message); };
const trimSlashes = text => String(text || "").replace(/^\/+|\/+$/g, "");
const literal = s => {
  try { return decodeURIComponent(s); }
  catch { return invalid("Invalid URL encoding in the saved route."); }
};

export function routeSegments(pattern) {
  return String(pattern || "").replace(/^\/+/, "").split("/").map(segment => {
    if (segment === "*") return [{key: "wildcard", multi: true, optional: true}];
    if (segment.startsWith(":")) {
      const suffix = /[?*+]$/.exec(segment)?.[0];
      const keys = segment.slice(1, suffix ? -1 : undefined).split(",");
      if (keys.some(key => !name.test(key))) invalid("Unsupported named parameter in " + segment);
      return keys.map(key => ({key, multi: suffix === "*" || suffix === "+", optional: suffix === "?"}));
    }
    const match = /^\{([A-Za-z_][\w$.-]*)(\*)?\}$/.exec(segment);
    if (match) return [{key: match[1], multi: !!match[2]}];
    if (/[{}?#*]/.test(segment)) invalid("This URI template needs a manually composed request.");
    return [{text: literal(segment)}];
  });
}

export function pathInputs(pattern) {
  const values = new Map();
  for (const token of routeSegments(pattern).flat()) {
    if (token.key && !values.has(token.key)) values.set(token.key, token);
  }
  return [...values.values()];
}

function encodePart(value) {
  // Avoid ambiguous paths after decoding at a proxy or ORDS.
  if (/^\.{1,2}$/.test(value) || /[/\\;\x00-\x1f\x7f]|%[a-f0-9]{2}/i.test(value)) {
    invalid("Path segments cannot contain slashes, dot segments, control characters, semicolons or nested escapes.");
  }
  return encodeURIComponent(value).replace(/[!'()*]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase());
}

export function buildUrl(route, path, query, origin) {
  if (!route.alias || route.schemaType !== "BASE_PATH") invalid("A schema with an ORDS base path is required.");
  const gateway = new URL(route.gateway, origin);
  if (!/^https?:$/.test(gateway.protocol) || gateway.origin !== origin || gateway.username || gateway.password ||
      gateway.search || gateway.hash) invalid("The ORDS gateway must match this site's origin.");
  const prefix = gateway.pathname.replace(/\/+$/, "") + "/" + encodePart(route.alias) + "/";
  const base = trimSlashes(route.base);
  const modulePath = base ? base.split("/").map(s => encodePart(literal(s))).join("/") + "/" : "";
  const parts = routeSegments(route.pattern).map(group => group.map(token => {
    if ("text" in token) return encodePart(token.text);
    const val = path.get(token.key) || "";
    if (!val && !token.optional) invalid("Enter a value for " + token.key + ".");
    if (token.multi) return val.split("/").map(encodePart).join("/");
    return encodePart(val);
  }).join(","));
  const url = new URL(prefix + modulePath + parts.join("/"), gateway);
  if (url.origin !== origin || !url.pathname.startsWith(prefix + modulePath) || url.pathname.includes("//")) {
    invalid("Invalid module path.");
  }
  for (const [k,v] of query) {
    if (!k && !v) continue;
    if (!k.trim()) invalid("Give each query parameter a name.");
    if (/^(_method|x-http-method-override)$/i.test(k.trim())) invalid("Method overrides are not supported.");
    url.searchParams.append(k.trim(), v);
  }
  return url.href;
}

export function canSend(route) {
  if (route.status !== "PUBLISHED") return "Unpublished. Preview and copy the request here. Publish the module to send it.";
  if (route.schemaStatus !== "ENABLED") return "Enable REST access to this schema to send requests.";
  if (route.schemaType !== "BASE_PATH") return "Sending requires a base-path schema.";
  if (!methods.includes(route.method)) return "This HTTP method is not supported.";
  return "";
}

export function compileRequest(route, form, origin) {
  if (!methods.includes(route.method)) invalid("Choose a supported method.");
  const url = buildUrl(route, form.path, form.query, origin);
  const headers = new Headers();
  for (const [key, val] of form.headers) {
    if (!key && !val) continue;
    const k = key.trim().toLowerCase();
    if (!/^[!#$%&'*+.^_`|~\w-]+$/.test(k)) invalid("Check the HTTP header name.");
    if (/^(proxy-|sec-|access-control-|x-forwarded-|x-apex-|x-ords-|x-http-method|x-method-override|x-original-url|x-rewrite-url)/.test(k) ||
        /^(authorization|host|cookie2?|set-cookie|origin|referer|forwarded|connection|content-length|content-type|expect|upgrade|transfer-encoding|accept-encoding|keep-alive|te|trailer|via|user-agent|range)$/.test(k)) {
      invalid("Use the dedicated fields for credentials and content type. Browser and override headers are reserved.");
    }
    if (headers.has(k)) invalid("Duplicate header " + key + ".");
    if (/[^\t\x20-\x7e\x80-\xff]/.test(val)) invalid("Invalid header value for " + key + ".");
    if (val) headers.set(k, val);
  }
  if (!headers.has("Accept")) headers.set("Accept", "application/json");
  if (form.bearer) {
    const target = new URL(url);
    if (target.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname)) {
      invalid("Bearer authentication requires HTTPS or a loopback host.");
    }
    if (!/^[\w.~+/-]+=*$/.test(form.bearer)) invalid("Enter just the bearer token, without the Bearer prefix.");
    headers.set("Authorization", "Bearer " + form.bearer);
  }
  let body;
  if (route.method !== "GET" && form.body) {
    if (bytes(form.body) > MAX_BYTES) invalid("Limit the request to 2 MiB.");
    if (!/^[\w.+-]+\/[\w.+-]+$/.test(form.contentType)) invalid("Provide a MIME type such as application/json.");
    if (/(?:\/|\+)json$/i.test(form.contentType)) {
      const status = checkJson(form.body);
      if (!status.ok) invalid(status.message);
    }
    body = form.body;
    headers.set("Content-Type", form.contentType);
  }
  return {method: route.method, url, headers, body};
}

const shellQuote = str => "'" + str.replaceAll("'", "'\\''") + "'";

export function curlCommand(req) {
  const args = ["curl --globoff --request " + req.method, "--url " + shellQuote(req.url)];
  for (const [k,v] of req.headers) {
    const value = k === "authorization" ? "Bearer <TOKEN>" :
      ["content-type","accept"].includes(k) ? v : "<VALUE>";
    args.push("--header " + shellQuote(k + ": " + value));
  }
  if (req.body !== undefined) args.push("--data-raw " + shellQuote(req.body));
  return args.join(" \\\n  ");
}

// Only the browser calls the saved route. No APEX/ORDS session cookies,
// browser authentication or APEX page URL should be forwarded.
export async function sendRequest(route, form, origin, signal) {
  const blocked = canSend(route);
  if (blocked) invalid(blocked);
  const {url, method, headers, body} = compileRequest(route, form, origin);
  return fetch(url, {method, headers, body, signal, mode: "same-origin", credentials: "omit",
    cache: "no-store", referrerPolicy: "no-referrer", redirect: "error"});
}

export async function readBody(response, max = MAX_BYTES) {
  const reader = response.body?.getReader();
  if (!reader) return {size: 0, text: "", truncated: false, data: new Blob()};
  const chunks = [];
  let size = 0, truncated = false;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      if (size + value.length > max) {
        chunks.push(value.slice(0, max - size));
        size = max;
        truncated = true;
        await reader.cancel();
        break;
      }
      size += value.length;
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const data = new Blob(chunks, {type: "application/octet-stream"});
  const mime = (response.headers.get("content-type") || "text/plain").split(";")[0];
  const text = /^(text\/|.*(?:json|xml|javascript|x-www-form-urlencoded)$)/i.test(mime) ? await data.text() : null;
  return {size, truncated, data, text};
}
