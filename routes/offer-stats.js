// ─── /api/offer-stats ─────────────────────────────────────────────────────────
// JWT-protected. Offer-page engagement per brand per day, fetched from the offers
// site (GET /api/internal/stats) and joined with emails delivered by that brand's
// identity on the same UTC day. Plain-text emails carry clean links (no click
// token), so this is where their engagement is measured:
//   visits / visitors — real-browser loads of the brand site (bots excluded)
//   claims / claimers — "Claim offer" presses on the site
import express from 'express';
import db from '../db.js';

const router = express.Router();

export async function fetchSiteStats(days, fetchImpl = fetch) {
  const port = process.env.OFFERS_SITE_PORT, key = process.env.OFFERS_SITE_INTERNAL_KEY;
  if (!port || !key) return null;
  const base = (process.env.OFFERS_SITE_INTERNAL_URL || `http://127.0.0.1:${port}`).replace(/\/+$/, '');
  const res = await fetchImpl(`${base}/api/internal/stats?days=${days}`, { headers: { 'X-Internal-Key': key }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`offers-site HTTP ${res.status}`);
  return res.json();
}

// Pure merge (exported for tests): site stats rows + delivered-per-day rows → table rows.
export function mergeStats(site, delivered) {
  const key = (d, b) => `${d}|${b}`;
  const rows = new Map();
  const row = (day, brand) => {
    if (!rows.has(key(day, brand))) rows.set(key(day, brand), { day, brand, delivered: 0, visits: 0, visitors: 0, visits_from_email: 0, claims: 0, claimers: 0 });
    return rows.get(key(day, brand));
  };
  for (const d of delivered) row(d.day, d.brand).delivered = d.n;
  for (const s of site?.daily || []) {
    if (s.brand === 'primary') continue; // the public site, not an email brand
    Object.assign(row(s.day, s.brand), { visits: s.visits, visitors: s.visitors, visits_from_email: s.visits_from_email, claims: s.claims, claimers: s.claimers });
  }
  return [...rows.values()].sort((a, b) => b.day.localeCompare(a.day) || a.brand.localeCompare(b.brand));
}

router.get('/', async (req, res) => {
  const days = Math.max(1, Math.min(60, Number(req.query.days) || 14));
  const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const delivered = db.prepare(`
    SELECT substr(j.started_at, 1, 10) day, si.domain brand, COUNT(*) n
    FROM jobs j JOIN sender_identities si ON si.id = j.identity_id
    WHERE j.status = 'SENT' AND j.delivery_status IN ('DELIVERED', 'SMTP_ACCEPTED') AND j.started_at >= ?
    GROUP BY day, si.domain`).all(since);
  try {
    const site = await fetchSiteStats(days);
    res.json({ available: site != null, since, rows: mergeStats(site, delivered), offers: site?.offers || [] });
  } catch (err) {
    res.json({ available: false, error: err.message, since, rows: mergeStats(null, delivered), offers: [] });
  }
});

export default router;
