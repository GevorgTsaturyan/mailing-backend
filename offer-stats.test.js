import { test } from 'node:test';
import assert from 'node:assert/strict';
process.env.DB_PATH ||= ':memory:';
const { mergeStats, fetchSiteStats } = await import('./routes/offer-stats.js');

test('mergeStats joins delivered emails with site visits/claims per day+brand; skips primary', () => {
  const rows = mergeStats(
    { daily: [{ day: '2026-11-26', brand: 'serawin.net', visits: 5, visitors: 4, visits_from_email: 3, claims: 2, claimers: 2 }, { day: '2026-11-26', brand: 'primary', visits: 9, visitors: 9, visits_from_email: 0, claims: 0, claimers: 0 }] },
    [{ day: '2026-11-26', brand: 'serawin.net', n: 45 }, { day: '2026-11-26', brand: 'ardovia.co', n: 25 }],
  );
  assert.deepEqual(rows.map(r => [r.brand, r.delivered, r.visits, r.claims]), [['ardovia.co', 25, 0, 0], ['serawin.net', 45, 5, 2]]);
});

test('fetchSiteStats: null when not configured; sends the internal key', async () => {
  delete process.env.OFFERS_SITE_PORT;
  assert.equal(await fetchSiteStats(7, () => { throw new Error('must not call'); }), null);
  process.env.OFFERS_SITE_PORT = '3010'; process.env.OFFERS_SITE_INTERNAL_KEY = 'k';
  let seen;
  await fetchSiteStats(7, async (url, o) => { seen = [url, o.headers['X-Internal-Key']]; return { ok: true, json: async () => ({ daily: [] }) }; });
  assert.deepEqual(seen, ['http://127.0.0.1:3010/api/internal/stats?days=7', 'k']);
});
