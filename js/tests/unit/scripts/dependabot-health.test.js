import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stuckPulls } from '../../../../scripts/check-dependabot-health.mjs';

test('only open Dependabot PRs older than 14 days or with over two banners block health', () => {
  const banner = 'Dependabot is rebasing this PR';
  const pull = {
    state: 'open',
    user: { login: 'dependabot[bot]' },
    number: 1,
    created_at: '2026-12-01T00:00:00Z',
    body: banner.repeat(2),
  };
  const now = Date.parse('2026-12-15T00:00:00Z');
  assert.deepEqual(stuckPulls([pull], now), []);
  assert.equal(stuckPulls([pull], now + 1).length, 1);
  const repeated = { ...pull, body: banner.repeat(3) };
  assert.equal(stuckPulls([repeated], now).length, 1);
  assert.deepEqual(
    stuckPulls(
      [
        { ...repeated, state: 'closed' },
        { ...repeated, user: { login: 'other' } },
      ],
      now
    ),
    []
  );
  assert.throws(() => stuckPulls([{ ...pull, created_at: 'bad' }], now));
});
