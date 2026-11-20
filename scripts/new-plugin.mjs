// Makes a new plugin from the template: `pnpm new <name> [--id <id>] [--title <title>]`.
//
// The template in `templates/plugin` is copied to `plugins/<name>`, with the plugin's
// id, its name and its folder written into it. Nothing is installed or built; the
// script says what to run next.

import { cp, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const template = join(root, "templates", "plugin");

function fail(message) {
  console.error(`new: ${message}`);
  process.exit(1);
}

const words = process.argv.slice(2);
let slug = null;
let id = null;
let title = null;
for (let at = 0; at < words.length; at++) {
  const word = words[at];
  if (word === "--id") id = words[++at] ?? fail("--id needs an id");
  else if (word === "--title") title = words[++at] ?? fail("--title needs a title");
  else if (word.startsWith("--")) fail(`${word} is not an option (--id, --title)`);
  else if (slug === null) slug = word;
  else fail(`one name at a time; ${word} is one too many`);
}
if (slug === null) fail("usage: pnpm new <name> [--id <id>] [--title <title>]");

// A folder's name and a part of a plugin's id: lower case letters, digits and dashes.
if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(slug) || slug.length > 40) {
  fail(`${slug} cannot be a plugin's folder: use lower case letters, digits and dashes`);
}
id ??= `addons.${slug}`;
if (!/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/.test(id) || id.startsWith("lume.")) {
  fail(`${id} cannot be a plugin's id: two or more parts joined by dots, as in addons.${slug}`);
}
title ??= slug
  .split("-")
  .map((part, index) => (index === 0 ? part[0].toUpperCase() + part.slice(1) : part))
  .join(" ");
if (/["\\<>&\r\n]/.test(title) || title.length > 64) {
  fail("a title is one line of 64 characters at most, without quotes, <, > or &");
}

const target = join(root, "plugins", slug);
if (await stat(target).then(() => true, () => false)) {
  fail(`plugins/${slug} is there already`);
}

await cp(template, target, {
  recursive: true,
  filter: (source) => !/[\\/](node_modules|dist)([\\/]|$)/.test(source),
});

const replaced = { __PLUGIN_ID__: id, __PLUGIN_NAME__: title, __PLUGIN_SLUG__: slug };
async function fill(folder) {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) {
      await fill(path);
      continue;
    }
    const text = await readFile(path, "utf8");
    const filled = text.replace(/__PLUGIN_(ID|NAME|SLUG)__/g, (mark) => replaced[mark]);
    if (filled !== text) await writeFile(path, filled);
  }
}
await fill(target);

console.log(`Made plugins/${slug}: ${title} (${id}).

  pnpm install
  pnpm --filter @lume-addons/${slug} build
  lume plugin link plugins/${slug}
`);
