import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { extname } from "node:path";
import { assertKey, type Storage } from "./storage.js";

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".pdf": "application/pdf",
};

export function contentTypeFor(key: string): string {
  return CONTENT_TYPES[extname(key).toLowerCase()] ?? "application/octet-stream";
}

/** The part of S3Client we use, so tests can stub `send` without network. */
export interface S3Like {
  send(command: unknown): Promise<any>;
}

export interface S3Options {
  bucket: string;
  /** Optional folder inside the bucket, so one bucket can hold several environments. */
  prefix?: string;
  region?: string;
  client?: S3Like;
}

export class S3Storage implements Storage {
  readonly label: string;
  private readonly bucket: string;
  private readonly prefix: string;
  private readonly client: S3Like;

  constructor(opts: S3Options) {
    this.bucket = opts.bucket;
    const p = (opts.prefix ?? "").replace(/^\/+|\/+$/g, "");
    this.prefix = p ? `${p}/` : "";
    // Credentials come from the default provider chain (instance role on Elastic Beanstalk).
    this.client = opts.client ?? new S3Client({ region: opts.region ?? "eu-north-1" });
    this.label = `S3 s3://${this.bucket}/${this.prefix}`;
  }

  async get(key: string): Promise<Buffer | null> {
    assertKey(key);
    try {
      const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: this.prefix + key }));
      if (!res.Body) return null;
      return Buffer.from(await res.Body.transformToByteArray());
    } catch (err) {
      const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (e.name === "NoSuchKey" || e.name === "NotFound" || e.$metadata?.httpStatusCode === 404) return null;
      throw err;
    }
  }

  async put(key: string, data: Buffer | string): Promise<void> {
    assertKey(key);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: this.prefix + key,
        Body: typeof data === "string" ? Buffer.from(data) : data,
        ContentType: contentTypeFor(key),
      }),
    );
  }

  async list(prefix: string): Promise<string[]> {
    const dir = this.dirPrefix(prefix);
    const out: string[] = [];
    let token: string | undefined;
    do {
      const res = await this.client.send(
        new ListObjectsV2Command({ Bucket: this.bucket, Prefix: this.prefix + dir, ContinuationToken: token }),
      );
      for (const obj of res.Contents ?? []) {
        if (obj.Key) out.push(obj.Key.slice(this.prefix.length + dir.length));
      }
      token = res.IsTruncated ? res.NextContinuationToken : undefined;
    } while (token);
    return out.filter(Boolean).sort();
  }

  async remove(prefix: string): Promise<void> {
    const dir = this.dirPrefix(prefix);
    for (const rel of await this.list(prefix)) {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: this.prefix + dir + rel }));
    }
    // A single file key (not a folder) is removed as well, like FsStorage does.
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: this.prefix + dir.replace(/\/$/, "") }));
  }

  /** "a/b" and "a/b/" both become "a/b/", so "a/b" does not match "a/bc/...". */
  private dirPrefix(prefix: string): string {
    const p = prefix.replace(/\/$/, "");
    assertKey(p);
    return `${p}/`;
  }
}
