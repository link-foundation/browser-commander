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

// Match the JS template's conservative compressed upload budget.
export function checkedTarball(result) {
  const filename = packedFilename(result);
  const [{ size, files }] = Object.values(result);
  if (
    !Number.isSafeInteger(size) ||
    size <= 0 ||
    !Array.isArray(files) ||
    !files.length ||
    !files.every(
      (file) =>
        typeof file?.path === 'string' &&
        Number.isSafeInteger(file.size) &&
        file.size >= 0
    )
  ) {
    throw new Error('Invalid npm tarball size evidence');
  }
  if (size > 157 * 1024 * 1024) {
    const largest = [...files].sort((a, b) => b.size - a.size).slice(0, 10);
    throw new Error(
      `npm tarball exceeds 157 MiB. Largest files: ${JSON.stringify(largest)}`
    );
  }
  return filename;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  console.log(
    checkedTarball(JSON.parse(readFileSync(process.argv[2], 'utf8')))
  );
}
