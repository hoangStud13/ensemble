import { config } from "../config/env.js";
import { S3Storage } from "./s3.js";
import { FsStorage, type Storage } from "./storage.js";

/** S3 when S3_BUCKET is set (deployed), otherwise a folder on disk (development). Call once at startup. */
export function createStorage(): Storage {
  if (config.s3Bucket) {
    return new S3Storage({ bucket: config.s3Bucket, prefix: config.s3Prefix, region: config.awsRegion });
  }
  return new FsStorage(config.dataDir);
}
