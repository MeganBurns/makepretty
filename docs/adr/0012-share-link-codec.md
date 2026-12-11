# 0012. Share-link codec: lz-string's format, our own capped decoder

Status: Accepted · Date: 2026-12-08

## Context

CLAUDE.md §9 fixes the share-link format as `#v1:<lz-string compressToEncodedURIComponent(JSON)>`,
and §6 says a share link is attacker-written and must be capped at 100 KB decompressed, with
decompression bombs guarded against. lz-string 1.5.0 (MIT, no dependencies, no install scripts) is on
the allowed runtime list.

lz-string's decoder can't enforce that cap. Its dictionary is LZW-style: every code adds an entry one
character longer than the previous output entry, so a crafted stream in which each code refers to the
entry being created produces 1 + 2 + … + n ≈ n²/2 characters from n codes. lz-string only returns
once the whole string is built, so nothing can check the size first.

- **Proven (small scale):** `packages/web/src/lz.test.ts` builds such a stream. The real lz-string
  decodes 30 codes into 496 characters, growing quadratically.
- **Theoretical (full scale, by arithmetic, not run):** a 95,759-character link (under any link cap
  that still allows legitimate 100 KB searches) holds 40,000 such codes. lz-string would expand it to
  about 8 × 10⁸ characters (~1.6 GB of UTF-16), enough to freeze or crash the tab of anyone who opens
  the link.

A cap on the encoded length can't fix this. A link for 100 KB of hard-to-compress text is about
359,000 characters, and far shorter links already expand past any reasonable limit.

## Decision

- Keep the format exactly. `packages/web/src/lz.ts` is a port of lz-string 1.5.0's
  `compressToEncodedURIComponent` / `decompressFromEncodedURIComponent` (credited in
  `THIRD_PARTY_NOTICES.md`). Its decoder counts output as it goes and stops with `too-large` once
  output passes the cap. Every dictionary entry is built from the previous output entry, so work and
  memory stay O(cap + input). It also rejects characters outside the alphabet, impossible codes and
  input that ends before the end marker. It never throws.
- **No runtime dependency.** `lz-string@1.5.0` is an exact-pinned **devDependency**, used only by
  tests. fast-check shows our encoder's output is byte-identical to lz-string's, and that each decodes
  the other's links. The e2e suite writes its links with lz-string itself.
- Caps (`packages/web/src/share.ts`): the encoded fragment is ≤ 450,000 characters, checked before
  decompressing (a test pins the worst case for 100 KB at ~359,000). The decompressed JSON is
  ≤ 102,400 UTF-16 code units, enforced inside the decoder.
- Versions: `decodeShare()` looks the `v<digits>` prefix up in a `Map` of decoders, so `__proto__`
  and similar strings can't reach a prototype. Unknown versions get a fixed "newer version" message.
  A later format adds `v2` with its own decoder. **The v1 decoder is never changed or removed.** A
  frozen v1 link in `share.test.ts` guards this.

## Consequences

- About 200 lines of ported codec to maintain instead of a package. The format is frozen, so this
  code shouldn't need to change, and the compatibility tests catch any drift.
- One more devDependency (+1 package). It has no install scripts and never ships.
- CLAUDE.md's "allowed runtime deps" still lists `lz-string`, so switching to the package later
  wouldn't need a new ADR. It would need a decoder cap that lz-string doesn't offer, though.
- Added 2026-12-11 (step 3.4): once read, a link is removed from the address bar with
  `history.replaceState`, so the search isn't exposed by a screen share or a copied URL. The cost is
  that reloading or bookmarking the page doesn't keep the shared search; the original link still does.
  The browser may still keep the original link in its own history, which a page can't control.
