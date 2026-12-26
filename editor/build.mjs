import {build} from "esbuild";
import {readFile, writeFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";

process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const built = await build({
  entryPoints: ["src/workshop.mjs"], globalName: "RestWorkshop", bundle: true,
  minify: true, write: false, format: "iife", target: "es2022", metafile: true,
  legalComments: "inline", charset: "utf8"
});
// Ship the MIT notices with the bundle, including transitive dependencies.
// No npm client, external fonts or CDN is needed at installation or runtime.
const dirs = Object.keys(built.metafile.inputs)
  .map(k => /^node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(k)?.[1]).filter(Boolean);
const notices = new Map();
for (const dir of [...new Set(dirs)].sort()) {
  const pkg = JSON.parse(await readFile("node_modules/" + dir + "/package.json", "utf8"));
  if (pkg.license !== "MIT") throw new Error("Review license for " + dir);
  const license = (await readFile("node_modules/" + dir + "/LICENSE", "utf8")).trim();
  if (license.includes("*/")) throw new Error("Unsafe comment");
  if (!notices.has(license)) notices.set(license, []);
  notices.get(license).push(dir + " " + pkg.version);
}
const header = "/*! Bundled by editor/build.mjs\n\n" +
  [...notices].map(([text, pkgs]) => pkgs.join("\n") + "\n\n" + text).join("\n\n") + "\n*/\n";
const out = "../app/src/apex/rest-workshop/shared-components/static-files/workshop.js";
await writeFile(out, header + built.outputFiles[0].text);
console.log("Built " + out + " with " + new Set(dirs).size + " bundled packages.");
