/**
 * Pager — the lowest layer of the database.
 *
 * The whole database is a single file made of fixed-size PAGES laid end to end:
 *
 *     [ page 0 ][ page 1 ][ page 2 ] ...     each PAGE_SIZE bytes
 *
 * Page N lives at byte offset  N * PAGE_SIZE  in the file. Nothing above this
 * layer ever reads "a byte at offset X" or "a row" — everything is done in
 * whole pages. Get this right and Phases 1-3 sit cleanly on top.
 *
 * PAGE 0 is the HEADER PAGE (a.k.a. meta page). It is not for user data; it
 * stores metadata about the file itself so the database can be reopened later:
 *
 *     bytes 0..3   magic number   (MAGIC) — proves this file is one of ours
 *     bytes 4..7   page size      (uint32) — sanity-check on reopen
 *     bytes 8..11  page count     (uint32) — how many pages exist (incl. page 0)
 *     bytes 12..   reserved (zero for now)
 *
 * The "page count" is your free-page counter: allocatePage() hands out the next
 * page number and bumps this value, and it must SURVIVE A RESTART (that's the
 * whole point of persisting it in the file rather than just in memory).
 *
 * ─────────────────────────────────────────────────────────────────────────
 * YOUR JOB (Phase 0): implement every method marked TODO so the tests in
 * test/pager.test.ts pass. Suggested order:
 *   1. constructor (open/create the file; init header if new, read it if not)
 *   2. readPage / writePage
 *   3. allocatePage
 *   4. flush / close
 *
 * Hints:
 *   - Use the synchronous fs API: fs.openSync, fs.readSync, fs.writeSync,
 *     fs.fsyncSync, fs.closeSync, fs.fstatSync. Keeping it synchronous makes the
 *     mental model simple; you can make it async later if you want.
 *   - Open with flag "r+" if the file exists, "w+" to create it. (Tip:
 *     fs.existsSync, or open with "a+" then decide.)
 *   - A page is exactly PAGE_SIZE bytes. Allocate buffers with
 *     Buffer.alloc(PAGE_SIZE) (zero-filled) and read/write integers with
 *     buf.readUInt32BE / buf.writeUInt32BE.
 *   - readSync/writeSync take a position argument — that's pageNo * PAGE_SIZE.
 * ─────────────────────────────────────────────────────────────────────────
 */

import * as fs from "node:fs";

/** Size of every page, in bytes. 4 KB is a common, sensible default. */
export const PAGE_SIZE = 4096;

/** Identifies our file format. ("DA7A" ≈ "DATA".) Stored in page 0, bytes 0..3. */
export const MAGIC = 0xda7a0001;

/** The header page is always page 0. */
export const HEADER_PAGE_NO = 0;

// Byte offsets of the fields inside the header page (page 0).
const OFF_MAGIC = 0;
const OFF_PAGE_SIZE = 4;
const OFF_PAGE_COUNT = 8;

function notImplemented(name: string): never {
  throw new Error(`Pager.${name} is not implemented yet — that's your job!`);
}

export class Pager {
  private readonly fd: number;
  /** Total number of pages in the file, including the header page (page 0). */
  private _pageCount: number;

  /**
   * Open an existing database file, or create a new one.
   *
   * New file:  write the header page (MAGIC, PAGE_SIZE, pageCount = 1) so that
   *            page 0 exists and pageCount accounts for it.
   * Existing:  read page 0, verify MAGIC and page size match, and load
   *            pageCount into memory.
   */
  constructor(filePath: string) {
    // so first lets check if the file exists or not
    if (!fs.existsSync(filePath)) {
      // file does not exists, create the file and write the header page
      this.fd = fs.openSync(filePath, "w+");
      // write Magic, page size and page count into single buffer and write it to the file
      const buffer = Buffer.alloc(PAGE_SIZE);
      buffer.writeUInt32BE(MAGIC, OFF_MAGIC);
      buffer.writeUInt32BE(PAGE_SIZE, OFF_PAGE_SIZE);
      buffer.writeUInt32BE(1, OFF_PAGE_COUNT); // page count is 1 for header page
      fs.writeSync(this.fd, buffer, 0, PAGE_SIZE, HEADER_PAGE_NO * PAGE_SIZE);
      this._pageCount = 1;
      console.log("File created and header page written");
    } else {
      this.fd = fs.openSync(filePath, "r+");
      // create new buffer with same size as page and read the entire page size
      const headerBuf = Buffer.alloc(PAGE_SIZE);
      fs.readSync(this.fd, headerBuf, 0, PAGE_SIZE, HEADER_PAGE_NO * PAGE_SIZE);
      if (headerBuf.readUInt32BE(OFF_MAGIC) !== MAGIC) {
        throw new Error("Invalid file format");
      }
      if (headerBuf.readUInt32BE(OFF_PAGE_SIZE) !== PAGE_SIZE) {
        throw new Error("Incompatible page size");
      }
      this._pageCount = headerBuf.readUInt32BE(OFF_PAGE_COUNT);
    }
  }

  /** How many pages currently exist in the file (including page 0). */
  get pageCount(): number {
    console.log("Page count is: ", this._pageCount);
    return this._pageCount;
  }

  /**
   * Read page `pageNo` and return its PAGE_SIZE bytes as a Buffer.
   * Throw if `pageNo` is out of range (< 0 or >= pageCount).
   */
  readPage(pageNo: number): Buffer {
    // TODO: validate pageNo, read PAGE_SIZE bytes at pageNo * PAGE_SIZE, return them.
    const buffer = Buffer.alloc(PAGE_SIZE);
    if (pageNo < 0 || pageNo >= this._pageCount) {
      throw new Error("Page number out of range");
    }
    fs.readSync(this.fd, buffer, 0, PAGE_SIZE, pageNo * PAGE_SIZE);
    console.log("Page read at page number: ", pageNo);
    return buffer;
  }

  /**
   * Write `data` (must be exactly PAGE_SIZE bytes) to page `pageNo`.
   * Throw if `data.length !== PAGE_SIZE`, or if `pageNo` is out of range.
   */
  writePage(pageNo: number, data: Buffer): void {
    // TODO: validate inputs, write the bytes at pageNo * PAGE_SIZE.
    if (pageNo < 0 || pageNo >= this._pageCount) {
      throw new Error("Page number out of range");
    }
    if (data.length !== PAGE_SIZE) {
      throw new Error("Data length must be exactly PAGE_SIZE bytes");
    }
    fs.writeSync(this.fd, data, 0, PAGE_SIZE, pageNo * PAGE_SIZE);
    console.log("Page written at page number: ", pageNo);
  }

  /**
   * Allocate a brand-new page at the end of the file and return its page number.
   * Must bump pageCount AND persist the new count to the header page so it
   * survives a restart.
   */
  allocatePage(): number {
    // TODO: newPageNo = this._pageCount; grow the file by one page; increment
    //       this._pageCount; write the updated count back into the header page;
    //       return newPageNo.
    // create new page so first
    const buffer = Buffer.alloc(PAGE_SIZE);
    fs.writeSync(this.fd, buffer, 0, PAGE_SIZE, this._pageCount * PAGE_SIZE);
    this._pageCount++;
    console.log("New page allocated at page number: ", this._pageCount - 1);
    const buf = Buffer.alloc(4);
    buf.writeUInt32BE(this._pageCount, 0); // 4-byte buffer, count at offset 0
    fs.writeSync(this.fd, buf, 0, 4, HEADER_PAGE_NO * PAGE_SIZE + OFF_PAGE_COUNT);
    return this._pageCount - 1;
  }

  /** Force any buffered writes down to the physical disk (fsync). */
  flush(): void {
    fs.fsyncSync(this.fd);
  }

  /** Flush and close the underlying file descriptor. */
  close(): void {
    fs.closeSync(this.fd);
  }
}
