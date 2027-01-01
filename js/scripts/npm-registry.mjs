export function formatRegistryPackagePath(packageName) {
  return encodeURIComponent(packageName);
}

export async function isVersionPublished(
  packageName,
  version,
  fetchFn = fetch
) {
  const packagePath = formatRegistryPackagePath(packageName);
  const versionPath = encodeURIComponent(version);
  const response = await fetchFn(
    `https://registry.npmjs.org/${packagePath}/${versionPath}`,
    {
      headers: { accept: 'application/json' },
    }
  );

  if (response.status === 404) {
    return false;
  }

  if (!response.ok) {
    throw new Error(
      `Failed to check npm registry for ${packageName}@${version}: ${response.status} ${response.statusText}`
    );
  }

  const metadata = await response.json();
  if (metadata?.version !== version || metadata.name !== packageName) {
    throw new Error(
      `Unexpected registry metadata for ${packageName}@${version}`
    );
  }
  return true;
}

// npm can accept an upload before the tarball becomes publicly readable.
export function stagedPublish(output) {
  return /previously staged version/i.test(output);
}

// Policy refusals and oversized uploads cannot recover by retrying the same bytes.
export function permanentPublishFailure(output) {
  return /\b(?:E(?:401|403|404|409|413|NEEDAUTH)|npm error (?:401|403|404|409|413)|payload too large)\b/i.test(
    output
  );
}
