// cache.js
const fs = require('fs/promises');
const path = require('path');

const cacheVersion = 2;

function warn(message, err) {
  // prettier-ignore
  console.warn(`\x1b[33m[Mermaid-Static] ${message}\x1b[0m`, err ? (err.message || err) : '');
}

async function readOrNull(filePath) {
  try {
    return await fs.readFile(filePath);
  } catch (err) {
    if (err.code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}

/**
 * The rendered images and the render signature of each, kept apart from
 * `static/`, which is usually not committed and starts empty on a fresh
 * checkout. The default place, `node_modules/.cache`, is what CI build caches
 * keep for Docusaurus sites (Cloudflare Pages keeps `node_modules/.cache`,
 * `.docusaurus` and `build`), so a build there renders only the diagrams that
 * changed and copies the rest.
 *
 * A cache without a directory keeps nothing and restores nothing.
 */
class DiagramCache {
  /**
   * @param {string | null} dir
   * @param {Record<string, string>} entries Signature by image filename.
   */
  constructor(dir, entries = {}) {
    this.dir = dir;
    this.entries = entries;
    this.changed = false;
  }

  /** @param {string | null} dir */
  static async open(dir) {
    if (!dir) {
      return new DiagramCache(null);
    }

    const indexPath = path.join(dir, 'index.json');
    try {
      const parsed = JSON.parse(await fs.readFile(indexPath, 'utf8'));
      if (
        parsed.version === cacheVersion &&
        parsed.entries &&
        typeof parsed.entries === 'object'
      ) {
        return new DiagramCache(dir, parsed.entries);
      }
    } catch (err) {
      if (err.code !== 'ENOENT') {
        warn(`Ignoring unreadable cache index: ${indexPath}`, err);
      }
    }
    return new DiagramCache(dir);
  }

  /**
   * Puts the cached image at `outputPath` when its signature matches; leaves
   * an identical file alone.
   * @returns {Promise<boolean>} Whether the image came from the cache.
   */
  async restore(filename, signature, outputPath) {
    if (!this.dir || this.entries[filename] !== signature) {
      return false;
    }

    const cached = await readOrNull(path.join(this.dir, filename));
    if (!cached) {
      return false;
    }

    const current = await readOrNull(outputPath);
    if (!current || !current.equals(cached)) {
      await fs.writeFile(outputPath, cached);
    }
    return true;
  }

  /**
   * Copies a freshly rendered image into the cache. A cache that cannot be
   * written only costs speed, so failures are reported, not thrown.
   */
  async store(filename, signature, outputPath) {
    if (!this.dir) {
      return;
    }

    try {
      await fs.mkdir(this.dir, { recursive: true });
      await fs.copyFile(outputPath, path.join(this.dir, filename));
      this.entries[filename] = signature;
      this.changed = true;
    } catch (err) {
      warn(`Could not cache ${filename}`, err);
    }
  }

  forget(filename) {
    if (filename in this.entries) {
      delete this.entries[filename];
      this.changed = true;
    }
  }

  /**
   * Drops the images no current diagram uses, so the cache holds one build's
   * worth of images instead of every version ever rendered.
   * @param {Set<string>} keptFilenames
   */
  async prune(keptFilenames) {
    if (!this.dir) {
      return;
    }

    let files;
    try {
      files = await fs.readdir(this.dir);
    } catch (err) {
      if (err.code === 'ENOENT') {
        return;
      }
      throw err;
    }

    for (const file of files) {
      if (file !== 'index.json' && !keptFilenames.has(file)) {
        await fs.rm(path.join(this.dir, file), { force: true });
      }
    }
    for (const filename of Object.keys(this.entries)) {
      if (!keptFilenames.has(filename)) {
        this.forget(filename);
      }
    }
  }

  /** Writes the index in one step, so an interrupted build leaves the old one. */
  async save() {
    if (!this.dir || !this.changed) {
      return;
    }

    try {
      const indexPath = path.join(this.dir, 'index.json');
      const temporary = `${indexPath}.${process.pid}.tmp`;
      await fs.mkdir(this.dir, { recursive: true });
      await fs.writeFile(
        temporary,
        JSON.stringify({ version: cacheVersion, entries: this.entries }, null, 2)
      );
      await fs.rename(temporary, indexPath);
      this.changed = false;
    } catch (err) {
      warn(`Could not write the cache index in ${this.dir}`, err);
    }
  }
}

module.exports = { DiagramCache };
