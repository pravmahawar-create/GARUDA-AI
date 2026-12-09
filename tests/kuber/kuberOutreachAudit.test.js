const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { computeWeeklyReport } = require('../../scripts/kuber/weekly-reply-rate-report');

test('Kuber outreach tracking: weekly reply-rate & 20-prospect template validation', () => {
  const csvPath = path.join(__dirname, '..', '..', 'data', 'kuber', 'personalized_20_prospects_template.csv');
  const lines = fs.readFileSync(csvPath, 'utf8').trim().split('\n');
  assert.strictEqual(lines.length, 21); // header + 20 rows
  assert.ok(lines[0].includes('company,website,obs_1,obs_2,obs_3,offer,price_inr,personal_opening_line'));

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kuber-track-'));
  const sheet = path.join(tmp, 'track.csv');
  fs.writeFileSync(sheet, [
    'id,week,company,channel,status,sent_at,replied_at,booked_call_at',
    '1,2026-W50,A,email,sent,2026-12-10,,',
    '2,2026-W50,B,email,opened,2026-12-10,,',
    '3,2026-W50,C,email,replied,2026-12-10,2026-12-10,',
    '4,2026-W50,D,email,booked_call,2026-12-10,2026-12-10,2026-12-10',
    '5,2026-W50,E,email,draft,,,'
  ].join('\n'), 'utf8');

  const rep = computeWeeklyReport(sheet);
  assert.strictEqual(rep.totalRows, 5);
  assert.strictEqual(rep.weeks[0].sent, 4);
  assert.strictEqual(rep.weeks[0].replied, 2);
  assert.strictEqual(rep.weeks[0].booked_call, 1);
  assert.strictEqual(rep.weeks[0].replyRatePct, 50);
  assert.strictEqual(rep.weeks[0].callRatePct, 25);
});
