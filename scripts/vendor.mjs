// Puts the packages the plugins are built against into `vendor/`: `@lume/plugin-api`
// and `@lume/plugin-kit`, which Lume's repository packs and attaches to its releases.
// `vendor.lock.json` names the release they come from and the SHA-256 of each file.
//
//   node scripts/vendor.mjs            a file that is there and is the one named is kept;
//                                      one that is missing is fetched and checked
//   node scripts/vendor.mjs --fetch    every file is fetched again from the release
//   node scripts/vendor.mjs --check    nothing is fetched or written: says how things stand
//   node scripts/vendor.mjs --record [<release>]
//                                      writes the hashes of what is in `vendor/` into the
//                                      lock, with the release they are from if one is given
//
// A file that is there and is another than the one named is one packed here, from a
// Lume that is being worked on: it is kept, with a warning. Where `CI` is set, or with
// `--strict`, it is a failure, so that what is built for others is built against what
// the lock names.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const vendor = join(root, "vendor");
const lockFile = join(root, "vendor.lock.json");

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const strict = flag("--strict") || (process.env.CI !== undefined && process.env.CI !== "" && process.env.CI !== "false");

/** How long a download may take, and how large a package may be. */
const FETCH_MS = 60_000;
const SIZE_MAX = 8 * 1024 * 1024;

function fail(message) {
  process.stderr.write(`vendor: ${message}\n`);
  process.exit(1);
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function readLock() {
  let lock;
  try {
    lock = JSON.parse(readFileSync(lockFile, "utf8"));
  } catch (error) {
    fail(`vendor.lock.json could not be read: ${error.message}`);
  }
  const files = lock?.files;
  if (typeof files !== "object" || files === null || Object.keys(files).length === 0) {
    fail("vendor.lock.json names no files");
  }
  for (const [name, hash] of Object.entries(files)) {
    // A name is a file's name and nothing else: it is joined to a folder and to an address.
    if (!/^[a-z0-9][a-z0-9._-]*\.tgz$/.test(name)) fail(`vendor.lock.json: ${name} is not a package's file name`);
    if (typeof hash !== "string" || !/^[0-9a-f]{64}$/.test(hash)) fail(`vendor.lock.json: ${name} has no SHA-256`);
  }
  if (lock.release !== null && (typeof lock.release !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(lock.release))) {
    fail("vendor.lock.json: release is a tag of Lume's repository, or null");
  }
  if (typeof lock.source !== "string" || !lock.source.startsWith("https://")) {
    fail("vendor.lock.json: source is an https address with {release} and {file} in it");
  }
  return lock;
}

async function fetched(lock, name) {
  if (lock.release === null) {
    fail(
      `${name} is not in vendor/, and no release of Lume is named to fetch it from.\n` +
        "  Pack it in Lume's repository with `cargo xtask api --pack`, and copy\n" +
        "  target/plugin-api/*.tgz and target/plugin-kit/*.tgz into vendor/.",
    );
  }
  const address = lock.source.replaceAll("{release}", lock.release).replaceAll("{file}", name);
  let answer;
  try {
    answer = await fetch(address, { redirect: "follow", signal: AbortSignal.timeout(FETCH_MS) });
  } catch (error) {
    fail(`${address} could not be fetched: ${error.message}`);
  }
  if (!answer.ok) fail(`${address} answered ${answer.status}`);
  const bytes = Buffer.from(await answer.arrayBuffer());
  if (bytes.length > SIZE_MAX) fail(`${address} is ${bytes.length} bytes, which is no package of these`);
  const hash = sha256(bytes);
  if (hash !== lock.files[name]) {
    fail(`${name} from ${lock.release} has SHA-256 ${hash}, and the lock names ${lock.files[name]}: it is not kept`);
  }
  return bytes;
}

if (flag("--record")) {
  const release = args[args.indexOf("--record") + 1];
  const named = release !== undefined && !release.startsWith("--") ? release : null;
  const found = existsSync(vendor) ? readdirSync(vendor).filter((name) => name.endsWith(".tgz")).sort() : [];
  if (found.length === 0) fail("there are no packages in vendor/ to record");
  const before = existsSync(lockFile) ? readLock() : null;
  const lock = {
    release: named ?? before?.release ?? null,
    source: before?.source ?? "https://github.com/Relrin/lume/releases/download/{release}/{file}",
    files: Object.fromEntries(found.map((name) => [name, sha256(readFileSync(join(vendor, name)))])),
  };
  writeFileSync(lockFile, `${JSON.stringify(lock, null, 2)}\n`);
  console.log(`vendor: recorded ${found.join(", ")}${lock.release ? ` from ${lock.release}` : ""}`);
  process.exit(0);
}

const lock = readLock();
const from = lock.release ?? "no release yet";
let wrong = 0;
for (const [name, wanted] of Object.entries(lock.files)) {
  const path = join(vendor, name);
  const have = existsSync(path) ? sha256(readFileSync(path)) : null;
  if (have === wanted && !flag("--fetch")) {
    console.log(`vendor: ${name} is the one the lock names (${from})`);
    continue;
  }
  if (flag("--check")) {
    wrong += 1;
    console.log(`vendor: ${name} ${have === null ? "is missing" : "is another than the lock names"}`);
    continue;
  }
  if (have !== null && !flag("--fetch")) {
    if (strict) fail(`${name} in vendor/ is another than the lock names (${from}); fetch it with --fetch, or record it with --record`);
    console.warn(`vendor: ${name} is another than the lock names (${from}): kept, as one packed here`);
    continue;
  }
  const bytes = await fetched(lock, name);
  mkdirSync(vendor, { recursive: true });
  writeFileSync(path, bytes);
  console.log(`vendor: fetched ${name} from ${lock.release}, and its SHA-256 is the one named`);
}
if (wrong > 0) process.exit(1);
