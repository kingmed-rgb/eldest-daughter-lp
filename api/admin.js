// Private sales reports for the owner's dashboard page (/hq-7c4e). Read-only. Locked with BACKFILL_TOKEN (sent as a header).
//   GET /api/admin?view=reports&from=2025-01-01 -> every paid sale per product line, see _lib/reports.js
// Answers 404 to a missing or wrong key, so the endpoint does not reveal itself.
const crypto = require('crypto');
const reports = require('./_lib/reports.js');

function tokenOk(given) {
  const want = (process.env.BACKFILL_TOKEN || '').trim();
  if (!want || !given) return false;
  return crypto.timingSafeEqual(crypto.createHash('sha256').update(String(given)).digest(), crypto.createHash('sha256').update(want).digest());
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  if (!tokenOk(req.headers['x-key'])) return res.status(404).json({ error: 'not found' });
  return reports(req, res);
};
