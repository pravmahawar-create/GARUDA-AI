const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const { buildExclusionList } = require('./build-exclusion-list');
const { checkProspectDomains, analyzeHomepageHtml } = require('./check-prospect-domains');

describe('KUBER-PROSPECT-LIST-001', () => {
  it('extracts contacted/suppressed emails and domains without excluding gmail.com as a domain', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kuber-ex-'));
    const f1 = path.join(tmp, 'dispatch.json');
    fs.writeFileSync(f1, JSON.stringify({
      email1: 'founder@acmehealth.in',
      email2: 'someone@gmail.com',
      url: 'https://www.brightsmile.co.uk/contact'
    }));

    const out = path.join(tmp, 'exclusion.json');
    const res = buildExclusionList({ sourceFiles: [f1], outPath: out });
    assert.equal(res.excludedEmails.includes('founder@acmehealth.in'), true);
    assert.equal(res.excludedEmails.includes('someone@gmail.com'), true);
    assert.equal(res.excludedDomains.includes('acmehealth.in'), true);
    assert.equal(res.excludedDomains.includes('brightsmile.co.uk'), true);
    assert.equal(res.excludedDomains.includes('gmail.com'), false);

    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('skips excluded domains, parses public homepage checks without guessing emails, and writes CSV', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kuber-chk-'));
    const exPath = path.join(tmp, 'exclusion.json');
    fs.writeFileSync(exPath, JSON.stringify({ excludedDomains: ['alreadycontacted.com'] }));

    const candPath = path.join(tmp, 'candidate_domains.txt');
    fs.writeFileSync(candPath, '# comment\nalreadycontacted.com\nfreshclinic.in\nplainblog.org\n');

    const csvPath = path.join(tmp, 'prospects_checked.csv');
    const fakeFetcher = async (domain) => {
      if (domain === 'freshclinic.in') {
        return {
          ok: true,
          usedHttps: true,
          httpStatus: 200,
          html: `<!doctype html><html><head>
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <title>Fresh Clinic Dental</title>
            <meta name="description" content="Best dental care in Indore">
          </head><body>
            <header><a href="#book">Book Appointment</a><button>Call Now</button></header>
            <footer><a href="mailto:hello@freshclinic.in">Email</a> <a href="tel:+919826012345">Call</a></footer>
          </body></html>`
        };
      }
      return {
        ok: true,
        usedHttps: false,
        httpStatus: 200,
        html: '<html><head><title>Plain Blog</title></head><body><p>No email or phone here.</p></body></html>'
      };
    };

    const res = await checkProspectDomains({
      candidatesPath: candPath,
      exclusionPath: exPath,
      csvOutPath: csvPath,
      fetcher: fakeFetcher
    });

    assert.equal(res.candidatesTotal, 3);
    assert.equal(res.skippedExcluded, 1);
    assert.equal(res.checkedCount, 2);

    const fresh = res.rows.find((r) => r.domain === 'freshclinic.in');
    assert.equal(fresh.https, true);
    assert.equal(fresh.mobile_viewport, true);
    assert.equal(fresh.has_title, true);
    assert.equal(fresh.has_description, true);
    assert.ok(fresh.above_fold_ctas.includes('Book Appointment'));
    assert.equal(fresh.public_email_present, true);
    assert.equal(fresh.public_emails, 'hello@freshclinic.in');
    assert.equal(fresh.public_phone_present, true);
    assert.equal(fresh.manual_review_needed, 'YES');

    const plain = res.rows.find((r) => r.domain === 'plainblog.org');
    assert.equal(plain.https, false);
    assert.equal(plain.mobile_viewport, false);
    assert.equal(plain.public_email_present, false);
    assert.equal(plain.public_emails, '');

    const csvText = fs.readFileSync(csvPath, 'utf8');
    assert.ok(csvText.includes('alreadycontacted.com,SKIPPED_EXCLUDED'));
    assert.ok(csvText.includes('freshclinic.in,CHECKED,true,200,true,true'));

    fs.rmSync(tmp, { recursive: true, force: true });
  });
});
