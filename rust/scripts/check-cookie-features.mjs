#!/usr/bin/env node
// RustSec-2026-0594 affects PrivateJar only. Cargo audit checks versions,
// whereas Cargo metadata proves whether that code can be compiled here.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function checkCookieFeatures(metadata) {
  const packages = metadata?.packages?.filter(
    (pkg) => pkg.name === 'cookie' && pkg.version === '0.16.2'
  );
  if (
    packages?.length !== 1 ||
    packages[0].source !==
      'registry+https://github.com/rust-lang/crates.io-index'
  ) {
    throw new Error('Expected the audited registry package cookie 0.16.2');
  }
  const nodes = metadata.resolve?.nodes?.filter(
    (node) => node.id === packages[0].id
  );
  const harmless = new Set(['default', 'percent-encode', 'percent-encoding']);
  if (
    nodes?.length !== 1 ||
    !Array.isArray(nodes[0].features) ||
    nodes[0].features.some((feature) => !harmless.has(feature))
  ) {
    throw new Error(
      'Cannot exclude cookie PrivateJar: missing resolution or unexpected/enabled security features'
    );
  }
  return nodes[0].features;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    const features = checkCookieFeatures(
      JSON.parse(readFileSync(process.argv[2], 'utf8'))
    );
    console.log(
      `::notice title=Cookie advisory applicability verified::RUSTSEC-2026-0594 affects PrivateJar, which is not compiled: cookie 0.16.2 resolved features ${JSON.stringify(features)} under --locked --all-features. All other advisories and warnings remain denied.`
    );
  } catch (error) {
    console.error(JSON.stringify(error.message));
    process.exitCode = 1;
  }
}
