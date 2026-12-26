import {PLSQL} from "@codemirror/lang-sql";

// These values are provided by ORDS. Never suggest them as client query keys.
export const implicit = [
  "body", "body_text", "body_json", "current_user", "content_type", "status_code",
  "forward_location", "fetch_offset", "fetch_size", "row_offset", "row_count",
  "page_offset", "page_size"
];

export function scanBinds(source) {
  const found = new Map();
  if (!source) return [];
  // Oracle q-quotes, ordinary literals and comments are recognized by the
  // PL/SQL tokenizer. Only punctuation tokens can introduce a bind.
  const bindPattern = /^:([a-zA-Z_][\w$#]*)/;
  PLSQL.language.parser.parse(source).iterate({enter(node) {
    if (node.name !== "Punctuation" || source[node.from] !== ":" || source[node.from-1] === ":") return;
    const match = bindPattern.exec(source.slice(node.from, node.from+129));
    if (!match) return;
    const key = match[1].toLowerCase();
    const label = match[1];
    // ORDS recognizes implicit variables in lowercase only. Keep an invalid
    // spelling visible even when the correct spelling occurs in the same SQL.
    const known = implicit.includes(key);
    const id = known ? label : key;
    if (!found.has(id)) found.set(id, {key, label, at: node.from,
      implicit: known && label === key, caseMismatch: known && label !== key});
  }});
  return [...found.values()];
}

export function queryHints(route, path) {
  if (route.method !== "GET" || route.type === "mle/javascript") return [];
  const defined = new Set([...path.keys(), ...route.params.flatMap(p => [p.name,p.bind])]
    .filter(Boolean).map(name => name.toLowerCase()));
  return scanBinds(route.source).filter(b => !b.implicit && !b.caseMismatch && !defined.has(b.key)).map(b => b.label);
}
