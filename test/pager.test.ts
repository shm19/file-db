/**
 * Phase 0 acceptance criteria — executable.
 *
 * These tests ARE the spec for the Pager. Run `npm test` and make them all
 * green by implementing src/pager.ts. Don't edit this file to make tests pass;
 * edit the Pager. (You may add MORE tests of your own — encouraged.)
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { randomUUID } from "node:crypto";

import { Pager, PAGE_SIZE } from "../src/pager.js";

let dbPath: string;

beforeEach(() => {
  dbPath = path.join(os.tmpdir(), `file-db-${randomUUID()}.db`);
});

afterEach(() => {
  for (const p of [dbPath]) {
    if (fs.existsSync(p)) fs.rmSync(p);
  }
});

/** Make a PAGE_SIZE buffer filled with a repeating byte, with a marker at the start. */
function makePage(fillByte: number, marker: string): Buffer {
  const buf = Buffer.alloc(PAGE_SIZE, fillByte);
  buf.write(marker, 0, "utf8");
  return buf;
}

describe("Pager — Phase 0", () => {
  it("creates a new file with exactly the header page (pageCount === 1)", () => {
    const pager = new Pager(dbPath);
    expect(pager.pageCount).toBe(1); // page 0 is the header page
    pager.close();

    // The file should physically be at least one page in size.
    expect(fs.statSync(dbPath).size).toBeGreaterThanOrEqual(PAGE_SIZE);
  });

  it("allocates pages with sequential page numbers and grows pageCount", () => {
    const pager = new Pager(dbPath);
    const a = pager.allocatePage();
    const b = pager.allocatePage();
    const c = pager.allocatePage();
    expect([a, b, c]).toEqual([1, 2, 3]); // page 0 is the header
    expect(pager.pageCount).toBe(4);
    pager.close();
  });

  it("writes a page and reads back the exact same bytes", () => {
    const pager = new Pager(dbPath);
    const pageNo = pager.allocatePage();
    const data = makePage(0xab, "hello-page");

    pager.writePage(pageNo, data);
    const readBack = pager.readPage(pageNo);

    expect(readBack.length).toBe(PAGE_SIZE);
    expect(readBack.equals(data)).toBe(true);
    pager.close();
  });

  it("keeps pages independent (writing one does not corrupt another)", () => {
    const pager = new Pager(dbPath);
    const p1 = pager.allocatePage();
    const p2 = pager.allocatePage();

    const d1 = makePage(0x11, "page-one");
    const d2 = makePage(0x22, "page-two");
    pager.writePage(p1, d1);
    pager.writePage(p2, d2);

    expect(pager.readPage(p1).equals(d1)).toBe(true);
    expect(pager.readPage(p2).equals(d2)).toBe(true);
    pager.close();
  });

  it("PERSISTS data and pageCount across a restart (close + reopen)", () => {
    // Session 1: write some pages, then close.
    const pager1 = new Pager(dbPath);
    const p1 = pager1.allocatePage();
    const p2 = pager1.allocatePage();
    const d1 = makePage(0x33, "durable-1");
    const d2 = makePage(0x44, "durable-2");
    pager1.writePage(p1, d1);
    pager1.writePage(p2, d2);
    pager1.flush();
    pager1.close();

    // Session 2: a brand-new Pager on the same file (simulates a restart).
    const pager2 = new Pager(dbPath);
    console.log("Page count after reopen: ", pager2.pageCount);
    expect(pager2.pageCount).toBe(3); // header + 2 allocated, recovered from disk
    expect(pager2.readPage(p1).equals(d1)).toBe(true);
    expect(pager2.readPage(p2).equals(d2)).toBe(true);

    // And allocation continues from where it left off — no page reuse.
    expect(pager2.allocatePage()).toBe(3);
    pager2.close();
  });

  it("rejects a write whose buffer is not exactly PAGE_SIZE", () => {
    const pager = new Pager(dbPath);
    const pageNo = pager.allocatePage();
    const tooSmall = Buffer.alloc(PAGE_SIZE - 1);
    const tooBig = Buffer.alloc(PAGE_SIZE + 1);
    expect(() => pager.writePage(pageNo, tooSmall)).toThrow();
    expect(() => pager.writePage(pageNo, tooBig)).toThrow();
    pager.close();
  });

  it("rejects reads/writes of out-of-range page numbers", () => {
    const pager = new Pager(dbPath);
    pager.allocatePage(); // now pages 0 and 1 exist
    expect(() => pager.readPage(999)).toThrow();
    expect(() => pager.readPage(-1)).toThrow();
    expect(() => pager.writePage(999, Buffer.alloc(PAGE_SIZE))).toThrow();
    pager.close();
  });

  it("does not let user data clobber the header page on reopen", () => {
    // Allocate + write real pages, reopen, and confirm metadata still valid.
    const pager1 = new Pager(dbPath);
    pager1.writePage(pager1.allocatePage(), makePage(0x55, "x"));
    pager1.close();

    const pager2 = new Pager(dbPath);
    // If the header were corrupted, pageCount would be wrong or the ctor would throw.
    expect(pager2.pageCount).toBe(2);
    pager2.close();
  });
});
