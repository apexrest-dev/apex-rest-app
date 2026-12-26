// Use JSON.parse for validation only. Re-serializing parsed objects can round
// large Oracle numbers, reorder keys and drop duplicate properties.
import {parser} from "@lezer/json";

export const MAX_BYTES = 2 * 1024 * 1024;
export const bytes = text => new TextEncoder().encode(text).length;

export function checkJson(text) {
  try {
    const value = JSON.parse(text);
    const kind = value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
    const count = kind === "array" ? value.length : kind === "object" ? Object.keys(value).length : null;
    return {ok: true, kind, count};
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
    let pos = Number(/position (\d+)/i.exec(e.message)?.[1]);
    if (!Number.isInteger(pos)) {
      // Some engines omit the offset from SyntaxError.
      pos = text.length;
      parser.parse(text).iterate({enter(node) {
        if (node.type.isError) pos = Math.min(pos, node.from);
      }});
    }
    const before = text.slice(0, pos);
    const line = before.split("\n").length;
    const column = pos - before.lastIndexOf("\n");
    const message = text.trim() ? "Invalid JSON at line " + line + ", column " + column + "." : "Enter a JSON value.";
    return {ok: false, pos, line, column, message};
  }
}

export function formatJson(text, compact = false) {
  if (bytes(text) > MAX_BYTES) throw new Error("Formatting is limited to 2 MiB.");
  const result = checkJson(text);
  if (!result.ok) throw new Error(result.message);
  // A single pass over validated tokens keeps quoted whitespace and escapes exact.
  const chunks = [];
  let depth = 0, last = "", start = 0, quoted = false, size = 0;
  function add(chunk) {
    size += chunk.length;
    if (size > MAX_BYTES * 2) throw new Error("Formatted document would exceed 4 MiB. Use the original text.");
    chunks.push(chunk);
  }
  function line() {
    if (!compact) add("\n" + "  ".repeat(depth));
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === "\\") i++;
      else if (ch === '"') {
        quoted = false;
        add(text.slice(start, i + 1));
      }
      continue;
    }
    if (ch === " " || ch === "\r" || ch === "\n" || ch === "\t") continue;
    if (ch === "}" || ch === "]") {
      depth--;
      if (last !== "{" && last !== "[") line();
    } else if (last === "{" || last === "[" || last === ",") line();
    if (ch === "{" || ch === "[") depth++;
    if (ch === '"') {
      start = i;
      quoted = true;
    } else if (ch === ":") add(compact ? ":" : ": ");
    else add(ch);
    last = ch;
  }
  return chunks.join("");
}

// A syntax-tree cursor locates the original text even with duplicate keys or
// numeric values larger than Number.MAX_SAFE_INTEGER.
export function selectedJson(text, position, tree = parser.parse(text)) {
  let node = tree.resolveInner(Math.max(0, Math.min(text.length, position)), 1);
  while (node && !["Object", "Array", "True", "False", "Null", "String", "Number", "Property"].includes(node.name)) {
    node = node.parent;
  }
  if (node?.name === "Property") node = node.lastChild;
  if (!node) return null;
  const {from, to} = node;
  const path = [];
  for (let cur = node; cur?.parent; cur = cur.parent) {
    if (cur.parent.name === "Property") {
      const key = cur.parent.firstChild;
      if (!key || key.name !== "PropertyName") return null;
      path.unshift(JSON.parse(text.slice(key.from, key.to)));
    } else if (cur.parent.name === "Array") {
      let index = 0;
      for (let prev = cur.prevSibling; prev; prev = prev.prevSibling) {
        if (prev.name === ",") index++;
      }
      path.unshift(index);
    }
  }
  const pointer = path.map(key => "/" + String(key).replaceAll("~", "~0").replaceAll("/", "~1")).join("");
  const jsonPath = path.reduce((s, key) => s + (typeof key === "number" ? "[" + key + "]"
    : /^[A-Za-z_][\w$]*$/.test(key) ? "." + key : "[" + JSON.stringify(key) + "]"), "$");
  return {from, to, pointer, jsonPath};
}
