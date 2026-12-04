The current Fantoccini 0.22.2 release depends on webdriver 0.54, which still pins cookie 0.16 with default-features=false. The earlier 0.22.1 / webdriver 0.53 chain has the same behavior. Consequently default downstream consumers receive a version-only RUSTSEC-2026-0594 audit finding even though the affected PrivateJar module is not compiled.

Reproduce in a new directory (no browser or compilation required):

```sh
mkdir -p experiments/cookie-audit/src
cd experiments/cookie-audit
printf '[package]\nname="cookie-audit-repro"\nversion="0.0.0"\nedition="2021"\n[dependencies]\nfantoccini={version="=0.22.2",default-features=false,features=["rustls-tls"]}\n' > Cargo.toml
touch src/lib.rs
cargo generate-lockfile
cargo metadata --locked --all-features --format-version 1 > metadata.json
cargo audit --file Cargo.lock --deny warnings
jq '.packages[] | select(.name == "cookie") | {id,version,source}' metadata.json
jq '.resolve.nodes[] | select(.id | contains("cookie@0.16.2")) | .features' metadata.json
```

Expected: downstream strict audits should not report an obsolete dependency version. Actual: cookie 0.16.2 remains in the graph and audit fails, while resolved cookie features exclude private/secure. This is dependency hygiene and audit usability; it does not demonstrate an exploitable PrivateJar in Fantoccini's current feature graph.

The existing direct-cookie update PR 333 does not update webdriver's separate cookie dependency. Suggested code change: update webdriver to a cookie release with the advisory fixed (0.18.3 or later), adapt HeaderValue/cookie construction APIs as necessary, publish webdriver and update Fantoccini's webdriver requirement. If webdriver maintenance is elsewhere, please point this dependency report there; its crate manifest's repository metadata points to Mozilla's source tree.

Workarounds: do not use private/secure features; for strict downstream gates first audit the complete lock, verify `cargo metadata --locked --all-features` resolves the exact registry cookie package with no private/secure feature, and only then exclude this one inapplicable advisory in a second strict audit. Do not blanket-ignore the advisory or remove WebDriver support merely to turn CI green. Any feature change, new warning/advisory or failed metadata must remain a failure.

Evidence and conservative feature-check regression tests: https://github.com/link-foundation/browser-commander/pull/199, investigation for https://github.com/link-foundation/browser-commander/issues/198. Official advisory: https://rustsec.org/advisories/RUSTSEC-2026-0594.html.
