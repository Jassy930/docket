import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { ymd } from "../todo.js";
import { resolveAttachmentDir } from "./data-home.js";
import { writeItem } from "./actions.js";

const limit = 10 * 1024 * 1024;

function matchesType(bytes, ext) {
  switch (ext) {
    case "png": return bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a";
    case "jpg": return bytes.subarray(0, 3).toString("hex") === "ffd8ff";
    case "gif": return ["GIF87a", "GIF89a"].includes(bytes.toString("ascii", 0, 6));
    case "webp": return bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
    case "svg": return /^\s*(?:<\?[\s\S]*?\?>\s*|<!--[\s\S]*?-->\s*|<!DOCTYPE\s+svg\b[^>]*>\s*)*<svg(?=[\s/>])/.test(bytes.toString("utf8"));
    default: return false;
  }
}

function storeImage(file, dir) {
  const ext = extname(file).slice(1).toLowerCase().replace(/^jpeg$/, "jpg");
  const stat = statSync(file);
  if (!stat.isFile() || stat.size > limit) throw Error("Expected an image file of at most 10 MiB.");
  const bytes = readFileSync(file);
  if (bytes.length > limit || !matchesType(bytes, ext)) throw Error("Expected a PNG, JPEG, GIF, WebP or SVG matching its extension (max 10 MiB).");
  const name = createHash("sha256").update(bytes).digest("hex") + "." + ext;
  mkdirSync(dir, { recursive: true });
  const dest = join(dir, name);
  if (!existsSync(dest)) {
    // Publish only complete bytes: another item may already reference the same image.
    const tmp = dest + "." + process.pid + ".tmp";
    try {
      writeFileSync(tmp, bytes);
      renameSync(tmp, dest);
    } finally {
      rmSync(tmp, { force: true });
    }
  }
  return name;
}

export async function attachImage(config, selected, file, caption, source) {
  const path = storeImage(file, resolveAttachmentDir(config.dataHome));
  const note = { path, source, caption: (caption?.trim() || basename(file)).replace(/[\r\n]+/g, " ") };
  await writeItem(config, selected, "attach", note, ymd(new Date()));
  return path;
}
