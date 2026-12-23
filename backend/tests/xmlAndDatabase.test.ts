import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { JsonDatabase } from "../src/database/JsonDatabase.js";
import {
  decodeXml,
  extractLinkHref,
  parseSharedContactEntry
} from "../src/modules/google/providers/GoogleWorkspaceSharedContactsProvider.js";

describe("XML helpers", () => {
  it("extracts link href regardless of attribute order", () => {
    const relFirst = '<entry><link rel="edit" type="application/atom+xml" href="https://example.com/edit/1?a=1&amp;b=2" /></entry>';
    const hrefFirst = '<entry><link href="https://example.com/edit/2?a=1&amp;b=2" rel="edit" /></entry>';

    assert.equal(extractLinkHref(relFirst, "edit"), "https://example.com/edit/1?a=1&b=2");
    assert.equal(extractLinkHref(hrefFirst, "edit"), "https://example.com/edit/2?a=1&b=2");
    assert.equal(parseSharedContactEntry(hrefFirst).editUrl, "https://example.com/edit/2?a=1&b=2");
  });

  it("decodes named and numeric XML entities", () => {
    assert.equal(decodeXml("Jo&#227;o &amp; D&#39;Avila &#x27;Test&#x27;"), "João & D'Avila 'Test'");
  });
});

describe("JsonDatabase concurrency", () => {
  it("serializes parallel updates without losing writes or colliding on temp files", async () => {
    const dir = await mkdtemp(join(tmpdir(), "mailbox-db-test-"));
    try {
      const db = new JsonDatabase<number[]>(join(dir, "items.json"), []);
      await Promise.all(
        Array.from({ length: 25 }, (_, index) =>
          db.update((items) => [...items, index])
        )
      );

      const stored = await db.read();
      assert.equal(stored.length, 25);
      assert.deepEqual(
        [...stored].sort((a, b) => a - b),
        Array.from({ length: 25 }, (_, index) => index)
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
