# Third-party notices

This project is MIT licensed. We only reuse code under MIT, BSD, Apache-2.0 or ISC licenses, and list it here.
No GPL code.

## Runtime dependencies (shipped in the site and in the offline file, `makepretty.html`)

The shipped copies carry these notices themselves, generated at build time from each package's own `LICENSE` file
(`packages/web/build/notices.ts`, ADR 0015): the site publishes `THIRD_PARTY_NOTICES.txt` and every script starts with
a comment pointing to it, and `makepretty.html` has the full text in a comment at the top. The build fails if a runtime
package is missing from them or a licence isn't on the list above.

CodeMirror 6 and its dependencies (all MIT, all by Marijn Haverbeke and others):

- `@codemirror/state` 6.7.6
- `@codemirror/view` 6.44.2
- `@codemirror/commands` 6.11.2
- `@codemirror/language` 6.13.1 (transitive, via `@codemirror/commands`)
- `@codemirror/streamparser` 6.0.0 (transitive, via `@codemirror/language`)
- `@lezer/common` 1.5.7 (transitive)
- `@lezer/highlight` 1.2.5 (transitive)
- `@lezer/lr` 1.4.13 (transitive)
- `style-mod` 4.1.5 (transitive)
- `w3c-keyname` 2.2.8 (transitive)
- `crelt` 1.0.7 (transitive)
- `@marijn/find-cluster-break` 1.0.4 (transitive)

> MIT License. Copyright (C) 2016–2024 by Marijn Haverbeke `<marijn@haverbeke.berlin>` and others.
> Permission is hereby granted, free of charge, to any person obtaining a copy of this software
> and associated documentation files (the "Software"), to deal in the Software without
> restriction, including without limitation the rights to use, copy, modify, merge, publish,
> distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
> Software is furnished to do so, subject to the following conditions: the above copyright notice
> and this permission notice shall be included in all copies or substantial portions of the
> Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED,
> INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE
> AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
> DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

`lz-string` is not shipped as a dependency: its share-link format is ported (see below). The package
itself (1.5.0) is a devDependency, used only by tests to prove the port's output is identical.

## Copied or adapted code

### lz-string 1.5.0 → `packages/web/src/lz.ts`

The compressor and decompressor for lz-string's "encoded URI component" format, ported to
TypeScript. Changes from the original: the decoder stops once its output passes a size cap, rejects
characters outside the alphabet and input that ends early, and uses a Map/Set instead of plain
objects. Source: <https://github.com/pieroxy/lz-string> (the 1.5.0 package's `LICENSE` file is MIT;
the older WTFPL header still in its `libs/lz-string.js` was superseded by that relicensing).

> MIT License. Copyright (c) 2013 pieroxy.
> Permission is hereby granted, free of charge, to any person obtaining a copy of this software
> and associated documentation files (the "Software"), to deal in the Software without
> restriction, including without limitation the rights to use, copy, modify, merge, publish,
> distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
> Software is furnished to do so, subject to the following conditions: the above copyright notice
> and this permission notice shall be included in all copies or substantial portions of the
> Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED,
> INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE
> AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
> DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
