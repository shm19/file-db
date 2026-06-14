# file-db

A from-scratch, file-based database engine in TypeScript — built to relearn systems engineering and applied algorithms. No database libraries: just `fs`, `Buffer`, and code I write myself.

See `../file-db-project-spec.md` for the full multi-phase plan.

## Setup

```bash
npm install
npm test          # run the acceptance tests once
npm run test:watch  # re-run on save (best while implementing)
npm run typecheck   # tsc --noEmit
```

---

## Phase 0 — the Pager

**What I'm building:** `src/pager.ts`, the lowest layer. The whole database is one file split into fixed-size 4 KB **pages**. The Pager reads and writes whole pages by page number, and tracks how many pages exist in a **header page** (page 0) so the count survives a restart.

**What to do:** implement every `TODO` in `src/pager.ts` until `npm test` is all green. Don't edit the tests to pass — edit the Pager.

**Suggested order:** `constructor` → `readPage`/`writePage` → `allocatePage` → `flush`/`close`.

### Acceptance criteria (encoded in `test/pager.test.ts`)

- [ ] A new file initializes with exactly the header page (`pageCount === 1`).
- [ ] `allocatePage()` returns sequential page numbers (1, 2, 3, …) and grows `pageCount`.
- [ ] A page written with `writePage` reads back byte-for-byte identical with `readPage`.
- [ ] Pages are independent — writing one never corrupts another.
- [ ] **Persistence:** after `close()`, a new `Pager` on the same file recovers all page data *and* the correct `pageCount`, and continues allocating without reusing pages. (This is the heart of Phase 0.)
- [ ] `writePage` rejects a buffer that isn't exactly `PAGE_SIZE`.
- [ ] Out-of-range page numbers throw on read and write.
- [ ] Reopening never corrupts the header page.

**Done when:** `npm test` passes all of the above.

### Why these criteria
The persistence test is the real lesson: the in-memory `pageCount` is worthless unless it's written to disk and read back on open. That "what's in memory vs. what's on disk" distinction is exactly what Phase 2 (crash recovery) is built on, so nailing it now pays off later.

### Things to resist
- Don't add caching yet — that's Phase 4 (the buffer pool). Phase 0 reads/writes straight to the file.
- Don't worry about concurrency. Single-threaded, synchronous `fs` calls are perfect here.
