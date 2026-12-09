/**
 * 🦅 KUBER — WEEKLY REPLY-RATE & CONVERSION REPORT (READ-ONLY)
 * Reads data/kuber/outreach_tracking_sheet.csv and prints weekly funnel metrics:
 * sent, opened, replied, booked_call, replyRatePct, callRatePct.
 */

const fs = require('fs');
const path = require('path');

const DEFAULT_SHEET = path.join(__dirname, '..', '..', 'data', 'kuber', 'outreach_tracking_sheet.csv');

function computeWeeklyReport(csvPath = DEFAULT_SHEET) {
  if (!fs.existsSync(csvPath)) {
    return { totalRows: 0, weeks: [] };
  }
  const lines = fs.readFileSync(csvPath, 'utf8').split('\n').map(l => l.trim()).filter(Boolean);
  if (lines.length <= 1) return { totalRows: 0, weeks: [] };

  const headers = lines[0].split(',').map(h => h.trim());
  const byWeek = new Map();

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',');
    const row = {};
    headers.forEach((h, idx) => { row[h] = (cols[idx] || '').trim(); });
    const week = row.week || 'UNKNOWN';
    if (!byWeek.has(week)) {
      byWeek.set(week, { week, total: 0, sent: 0, opened: 0, replied: 0, booked_call: 0 });
    }
    const w = byWeek.get(week);
    w.total++;
    const st = (row.status || '').toLowerCase();
    if (st === 'sent' || st === 'opened' || st === 'replied' || st === 'booked_call') w.sent++;
    if (st === 'opened' || st === 'replied' || st === 'booked_call') w.opened++;
    if (st === 'replied' || st === 'booked_call') w.replied++;
    if (st === 'booked_call') w.booked_call++;
  }

  const weeks = Array.from(byWeek.values()).map(w => ({
    ...w,
    replyRatePct: w.sent > 0 ? Number(((w.replied / w.sent) * 100).toFixed(2)) : 0,
    callRatePct: w.sent > 0 ? Number(((w.booked_call / w.sent) * 100).toFixed(2)) : 0
  }));

  return { totalRows: lines.length - 1, weeks };
}

if (require.main === module) {
  console.log(JSON.stringify(computeWeeklyReport(), null, 2));
}

module.exports = { computeWeeklyReport };
