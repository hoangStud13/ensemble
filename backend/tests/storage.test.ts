import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { S3Storage, contentTypeFor } from "../src/storage/s3.js";
import { FsStorage, type Storage } from "../src/storage/storage.js";

/** In-memory fake of the S3 calls we use; pageSize forces pagination. */
function fakeS3(pageSize = 2) {
  const objects = new Map<string, Buffer>();
  const types = new Map<string, string | undefined>();
  const client = {
    async send(cmd: any) {
      const name = cmd.constructor.name;
      const i = cmd.input;
      if (name === "PutObjectCommand") {
        objects.set(i.Key, Buffer.from(i.Body));
        types.set(i.Key, i.ContentType);
        return {};
      }
      if (name === "GetObjectCommand") {
        const v = objects.get(i.Key);
        if (!v) throw Object.assign(new Error("nope"), { name: "NoSuchKey", $metadata: { httpStatusCode: 404 } });
        return { Body: { transformToByteArray: async () => new Uint8Array(v) } };
      }
      if (name === "DeleteObjectCommand") {
        objects.delete(i.Key);
        return {};
      }
      if (name === "ListObjectsV2Command") {
        const keys = [...objects.keys()].filter((k) => k.startsWith(i.Prefix)).sort();
        const start = i.ContinuationToken ? Number(i.ContinuationToken) : 0;
        const page = keys.slice(start, start + pageSize);
        const more = start + pageSize < keys.length;
        return {
          Contents: page.map((Key) => ({ Key })),
          IsTruncated: more,
          NextContinuationToken: more ? String(start + pageSize) : undefined,
        };
      }
      throw new Error(`unexpected command ${name}`);
    },
  };
  return { client, objects, types };
}

function contract(name: string, make: () => Promise<Storage>) {
  describe(name, () => {
    test("put/get roundtrip with string and buffer", async () => {
      const s = await make();
      await s.put("projects/p1/project.json", '{"a":1}');
      await s.put("projects/p1/site/logo.png", Buffer.from([1, 2, 3]));
      assert.equal((await s.get("projects/p1/project.json"))?.toString(), '{"a":1}');
      assert.deepEqual([...(await s.get("projects/p1/site/logo.png"))!], [1, 2, 3]);
    });

    test("missing key returns null", async () => {
      const s = await make();
      assert.equal(await s.get("projects/none/project.json"), null);
    });

    test("put overwrites", async () => {
      const s = await make();
      await s.put("users/a.json", "1");
      await s.put("users/a.json", "2");
      assert.equal((await s.get("users/a.json"))?.toString(), "2");
    });

    test("list returns nested keys relative to prefix, sorted, more than one page", async () => {
      const s = await make();
      for (const k of ["b.md", "a.md", "sub/c.md", "sub/deep/d.md", "e.md"]) await s.put(`projects/p1/brain/${k}`, k);
      await s.put("projects/p1/other.json", "x");
      assert.deepEqual(await s.list("projects/p1/brain"), ["a.md", "b.md", "e.md", "sub/c.md", "sub/deep/d.md"]);
      assert.deepEqual(await s.list("projects/p1/brain/"), ["a.md", "b.md", "e.md", "sub/c.md", "sub/deep/d.md"]);
    });

    test("list of unknown prefix is empty and does not match sibling prefixes", async () => {
      const s = await make();
      await s.put("projects/p10/project.json", "x");
      assert.deepEqual(await s.list("projects/p1"), []);
      assert.deepEqual(await s.list("nothing/here"), []);
    });

    test("remove deletes everything below the prefix only", async () => {
      const s = await make();
      await s.put("projects/p1/project.json", "x");
      await s.put("projects/p1/site/index.html", "x");
      await s.put("projects/p2/project.json", "y");
      await s.remove("projects/p1");
      assert.deepEqual(await s.list("projects/p1"), []);
      assert.equal(await s.get("projects/p1/project.json"), null);
      assert.equal((await s.get("projects/p2/project.json"))?.toString(), "y");
    });

    test("remove of a missing prefix does not throw", async () => {
      const s = await make();
      await s.remove("projects/ghost");
    });

    test("invalid keys are rejected", async () => {
      const s = await make();
      for (const bad of ["", "../x", "a/../b", "/abs", "a//b", "a b", "a\\b"]) {
        await assert.rejects(s.get(bad), /invalid storage key/, bad);
        await assert.rejects(s.put(bad, "x"), /invalid storage key/, bad);
      }
    });
  });
}

const dirs: string[] = [];
after(async () => {
  for (const d of dirs) await rm(d, { recursive: true, force: true });
});

contract("FsStorage", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ensemble-storage-"));
  dirs.push(dir);
  return new FsStorage(dir);
});

contract("S3Storage (stubbed client)", async () => new S3Storage({ bucket: "b", client: fakeS3(2).client }));

describe("S3Storage specifics", () => {
  test("prefix is applied to every key and hidden from callers", async () => {
    const fake = fakeS3();
    const s = new S3Storage({ bucket: "b", prefix: "/staging/", client: fake.client });
    await s.put("users/a.json", "x");
    assert.deepEqual([...fake.objects.keys()], ["staging/users/a.json"]);
    assert.deepEqual(await s.list("users"), ["a.json"]);
  });

  test("content type comes from the key extension", async () => {
    const fake = fakeS3();
    const s = new S3Storage({ bucket: "b", client: fake.client });
    await s.put("projects/p/site/index.html", "<p>");
    await s.put("projects/p/site/blob.xyz", "x");
    assert.equal(fake.types.get("projects/p/site/index.html"), "text/html; charset=utf-8");
    assert.equal(fake.types.get("projects/p/site/blob.xyz"), "application/octet-stream");
    assert.equal(contentTypeFor("a.JSON"), "application/json; charset=utf-8");
  });

  test("other errors are not swallowed", async () => {
    const s = new S3Storage({
      bucket: "b",
      client: { send: async () => { throw Object.assign(new Error("denied"), { name: "AccessDenied", $metadata: { httpStatusCode: 403 } }); } },
    });
    await assert.rejects(s.get("users/a.json"), /denied/);
  });
});
