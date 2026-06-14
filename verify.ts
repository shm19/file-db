// Standalone check of the Pager (bypasses vitest). Run: node verify.ts
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { Pager, PAGE_SIZE } from "./src/pager.ts";

let passed = 0;
let failed = 0;
function check(name: string, fn: () => void) {
  const p = path.join(os.tmpdir(), `verify-${randomUUID()}.db`);
  try {
    fn(p);
    console.log("PASS:", name);
    passed++;
  } catch (e) {
    console.log("FAIL:", name, "->", (e as Error).message);
    failed++;
  } finally {
    if (fs.existsSync(p)) fs.rmSync(p);
  }
}
function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}
function makePage(fill: number, marker: string): Buffer {
  const b = Buffer.alloc(PAGE_SIZE, fill);
  b.write(marker, 0, "utf8");
  return b;
}

check("new file => pageCount 1 and file >= PAGE_SIZE", (p: string) => {
  const pager = new Pager(p);
  assert(pager.pageCount === 1, `pageCount ${pager.pageCount} !== 1`);
  pager.close();
  assert(fs.statSync(p).size >= PAGE_SIZE, "file too small");
});

check("sequential allocation", (p: string) => {
  const pager = new Pager(p);
  const a = pager.allocatePage(), b = pager.allocatePage(), c = pager.allocatePage();
  assert(a === 1 && b === 2 && c === 3, `got ${a},${b},${c}`);
  assert(pager.pageCount === 4, `pageCount ${pager.pageCount}`);
  pager.close();
});

check("write then read identical", (p: string) => {
  const pager = new Pager(p);
  const n = pager.allocatePage();
  const data = makePage(0xab, "hello-page");
  pager.writePage(n, data);
  const back = pager.readPage(n);
  assert(back.length === PAGE_SIZE && back.equals(data), "mismatch");
  pager.close();
});

check("pages independent", (p: string) => {
  const pager = new Pager(p);
  const p1 = pager.allocatePage(), p2 = pager.allocatePage();
  const d1 = makePage(0x11, "one"), d2 = makePage(0x22, "two");
  pager.writePage(p1, d1); pager.writePage(p2, d2);
  assert(pager.readPage(p1).equals(d1) && pager.readPage(p2).equals(d2), "cross-corruption");
  pager.close();
});

check("PERSISTS across reopen", (p: string) => {
  const a = new Pager(p);
  const p1 = a.allocatePage(), p2 = a.allocatePage();
  const d1 = makePage(0x33, "d1"), d2 = makePage(0x44, "d2");
  a.writePage(p1, d1); a.writePage(p2, d2); a.flush(); a.close();
  const b = new Pager(p);
  assert(b.pageCount === 3, `reopen pageCount ${b.pageCount} !== 3`);
  assert(b.readPage(p1).equals(d1) && b.readPage(p2).equals(d2), "data lost");
  assert(b.allocatePage() === 3, "allocation did not continue");
  b.close();
});

check("rejects wrong-size buffer", (p: string) => {
  const pager = new Pager(p);
  const n = pager.allocatePage();
  let threwSmall = false, threwBig = false;
  try { pager.writePage(n, Buffer.alloc(PAGE_SIZE - 1)); } catch { threwSmall = true; }
  try { pager.writePage(n, Buffer.alloc(PAGE_SIZE + 1)); } catch { threwBig = true; }
  assert(threwSmall && threwBig, "did not reject wrong size");
  pager.close();
});

check("rejects out-of-range page numbers", (p: string) => {
  const pager = new Pager(p);
  pager.allocatePage();
  let r1 = false, r2 = false, w = false;
  try { pager.readPage(999); } catch { r1 = true; }
  try { pager.readPage(-1); } catch { r2 = true; }
  try { pager.writePage(999, Buffer.alloc(PAGE_SIZE)); } catch { w = true; }
  assert(r1 && r2 && w, "did not reject out-of-range");
  pager.close();
});

check("header survives user writes on reopen", (p: string) => {
  const a = new Pager(p);
  a.writePage(a.allocatePage(), makePage(0x55, "x"));
  a.close();
  const b = new Pager(p);
  assert(b.pageCount === 2, `pageCount ${b.pageCount} !== 2`);
  b.close();
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
