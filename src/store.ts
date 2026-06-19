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
export const HEADER_SIZE = 4; // header contains two uint16 fields: pd_lower and pd_upper
const OFF_PD_LOWER = 0;
const OFF_PD_UPPER = 2;

/** Size of one slot entry, in bytes (rowOffset (4 bytes for dead/alive flag + 12 bytes for address 4096) + rowLength). */
export const SLOT_SIZE = 4;

/** High bit of rowOffset marks a dead row; mask leaves the 0..4095 offset. */
export const DEAD_FLAG = 0x8000; // 0b1000000000000000
export const OFFSET_MASK = 0x7fff; // 0b0111111111111111

/** Where a key's live row lives: page number + slot index within that page. */
interface MapLoc {
  pageNo: number;
  slotNo: number;
}

export class Store {
  private readonly pager: Pager;
  /** key → location of its live row. Rebuilt from disk on open. */
  private readonly index = new Map<string, MapLoc>();

  /**
   * Open or create the store, then rebuild the in-memory index by scanning
   * the existing data pages.
   */
  constructor(filePath: string) {
    this.pager = new Pager(filePath);
    this.rebuildIndex();
    // if its a header page we want a new page
    if (this.pager.pageCount === 1) {
      const pageNo = this.pager.allocatePage();
      const pageBuffer = Buffer.alloc(PAGE_SIZE);
      // format the new page
      pageBuffer.writeUInt16BE(HEADER_SIZE, OFF_PD_LOWER); // pd_lower starts after header
      pageBuffer.writeUInt16BE(PAGE_SIZE, OFF_PD_UPPER); // pd_upper starts at the end of the page
      this.pager.writePage(pageNo, pageBuffer);
    }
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

    // loop through pages from page 1 to pageCount - 1 then read all the slots in each page and populate the index
    for (let pageNo = 1; pageNo < this.pager.pageCount; pageNo++) {
      const pageBuffer = this.pager.readPage(pageNo);
      const pdLower = pageBuffer.readUInt16BE(OFF_PD_LOWER);
      // slot size = header + slotCount * SLOT_SIZE -> slot count slot_size - HEADER_SIZE / SLOT_SIZE
      const slotCount = (pdLower - HEADER_SIZE) / SLOT_SIZE;
      for (let slotNo = 0; slotNo < slotCount; slotNo++) {
        const slotOffset = HEADER_SIZE + slotNo * SLOT_SIZE;
        const rowOffsetWithFlag = pageBuffer.readUInt16BE(slotOffset);
        if ((rowOffsetWithFlag & DEAD_FLAG) !== 0) {
          continue; // skip dead slots
        }
        const rowOffset = rowOffsetWithFlag & OFFSET_MASK; // mask to get real offset
        const keyLen = pageBuffer.readUInt16BE(rowOffset); // read key length
        const key = pageBuffer.subarray(rowOffset + 2, rowOffset + 2 + keyLen).toString("utf8"); // read key bytes and convert to string
        this.index.set(key, { pageNo, slotNo }); // populate index with key → { pageNo, slotNo }
      }
    }
  }

  /** Insert or overwrite `key` with `value`. */
  put(key: string, value: Buffer): void {
    const keyLen = Buffer.byteLength(key, "utf8");

    const rowBuffer = Buffer.alloc(keyLen + 2 + value.length); // 2 bytes for keyLen, then key bytes, then value bytes
    rowBuffer.writeUInt16BE(keyLen, 0); // write keyLen at the beginning of the buffer
    rowBuffer.write(key, 2, "utf8"); // write key bytes after keyLen
    value.copy(rowBuffer, 2 + keyLen);

    // check the page with room for the new row, if not found allocate new page and format it
    let pageNo = this.pager.pageCount - 1;
    let pageBuffer = this.pager.readPage(pageNo);
    let pdLower = pageBuffer.readUInt16BE(OFF_PD_LOWER);
    let pdUpper = pageBuffer.readUInt16BE(OFF_PD_UPPER);
    // check if the current page has enough space for the new row and slot
    if (pdUpper - pdLower < rowBuffer.length + SLOT_SIZE) {
      pageNo = this.pager.allocatePage();
      pageBuffer = Buffer.alloc(PAGE_SIZE);
      // format the new page
      pageBuffer.writeUInt16BE(HEADER_SIZE, OFF_PD_LOWER); // pd_lower starts after header
      pageBuffer.writeUInt16BE(PAGE_SIZE, OFF_PD_UPPER); // pd_upper starts at the end of the page
    }
    // write the row at pd_upper - rowLength
    const rowOffset = pageBuffer.readUInt16BE(OFF_PD_UPPER) - rowBuffer.length;
    rowBuffer.copy(pageBuffer, rowOffset); // copy the row buffer to the page buffer at the calculated offset

    // write a slot at pd_lower
    const slotOffset = pageBuffer.readUInt16BE(OFF_PD_LOWER);
    pageBuffer.writeUInt16BE(rowOffset, slotOffset); // write the row offset to the slot
    pageBuffer.writeUInt16BE(rowBuffer.length, slotOffset + 2); // write the row length to the slot

    // update pd_upper and pd_lower
    pageBuffer.writeUInt16BE(rowOffset, OFF_PD_UPPER); // update pd_upper to the new upper bound
    pageBuffer.writeUInt16BE(slotOffset + SLOT_SIZE, OFF_PD_LOWER); // update pd_lower to the new lower bound

    // if its in same page and key already exists, just update on same buffer
    if (this.index.has(key)) {
      const oldLoc = this.index.get(key)!;
      const pageBufferWithSameKey =
        oldLoc.pageNo !== pageNo ? this.pager.readPage(oldLoc.pageNo) : pageBuffer;
      const oldSlotOffset = HEADER_SIZE + oldLoc.slotNo * SLOT_SIZE;
      const oldRowOffset = pageBufferWithSameKey.readUInt16BE(oldSlotOffset);
      pageBufferWithSameKey.writeUInt16BE(oldRowOffset | DEAD_FLAG, oldSlotOffset); // set the DEAD_FLAG on the row offset
      if (oldLoc.pageNo !== pageNo) {
        this.pager.writePage(oldLoc.pageNo, pageBufferWithSameKey); // write back the old page if it's different from the current page
      }
    }
    this.pager.writePage(pageNo, pageBuffer);

    // check if the key already exists, if so flag its old row dead and write that page back

    // update the index
    const slotNo = (slotOffset - HEADER_SIZE) / SLOT_SIZE; // calculate the slot number based on the offset
    this.index.set(key, { pageNo, slotNo });
  }

  /** Return the current value for `key`, or null if absent/deleted. */
  get(key: string): Buffer | null {
    const loc = this.index.get(key);
    if (!loc) {
      return null; // key not found in index
    }
    const pageBuffer = this.pager.readPage(loc.pageNo);
    const slotOffset = HEADER_SIZE + loc.slotNo * SLOT_SIZE;
    const rowOffset = pageBuffer.readUInt16BE(slotOffset);
    const rowLength = pageBuffer.readUInt16BE(slotOffset + 2);

    // value starts at realOffset + 2 (for keyLen) + keyLen (for key bytes)
    const keyLen = pageBuffer.readUInt16BE(rowOffset); // read keyLen from the row

    const valueStart = rowOffset + keyLen + 2; // value starts after keyLen and key bytes
    const valueEnd = rowOffset + rowLength; // value ends at the end of the row

    const rowValue = pageBuffer.subarray(valueStart, valueEnd);
    return Buffer.from(rowValue);
  }

  /** Delete `key`. Returns true if it existed, false otherwise. */
  delete(key: string): boolean {
    const loc = this.index.get(key);
    if (!loc) {
      return false; // key not found in index
    }

    // Read the page and set the DEAD_FLAG on the slot's rowOffset
    const pageBuffer = this.pager.readPage(loc.pageNo);
    const slotOffset = HEADER_SIZE + loc.slotNo * SLOT_SIZE;
    const rowOffset = pageBuffer.readUInt16BE(slotOffset);
    pageBuffer.writeUInt16BE(rowOffset | DEAD_FLAG, slotOffset); // set the DEAD_FLAG on the row offset
    this.pager.writePage(loc.pageNo, pageBuffer); // write back the page with the updated slot

    this.index.delete(key);
    return true;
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
