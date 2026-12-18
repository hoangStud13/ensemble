import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";

/**
 * Where project data lives. Keys look like "projects/<id>/project.json": one prefix per project.
 * Two variants with the same layout: a folder on disk (development) and an S3 bucket (deployed).
 */
export interface Storage {
  readonly label: string;
  get(key: string): Promise<Buffer | null>;
  put(key: string, data: Buffer | string): Promise<void>;
  /** Keys below `prefix`, relative to it. */
  list(prefix: string): Promise<string[]>;
  remove(prefix: string): Promise<void>;
}

/** Keys come partly from clients (file names): only plain relative paths are accepted. */
const SAFE_KEY = /^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/;

export function assertKey(key: string): void {
  if (!SAFE_KEY.test(key) || key.includes("..") || key.includes("//")) throw new Error(`invalid storage key: ${key}`);
}

export class FsStorage implements Storage {
  private readonly root: string;
  readonly label: string;

  constructor(dir: string) {
    this.root = resolve(dir);
    this.label = `Ordner ${this.root}`;
  }

  private path(key: string): string {
    assertKey(key);
    const file = resolve(this.root, key);
    if (!file.startsWith(this.root + sep)) throw new Error(`invalid storage key: ${key}`);
    return file;
  }

  async get(key: string): Promise<Buffer | null> {
    try {
      return await readFile(this.path(key));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw err;
    }
  }

  async put(key: string, data: Buffer | string): Promise<void> {
    const file = this.path(key);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, data);
  }

  async list(prefix: string): Promise<string[]> {
    const dir = this.path(prefix.replace(/\/$/, ""));
    try {
      const entries = await readdir(dir, { recursive: true, withFileTypes: true });
      return entries
        .filter((e) => e.isFile())
        .map((e) => join(e.parentPath, e.name).slice(dir.length + 1).split(sep).join("/"))
        .sort();
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw err;
    }
  }

  async remove(prefix: string): Promise<void> {
    await rm(this.path(prefix.replace(/\/$/, "")), { recursive: true, force: true });
  }
}
