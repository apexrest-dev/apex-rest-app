// A PAR is a bearer credential. Never resolve a supplied URL against another origin.
export function parLink(gateway, uri, origin) {
  const base = new URL(gateway, origin);
  const relative = String(uri || "").replace(/^\//, "");
  const path = base.pathname.replace(/\/+$/, "") + "/";
  if (!/^https?:$/.test(base.protocol) || base.origin !== origin || base.username || base.password ||
      base.search || base.hash || !/^[^:/\\?#]+\/_\/par\/[^/\\?#]+\//.test(relative) ||
      /[\x00-\x20\\#]/.test(relative) || /(^|\/)(?:\.|%2e){1,2}(?:\/|$)/i.test(relative)) {
    throw new Error("Check the ORDS base path.");
  }
  return base.origin + path + relative;
}

export function canIssue(origin) {
  const {protocol,hostname} = new URL(origin);
  return protocol === "https:" || (protocol === "http:" && ["localhost","127.0.0.1","[::1]"].includes(hostname));
}

export function tokenEndpoint(gateway, alias, origin) {
  if (!gateway || !alias || !/^[a-z0-9][a-z0-9._-]*$/i.test(alias)) return "";
  try {
    const base = new URL(gateway,origin);
    if (!canIssue(origin) || base.origin !== origin || base.username || base.password || base.search || base.hash) return "";
    return origin + base.pathname.replace(/\/+$/,"") + "/" + alias + "/oauth/token";
  } catch { return ""; }
}

export function remaining(seconds, elapsedMs) {
  return Math.max(0, Math.ceil(seconds - Math.max(0, elapsedMs) / 1000));
}

export function timeLeft(seconds) {
  if (!seconds) return "Expired";
  const minutes = Math.floor(seconds/60), hours = Math.floor(minutes/60);
  if (hours >= 24) return Math.floor(hours/24) + "d " + (hours%24) + "h left";
  if (hours) return hours + "h " + (minutes%60) + "m left";
  return (minutes ? minutes + "m " : "") + (seconds%60) + "s left";
}

export const profiles = [
  ["machine", "Client credentials", "client_credentials", "CLIENT_SECRET_BASIC"],
  ["web", "Authorization code", "authorization_code", "CLIENT_SECRET_BASIC"],
  ["public", "Authorization code · Public (PKCE)", "authorization_code", "NONE"]
];

export function profileOf(client) {
  return profiles.find(([, ,flow, auth]) => client.flow === flow && client.auth === auth);
}

export function clientChange(client, values, roles, privileges) {
  const [, ,flow, auth] = profiles.find(([id]) => id === values.profile);
  const web = flow === "authorization_code";
  return {
    id: client?.id, rev: client?.rev, flow, auth, name: values.name.trim(), email: values.email.trim(),
    description: values.description.trim(), support: values.support.trim(),
    redirect: web ? values.redirect.trim() : "",
    origins: values.origins.trim().split(",").map(s => s.trim()).join(","),
    tokenDuration: values.tokenDuration,
    refreshDuration: web ? values.refreshDuration : (client?.refreshDuration ?? ""),
    codeDuration: web ? values.codeDuration : (client?.codeDuration ?? ""),
    roles, privileges
  };
}
