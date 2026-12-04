#!/usr/bin/env node
// npm <=11 returns an array; npm 12 returns an object keyed by package name.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function packedFilename(result) {
  if (!result || typeof result !== 'object') {
    throw new Error('Invalid npm pack JSON result');
  }
  const packages = Array.isArray(result) ? result : Object.values(result);
  const filename = packages.length === 1 ? packages[0]?.filename : undefined;
  if (typeof filename !== 'string' || !/^[^/\\:]+\.tgz$/.test(filename)) {
    throw new Error(
      'Expected exactly one npm pack tarball with a safe filename'
    );
  }
  return filename;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  console.log(
    packedFilename(JSON.parse(readFileSync(process.argv[2], 'utf8')))
  );
}
