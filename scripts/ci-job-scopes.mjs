// Files consumed by each check. Keep these paths with the workflows that use
// them, especially fixtures and helpers outside a language's own directory.
const javascript =
  /^js\/(?:src\/|bin\/|extension\/|scripts\/|package(?:-lock)?\.json$|bunfig\.toml$)/;
const python = /^python\/(?:src\/|pyproject\.toml$|uv\.lock$)/;
const rust = /^rust\/(?:src\/|protocol\/|Cargo\.(?:toml|lock)$)/;
const jsSetup = [/^\.node-version$/, /^\.github\/actions\/setup-npm\//];
const pythonSetup = [/^\.github\/actions\/setup-locked-python\//];
const testRunner =
  /^scripts\/(?:run-with-budget-warning\.sh|simulate-fresh-merge\.sh)$/;
const jsTests = /^js\/tests\/(?:fixtures|helpers)\//;
const pythonTestSetup =
  /^python\/tests\/(?:conftest\.py$|(?:fixtures|helpers)\/|e2e\/(?:conftest\.py$|(?:fixtures|helpers)\/))/;
const rustTests = /^rust\/tests\/(?:support\/|fixtures\/)/;
// The repository-root fixtures are read by the unit tests of all three
// languages (js/tests/unit/browser/*, python/tests/unit/browser/*,
// rust/tests/*), so they live outside every language scope above. Without
// this route a fixture edit selected no test job at all (issue #218). Each
// test job also requires a successful lint job.
const sharedFixtures = /^tests\/fixtures\//;
const goManifest = /(?:^|\/)go\.(?:mod|sum)$/;
const goChecks = [goManifest, /\.go$/];
const pythonBridge =
  /^js\/(?:src\/|bin\/|extension\/|package(?:-lock)?\.json$)/;
const nativeDriver = /^experiments\/issue-110\/resolve-webdriver\.mjs$/;
const reactFixture = /^js\/examples\/react-test-app\//;
const browserMatrix =
  /^(?:README\.md$|docs\/(?:browser-support\.md$|feature-parity(?:\.md$|\/))|scripts\/(?:generate-browser-support|generate-feature-parity)\.mjs$|js\/src\/browser\/browser-sources\.json$)/;
const markdown = /\.(?:md|html)$/i;
const nodeFiles = /\.(?:[cm]?js|jsx|[cm]?ts|tsx)$/;
const npmManifest = /(?:^|\/)(?:package(?:-lock)?\.json|npm-shrinkwrap\.json)$/;
const cargoManifest = /(?:^|\/)Cargo\.(?:toml|lock)$/;
const pythonManifest =
  /(?:^|\/)(?:pyproject\.toml|uv\.lock|requirements[^/]*\.txt)$/;
const policyFiles =
  /^\.github\/(?:actionlint\.yaml|zizmor\.yml)$|^scripts\/check-ci-workflows\.mjs$/;
const workflowFiles = /^\.github\/(?:actions\/|workflows\/)/;
const regularFiles = /./;

const javascriptChecks = [
  javascript,
  ...jsSetup,
  testRunner,
  /^js\/(?:tests\/|eslint\.config\.js$|\.jscpd(?:-baseline)?\.json$|\.prettierignore$|\.changeset\/)/,
  /^\.prettierrc$/,
  // Unit tests read repository scripts and configuration directly.
  /^scripts\/|^\.pre-commit-config\.yaml$/,
];
const pythonChecks = [
  /^scripts\/check_release_files\.py$/,
  python,
  pythonBridge,
  ...pythonSetup,
  testRunner,
  /^python\/(?:tests\/|scripts\/|changelog\.d\/)/,
];
const rustChecks = [
  /^scripts\/check_release_files\.py$/,
  rust,
  testRunner,
  /^rust\/(?:tests\/|examples\/|scripts\/|changelog\.d\/)/,
  /^scripts\/(?:generate-playwright-protocol|generate-puppeteer-bindings|puppeteer-api)\.mjs$/,
];
const languageChecks = [javascript, python, rust, ...jsSetup, ...pythonSetup];
const safari = {
  'safari-js': [
    javascript,
    ...jsSetup,
    jsTests,
    /^js\/tests\/e2e\/safari\.e2e\.test\.js$/,
  ],
  'safari-python': [
    python,
    ...pythonSetup,
    /^python\/tests\/(?:conftest\.py$|e2e\/(?:conftest|test_safari)\.py$)/,
  ],
  'safari-rust': [rust, rustTests, /^rust\/tests\/safari_webdriver\.rs$/],
};

const workflows = {
  js: {
    lint: [
      ...javascriptChecks,
      sharedFixtures,
      reactFixture,
      /^js\/examples\/.*\.[cm]?js$/,
    ],
    test: [...javascriptChecks, sharedFixtures],
    'release-preflight': [
      javascript,
      ...jsSetup,
      /^js\/\.changeset\/|^scripts\/preflight-credentials\.sh$/,
    ],
    'changeset-check': [
      javascript,
      ...jsSetup,
      /^js\/(?:tests\/|\.changeset\/)/,
    ],
  },
  python: {
    lint: [...pythonChecks, sharedFixtures],
    test: [...pythonChecks, sharedFixtures],
    'release-preflight': [
      python,
      ...pythonSetup,
      /^python\/(?:changelog\.d\/|scripts\/)|^scripts\/preflight-credentials\.sh$/,
    ],
    changelog: [
      /^scripts\/check-changelog-fragment\.mjs$/,
      python,
      /^python\/(?:tests\/|scripts\/|changelog\.d\/)/,
    ],
  },
  rust: {
    lint: [...rustChecks, sharedFixtures],
    test: [...rustChecks, sharedFixtures],
    'no-openssl': [rust],
    'release-preflight': [
      rust,
      /^rust\/(?:changelog\.d\/|scripts\/)|^scripts\/preflight-credentials\.sh$/,
    ],
    changelog: [
      /^scripts\/check-changelog-fragment\.mjs$/,
      rust,
      /^rust\/(?:tests\/|changelog\.d\/)/,
    ],
  },
  'ci-policy': {
    check: [workflowFiles, policyFiles],
    actionlint: [workflowFiles, policyFiles],
    shellcheck: [/\.sh$/],
    zizmor: [workflowFiles, policyFiles],
  },
  docs: {
    'build-docs': [
      javascript,
      rust,
      ...jsSetup,
      testRunner,
      /^js\/(?:jsdoc\.json|README\.md)$/,
    ],
  },
  'feature-parity': {
    matrix: [
      browserMatrix,
      /^js\/tests\/|^python\/tests\/|^rust\/(?:src|tests)\//,
    ],
  },
  links: {
    'link-checker': [
      markdown,
      /^\.lycheeignore$|^scripts\/check-web-archive\.mjs$/,
    ],
  },
  parity: {
    parity: [
      javascript,
      python,
      ...jsSetup,
      ...pythonSetup,
      jsTests,
      pythonTestSetup,
      /^experiments\/(?:fingerprint-parity|issue-110|issue-146)\//,
      /^js\/tests\/e2e\/(?:webdriver|engine-matrix|fingerprint-parity|measure-parity)\./,
    ],
    cli: [
      ...languageChecks,
      jsTests,
      /^js\/tests\/e2e\/(?:cli|api-coverage)\.|^tests\/cli-contract\//,
    ],
    'storage-state': [
      javascript,
      rust,
      ...jsSetup,
      rustTests,
      /^rust\/tests\/storage_state_smoke\.rs$/,
    ],
    snapshots: [
      ...languageChecks,
      pythonTestSetup,
      /^python\/tests\/e2e\/test_(?:reusable_session|snapshot|puppeteer_bridge|trace_recording|engine_matrix|selector_identity|real_browser_webdriver|portable_storage_state)\.py$/,
      rustTests,
      nativeDriver,
      /^experiments\/issue-179\//,
      /^rust\/tests\/(?:reusable_session|snapshot|parity|webdriver|playwright_driver|puppeteer_bridge|trace_record_real_browser|launch_smoke|connect_smoke|real_browser_smoke)\.rs$/,
    ],
    'engine-suites': [
      javascript,
      ...jsSetup,
      jsTests,
      /^experiments\/issue-179\//,
      /^js\/tests\/e2e\/(?:navigation-budget|reusable-session|click-readiness|downloads|traces|issue-160|issue-162-recording|issue-166-policy|capture|selector-identity|startup-readiness|browser-handoff|chrome-for-testing)\./,
    ],
    'fixture-suites': [
      javascript,
      ...jsSetup,
      jsTests,
      reactFixture,
      /^js\/tests\/e2e\/(?:playwright|puppeteer)\./,
    ],
    'persistent-profile': [
      /^scripts\/prepare-firefox\.sh$/,
      javascript,
      python,
      ...jsSetup,
      ...pythonSetup,
      jsTests,
      pythonTestSetup,
      /^python\/tests\/e2e\/test_persistent_profile\.py$/,
      /^js\/tests\/e2e\/issue-187-session-cookies\./,
    ],
    'rust-persistent-profile': [
      /^scripts\/prepare-firefox\.sh$/,
      javascript,
      rust,
      ...jsSetup,
      rustTests,
      nativeDriver,
      /^rust\/tests\/persistent_profile\.rs$/,
    ],
  },
  quality: {
    'secrets-scan': [regularFiles],
    'go-test': goChecks,
    'c-check': [/\.c$/],
    'dependabot-health': [
      /^scripts\/check-dependabot-health\.mjs$|^\.github\/dependabot\.yml$/,
    ],
    'version-check': [
      /^js\/package\.json$|^python\/pyproject\.toml$|^rust\/Cargo\.toml$|^scripts\/check-version-modification\.mjs$/,
    ],
    'file-line-limits': [
      markdown,
      nodeFiles,
      /\.(?:py|rs|go|c|sh)$|^\.github\/(?:workflows|actions)\/|^scripts\/check-file-line-limits\.sh$/,
    ],
    'shared-fingerprint-assets': [
      /^scripts\/check-shared-fingerprint-assets\.sh$|^js\/extension\/|\/(?:extension_assets|fingerprint|parity)\/|\/(?:launch-restrictions\.json|browser-sources\.json|migration\/(?:chromium-history\.sql|capabilities\.json))$/,
    ],
    'validate-docs': [
      markdown,
      browserMatrix,
      /\/browser\/migration\/capabilities\.json$|^scripts\/(?:check-required-docs\.sh|generate-migration-support\.mjs)$/,
    ],
    'repo-scripts-lint': [
      /^(?:scripts|experiments|rust\/scripts)\/.*\.[cm]?js$|^(?:js\/)?eslint\.config\.js$|^\.prettierrc$/,
      npmManifest,
      ...jsSetup,
    ],
  },
  safari,
  security: {
    'codeql-js': [nodeFiles, npmManifest],
    'codeql-python': [/\.py$/, pythonManifest],
    'codeql-rust': [/\.rs$/, cargoManifest],
    'codeql-actions': [workflowFiles, /^\.github\/codeql\//],
    'go-audit': goChecks,
    'dependency-review': [
      goManifest,
      npmManifest,
      pythonManifest,
      cargoManifest,
      workflowFiles,
      /^\.github\/dependabot\.yml$|^\.pre-commit-config\.yaml$|^scripts\/check-dependency-graph\.sh$/,
    ],
    'npm-audit': [
      npmManifest,
      /^scripts\/npm-pack-result\.mjs$/,
      javascript,
      ...jsSetup,
      /^scripts\/audit-npm-locks\.sh$|^experiments\/issue-(?:164|168)\//,
    ],
    'cargo-audit': [
      cargoManifest,
      /^scripts\/audit-cargo-locks\.sh$|^experiments\/issue-195\//,
    ],
    'python-audit': [
      pythonManifest,
      /^python\/src\//,
      ...pythonSetup,
      /^python\/scripts\/audit_dependencies\.py$/,
    ],
  },
};

const sharedPlanner =
  /^\.(?:node-version|gitattributes)$|^\.github\/actions\/plan-checks\/|^scripts\/(?:ci-job-scopes\.mjs|plan-ci\.mjs|changed-files\.mjs|check-pipeline-status\.sh|debug-print\.mjs)$/;
const excluded =
  /(?:^|\/)\.gitkeep$|^(?:dev\/log|ci-logs)\/|^docs\/case-studies\/[^/]+\/(?:template-snapshots|ci-logs|ci-metadata|analysis-artifacts)\/|^experiments\/issue-128\/cargo-audit-warnings\//;

export function selectJobs(workflow, files, eventName) {
  const scopes = workflows[workflow];
  if (!scopes) {
    throw new Error(`Unknown CI workflow: ${workflow}`);
  }
  if (eventName === 'schedule' && workflow === 'quality') {
    return ['secrets-scan', 'dependabot-health'];
  }
  const inputs = files?.filter((file) => !excluded.test(file));
  const fullRun =
    !inputs || eventName === 'schedule' || eventName === 'workflow_dispatch';
  const checkWorkflow = (file) =>
    sharedPlanner.test(file) ||
    file === `.github/workflows/${workflow}.yml` ||
    (workflow === 'security' &&
      /^\.github\/codeql\/|^scripts\/check-codeql-results\.mjs$/.test(file));
  return Object.entries(scopes)
    .filter(([job, patterns]) => {
      if (
        ['changeset-check', 'changelog', 'version-check'].includes(job) &&
        eventName !== 'pull_request'
      ) {
        return false;
      }
      if (
        job === 'secrets-scan' &&
        files?.some((file) => /^dev\/log\//.test(file))
      ) {
        return true;
      }
      if (fullRun) {
        return true;
      }
      return inputs.some((file) => {
        if (checkWorkflow(file)) {
          return !['changeset-check', 'changelog'].includes(job);
        }
        if (workflow === 'safari' && file === 'scripts/reset-safari-ci.sh') {
          return true;
        }
        if (workflow === 'parity' && testRunner.test(file)) {
          return true;
        }
        // PR validation uses separate checks for docs and release notes.
        if (
          markdown.test(file) &&
          ['js', 'python', 'rust', 'parity', 'safari'].includes(workflow)
        ) {
          return (
            /\/(?:\.changeset|changelog\.d)\//.test(file) &&
            !['parity', 'safari'].includes(workflow) &&
            (eventName === 'push' ||
              ['changelog', 'changeset-check'].includes(job)) &&
            patterns.some((pattern) => pattern.test(file))
          );
        }
        return patterns.some((pattern) => pattern.test(file));
      });
    })
    .map(([job]) => job);
}
