/**
 * Phase 1 acceptance criteria — executable.
 *
 * These tests ARE the spec for the key/value Store. Run `npm test` and make
 * them green by implementing src/store.ts (on top of your Pager). Don't edit
 * this file to make tests pass; edit the Store. (Adding MORE tests of your own
 * is encouraged.)
 *
 * ─────────────────────────────────────────────────────────────────────────
 * The API these tests expect (this is the contract — build to it):
 *
 *   class Store {
 *     constructor(filePath: string)        // open or create; rebuild index from disk
 *     put(key: string, value: Buffer): void
 *     get(key: string): Buffer | null      // null if the key is absent or deleted
 *     delete(key: string): boolean         // true if the key existed, false otherwise
 *     flush(): void                        // fsync underlying file
 *     close(): void
 *   }
 *
 * Notes on the contract:
 *   - Keys are strings (so the in-memory index Map keys by value, not Buffer
 *     identity). Values are raw Buffers — the store must be byte-safe.
 *   - These tests stay black-box on purpose: they never inspect pages, slots,
 *     pd_lower/pd_upper, or the dead bit. How you lay bytes out on the page is
 *     entirely yours, as long as the observable behavior below holds.
 *   - "Restart" = construct a brand-new Store on the same file. That exercises
 *     your startup scan that rebuilds the in-memory index from the pages.
 * ─────────────────────────────────────────────────────────────────────────
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { randomUUID } from "node:crypto";

import { Store } from "../src/store.js";

let dbPath: string;

beforeEach(() => {
  dbPath = path.join(os.tmpdir(), `file-db-store-${randomUUID()}.db`);
});

afterEach(() => {
  if (fs.existsSync(dbPath)) fs.rmSync(dbPath);
});

/** Convenience: a UTF-8 value buffer. */
function v(s: string): Buffer {
  return Buffer.from(s, "utf8");
}

describe("Store — Phase 1 (key/value on slotted pages)", () => {
  it("puts a key and gets the exact same value back", () => {
    const store = new Store(dbPath);
    store.put("alpha", v("first value"));

    const got = store.get("alpha");
    expect(got).not.toBeNull();
    expect(got!.equals(v("first value"))).toBe(true);
    store.close();
  });

  it("returns null for a key that was never written", () => {
    const store = new Store(dbPath);
    expect(store.get("does-not-exist")).toBeNull();
    store.close();
  });

  it("overwrites a key in place: get returns the LATEST value (last-write-wins)", () => {
    const store = new Store(dbPath);
    store.put("k", v("v1"));
    store.put("k", v("v2"));
    store.put("k", v("v3-final"));

    expect(store.get("k")!.equals(v("v3-final"))).toBe(true);
    store.close();
  });

  it("deletes a key: get returns null afterward; delete reports existence", () => {
    const store = new Store(dbPath);
    store.put("doomed", v("here today"));

    expect(store.delete("doomed")).toBe(true); // existed
    expect(store.get("doomed")).toBeNull(); // gone now
    expect(store.delete("doomed")).toBe(false); // already gone
    expect(store.delete("never-existed")).toBe(false);
    store.close();
  });

  it("re-inserting a deleted key works (delete then put)", () => {
    const store = new Store(dbPath);
    store.put("phoenix", v("life 1"));
    store.delete("phoenix");
    expect(store.get("phoenix")).toBeNull();

    store.put("phoenix", v("life 2"));
    expect(store.get("phoenix")!.equals(v("life 2"))).toBe(true);
    store.close();
  });

  it("keeps many keys independent (no cross-talk between rows)", () => {
    const store = new Store(dbPath);
    const entries: Record<string, string> = {
      red: "ff0000",
      green: "00ff00",
      blue: "0000ff",
      white: "ffffff",
      black: "000000",
    };
    for (const [k, val] of Object.entries(entries)) store.put(k, v(val));

    for (const [k, val] of Object.entries(entries)) {
      expect(store.get(k)!.equals(v(val))).toBe(true);
    }
    store.close();
  });

  it("stores an empty value and reads it back as a zero-length buffer", () => {
    const store = new Store(dbPath);
    store.put("empty", Buffer.alloc(0));

    const got = store.get("empty");
    expect(got).not.toBeNull();
    expect(got!.length).toBe(0);
    store.close();
  });

  it("is byte-safe: stores arbitrary binary bytes (incl. 0x00) and gets them back", () => {
    const store = new Store(dbPath);
    const raw = Buffer.from([0x00, 0x01, 0x02, 0xff, 0xfe, 0x00, 0x80, 0x7f]);
    store.put("binary", raw);

    expect(store.get("binary")!.equals(raw)).toBe(true);
    store.close();
  });

  it("spans multiple pages: writing more data than one page holds still reads back correctly", () => {
    // ~200 rows of ~100-byte values is several KB — must spill past one 4 KB page,
    // exercising the page-full → allocatePage path.
    const store = new Store(dbPath);
    const N = 200;
    for (let i = 0; i < N; i++) {
      store.put(`key-${i}`, v(`value-${i}-`.padEnd(100, "x")));
    }
    for (let i = 0; i < N; i++) {
      expect(store.get(`key-${i}`)!.equals(v(`value-${i}-`.padEnd(100, "x")))).toBe(true);
    }
    expect(store.get("key-9999")).toBeNull();
    store.close();
  });

  it("PERSISTS keys and values across a restart (close + reopen rebuilds the index)", () => {
    // Session 1: write, flush, close.
    const s1 = new Store(dbPath);
    s1.put("a", v("apple"));
    s1.put("b", v("banana"));
    s1.put("c", v("cherry"));
    s1.flush();
    s1.close();

    // Session 2: brand-new Store on the same file (a restart).
    const s2 = new Store(dbPath);
    expect(s2.get("a")!.equals(v("apple"))).toBe(true);
    expect(s2.get("b")!.equals(v("banana"))).toBe(true);
    expect(s2.get("c")!.equals(v("cherry"))).toBe(true);

    // ...and new writes keep working after recovery.
    s2.put("d", v("date"));
    expect(s2.get("d")!.equals(v("date"))).toBe(true);
    s2.close();
  });

  it("PERSISTS updates and deletes across a restart (scan skips dead rows, latest wins)", () => {
    const s1 = new Store(dbPath);
    s1.put("keep", v("original"));
    s1.put("change", v("old"));
    s1.put("change", v("new")); // update — old copy must be ignored on reopen
    s1.put("remove", v("temporary"));
    s1.delete("remove"); // tombstone — must not resurrect on reopen
    s1.flush();
    s1.close();

    const s2 = new Store(dbPath);
    expect(s2.get("keep")!.equals(v("original"))).toBe(true);
    expect(s2.get("change")!.equals(v("new"))).toBe(true); // NOT "old"
    expect(s2.get("remove")).toBeNull(); // stays deleted
    s2.close();
  });

  it("survives multiple restarts in a row without losing or corrupting data", () => {
    let s = new Store(dbPath);
    s.put("counter", v("0"));
    s.flush();
    s.close();

    for (let i = 1; i <= 3; i++) {
      s = new Store(dbPath);
      expect(s.get("counter")!.equals(v(String(i - 1)))).toBe(true);
      s.put("counter", v(String(i))); // overwrite each round
      s.flush();
      s.close();
    }

    s = new Store(dbPath);
    expect(s.get("counter")!.equals(v("3"))).toBe(true);
    s.close();
  });
});
