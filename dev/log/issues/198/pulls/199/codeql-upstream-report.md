Rust false positive: PBKDF2 output buffer remains tainted as hard-coded key after overwrite

During the CI investigation in https://github.com/link-foundation/browser-commander/pull/199, CodeQL 2.27.6 / codeql/rust-queries 0.1.48 reports rust/hard-coded-cryptographic-value on a zero-initialized output buffer that pbkdf2_hmac completely overwrites before the derived key is used.

Reproduction from the actual analyzed repository:

1. Check out https://github.com/link-foundation/browser-commander/commit/1da7179623d34788b5041854c55c6c78a2b8998b.
2. Run the existing Security workflow, CodeQL (rust), or CodeQL Rust no-build analysis with the default code-scanning query suite. The workflow initializes build-mode: none and disables diff-informed queries.
3. Inspect the result rooted at rust/src/browser/browser_cookie_crypto.rs:27. The preserved real SARIF is https://github.com/link-foundation/browser-commander/blob/issue-198-267c57281fb5/dev/log/issues/198/pulls/199/ci-rust-1da7179.sarif.json and the actual job is https://github.com/link-foundation/browser-commander/actions/runs/47418889747/job/145341858517. The first result includes both complete data-flow paths.

The relevant source is:

```rust
let mut key = vec![0_u8; 16];
pbkdf2_hmac::<Sha1>(password.as_bytes(), b"saltysalt", iterations, &mut key);
Ok(key)
```

The returned key is later passed to AES-128-CBC. pbkdf2_hmac writes every output byte; no zero initialization survives into the cipher. The initialization is not a hard-coded cryptographic key. (This browser compatibility path also uses Chromium-defined salt/iteration parameters; that separate format constraint is not the false positive being reported here.)

Expected: do not propagate the overwritten initial buffer contents through the successful full-output PBKDF2 call. Actual: the result starts at 0_u8, passes through vec/from_elem, and follows the derived return into the cipher as though the overwrite did not occur.

Workaround: review/dismiss this exact false-positive alert in GitHub, with an explanation, while retaining the query and all other findings. A strict external SARIF gate must consult the processed alert instance for the analyzed commit/ref; raw SARIF does not encode GitHub review state. Browser Commander now verifies exact tool version, category, rule, location and message against a documented owner review. Avoid disabling the whole rule or changing the browser encryption format.

Suggested fix: model the pbkdf2 crate's pbkdf2_hmac output parameter as a full write that kills prior element-value taint for this query, while preserving taint from password/salt inputs. Add query regressions for a fully overwritten zero buffer, an actually constant key and a partially overwritten buffer so the model cannot hide a real hard-coded-key finding.
