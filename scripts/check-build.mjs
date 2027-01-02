// Checks the output of `npm run build`. Cloudflare Workers Builds runs this on
// every branch through `npm run build:cloudflare`.
import { existsSync } from "node:fs";
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import manifest from "../src/generated/image-metadata.ts";

const maxClientKiB = 1400;
const maxEagerImages = 5;
const assets = ".cloudflare/output/v1/workers/default/assets";
let failed = false;

async function files(directory, pattern) {
  const entries = await readdir(directory, {
    recursive: true,
    withFileTypes: true,
  });
  return entries
    .filter((entry) => entry.isFile() && pattern.test(entry.name))
    .map((entry) => path.join(entry.parentPath, entry.name));
}

function fail(message) {
  failed = true;
  console.error(`Error: ${message}`);
}

const scripts = await files(assets, /\.js$/);
if (!scripts.length) fail(`No client JavaScript found in ${assets}.`);
const sizes = await Promise.all(
  scripts.map(async (file) => (await stat(file)).size)
);
const totalKiB = Math.round(sizes.reduce((sum, size) => sum + size, 0) / 1024);
console.log(`Client JavaScript: ${totalKiB} KiB uncompressed`);
if (totalKiB > maxClientKiB)
  fail(`Client JavaScript exceeds the ${maxClientKiB} KiB budget.`);

const images = Object.keys(manifest);
const sources = await files("public/img", /\.(?:jpe?g|png)$/i);
console.log(`Images: ${sources.length} source, ${images.length} in manifest`);
if (sources.length !== images.length)
  console.warn("Warning: the image manifest may be out of date.");

const missing = images.filter(
  (image) =>
    !manifest[image].widths.some((width) =>
      ["webp", "avif"].some((type) =>
        existsSync(`public/_optimized${image}/${width}.${type}`)
      )
    )
);
if (missing.length)
  fail(`No optimized variants for:\n  ${missing.join("\n  ")}`);

const pages = await Promise.all(
  (await files("src/app", /\.(?:tsx|mdx)$/)).map((file) =>
    readFile(file, "utf8")
  )
);
const eager = pages.join("\n").match(/loading="eager"/g)?.length ?? 0;
if (eager > maxEagerImages)
  console.warn(
    `Warning: ${eager} images load eagerly. Lazy-load the ones below the fold.`
  );

if (failed) process.exit(1);
console.log("Build checks passed.");
