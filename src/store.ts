/**
 * Store — Phase 1: an append-style key/value store on slotted pages.
 *
 * Built ON TOP of the Pager. The Pager gives us whole 4 KB pages; this layer
 * decides how RECORDS live inside a page, and keeps an in-memory index from
 * key → location so reads are O(1) instead of a disk scan.
 *
 * ── SLOTTED PAGE LAYOUT ────────────────────────────────────────────────────
 * Every data page (pages 1..pageCount-1; page 0 is the Pager's header) looks
 * like this. Slots grow DOWN from the top; rows grow UP from the bottom; the
 * free space is the gap in the middle.
 *
 *   0    ┌─────────────────────────────┐
 *        │ page header (HEADER_SIZE)    │
 *        │ slot0 slot1 slot2 ...        │  slots grow down, offset increasing
 *        ├─────────────────────────────┤ ← pd_lower (end of slot array)
 *        │            FREE              │
 *        ├─────────────────────────────┤ ← pd_upper (start of lowest row)
 *        │ ...   row2   row1   row0     │  rows grow up, offset decreasing
 *   4095 └─────────────────────────────┘
 *
 * Page header (HEADER_SIZE bytes):
 *   bytes 0..1  pd_lower  uint16  where the next slot goes (end of slot array)
 *   bytes 2..3  pd_upper  uint16  start of the lowest row (top of free space)
 *
 * A slot (SLOT_SIZE bytes):
 *   bytes 0..1  rowOffset uint16  byte offset of the row IN THIS PAGE.
 *                                 HIGH BIT (DEAD_FLAG) = 1 means the row is dead.
 *                                 Mask with OFFSET_MASK to get the real offset.
 *   bytes 2..3  rowLength uint16  total length of the row's bytes
 *
 * A row (the bytes a live slot points at):
 *   bytes 0..1  keyLen    uint16
 *   bytes 2..   key bytes (keyLen of them), then value bytes (the rest).
 *   valueLen is DERIVED:  rowLength - 2 - keyLen
 *
 * ── INDEX ───────────────────────────────────────────────────────────────────
 * In memory:  Map<string key, { pageNo, slotNo }>   (the "ctid" of the live row)
 * Rebuilt at startup by scanning every data page's slots, skipping dead ones.
 *
 * ── YOUR JOB (Phase 1) ────────────────────────────────────────────────────────
 * Implement every method marked TODO so test/store.test.ts goes green.
 * Suggested order:
 *   1. constructor → rebuildIndex (start with an empty file; come back once
 *      put works and you want restart-persistence)
 *   2. put       (find/format a page with room; write row + slot; index.set)
 *   3. get       (index lookup → readPage → slot → slice → parse value)
 *   4. delete    (flag the slot dead; writePage; index.delete)
 *   5. update is just put on an existing key: flag the OLD row dead (it may be
 *      on a DIFFERENT page), insert the new row, repoint the index.
 *
 * Reefs to watch (we talked these through):
 *   - A freshly allocatePage()'d page is all zeros. FORMAT it first:
 *     pd_lower = HEADER_SIZE, pd_upper = PAGE_SIZE.
 *   - Space check before inserting must include the new slot:
 *     (pd_upper - pd_lower) >= rowLength + SLOT_SIZE.
 *   - Mask EVERY rowOffset you read out of a slot with OFFSET_MASK.
 *   - Index keys are STRINGS, not Buffers (Map uses value-equality for strings,
 *     reference-equality for Buffers).
 * ────────────────────────────────────────────────────────────────────────────
 */

import { Pager, PAGE_SIZE } from "./pager.js";

/** Size of a data page's header, in bytes (pd_lower + pd_upper). */
export const HEADER_SIZE = 4;
const OFF_PD_LOWER = 0;
const OFF_PD_UPPER = 2;

/** Size of one slot entry, in bytes (rowOffset + rowLength). */
export const SLOT_SIZE = 4;

/** High bit of rowOffset marks a dead row; mask leaves the 0..4095 offset. */
export const DEAD_FLAG = 0x8000;
export const OFFSET_MASK = 0x7fff;

function notImplemented(name: string): never {
  throw new Error(`Store.${name} is not implemented yet — that's your job!`);
}

/** Where a key's live row lives: page number + slot index within that page. */
interface Loc {
  pageNo: number;
  slotNo: number;
}

export class Store {
  private readonly pager: Pager;
  /** key → location of its live row. Rebuilt from disk on open. */
  private readonly index = new Map<string, Loc>();

  /**
   * Open or create the store, then rebuild the in-memory index by scanning
   * the existing data pages.
   */
  constructor(filePath: string) {
    this.pager = new Pager(filePath);
    this.rebuildIndex();
  }

  /**
   * Scan every data page (1..pageCount-1), walk its live slots, parse each
   * row's key, and populate the index with key → { pageNo, slotNo }.
   * Skip dead slots. Because update/delete kill the old copy, every live slot
   * is the current version — no version numbers needed.
   */
  private rebuildIndex(): void {
    // TODO: for pageNo = 1 .. pager.pageCount - 1:
    //   read the page, read pd_lower to know how many slots exist,
    //   for each slot: skip if DEAD_FLAG set, else parse its key and
    //   index.set(key, { pageNo, slotNo }).
    // (Leaving this empty just means restarts start cold — fine until you
    //  tackle the persistence tests.)
  }

  /** Insert or overwrite `key` with `value`. */
  put(key: string, value: Buffer): void {
    // TODO:
    //   - build the row buffer: [keyLen u16][key][value]
    //   - if key already exists, flag its old row dead (old loc may be on
    //     another page) and write that page back
    //   - find a page with room (try the last page; else allocatePage + format)
    //   - write the row at pd_upper - rowLength; write a slot at pd_lower;
    //     bump pd_upper down and pd_lower up; write the page back
    //   - index.set(key, { pageNo, slotNo })
    notImplemented("put");
  }

  /** Return the current value for `key`, or null if absent/deleted. */
  get(key: string): Buffer | null {
    // TODO:
    //   - loc = index.get(key); if none, return null
    //   - read loc.pageNo; read slot loc.slotNo → (rawOffset, rowLength)
    //   - real offset = rawOffset & OFFSET_MASK
    //   - parse keyLen, then return the value slice (a COPY, so callers can't
    //     mutate the page buffer)
    notImplemented("get");
  }

  /** Delete `key`. Returns true if it existed, false otherwise. */
  delete(key: string): boolean {
    // TODO:
    //   - loc = index.get(key); if none, return false
    //   - read loc.pageNo, set DEAD_FLAG on slot loc.slotNo's rowOffset,
    //     write the page back
    //   - index.delete(key); return true
    notImplemented("delete");
  }

  /** Force buffered writes to disk. */
  flush(): void {
    this.pager.flush();
  }

  /** Flush and close the underlying file. */
  close(): void {
    this.pager.close();
  }
}
