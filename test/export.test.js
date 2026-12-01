import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LemonSqueezyClient } from '../src/api.js';
import { exportAll, loadExport } from '../src/export.js';
import { analyze, renderMarkdown, writeReport, monthlyAmount } from '../src/report.js';
import { toCsv, flattenResource } from '../src/csv.js';
import { makeFixtures } from './fixtures.js';

// Mock JSON:API server with pagination (page size forced to 1 to exercise paging) and a 429 on first hit.
function startMock(fixtures, { failFirst = true } = {}) {
  let hits = 0;
  const seenAuth = new Set();
  const server = createServer((req, res) => {
    hits++;
    seenAuth.add(req.headers.authorization);
    if (failFirst && hits === 1) {
      res.writeHead(429, { 'retry-after': '0' });
      return res.end('{}');
    }
    const url = new URL(req.url, 'http://x');
    const resource = url.pathname.replace('/v1/', '');
    if (req.headers.authorization !== 'Bearer good-key') {
      res.writeHead(401, { 'content-type': 'application/vnd.api+json' });
      return res.end(JSON.stringify({ errors: [{ status: '401', title: 'Unauthorized' }] }));
    }
    if (!(resource in fixtures)) {
      res.writeHead(404);
      return res.end(JSON.stringify({ errors: [{ status: '404', title: 'Not Found' }] }));
    }
    const all = fixtures[resource];
    const size = 1;
    const page = Number(url.searchParams.get('page[number]') || 1);
    const lastPage = Math.max(1, Math.ceil(all.length / size));
    const data = all.slice((page - 1) * size, page * size);
    const base = `http://127.0.0.1:${server.address().port}/v1/${resource}`;
    const links = { first: `${base}?page%5Bnumber%5D=1&page%5Bsize%5D=${size}`, last: `${base}?page%5Bnumber%5D=${lastPage}&page%5Bsize%5D=${size}` };
    if (page < lastPage) links.next = `${base}?page%5Bnumber%5D=${page + 1}&page%5Bsize%5D=${size}`;
    res.writeHead(200, { 'content-type': 'application/vnd.api+json' });
    res.end(JSON.stringify({ jsonapi: { version: '1.0' }, meta: { page: { currentPage: page, lastPage, perPage: size, total: all.length } }, links, data }));
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, base: `http://127.0.0.1:${server.address().port}/v1`, seenAuth })));
}

test('exports every resource across pages, retries 429, writes JSON and CSV', async () => {
  const fixtures = makeFixtures();
  delete fixtures['order-items']; // simulate an endpoint that 404s
  const { server, base } = await startMock(fixtures);
  try {
    const out = await mkdtemp(join(tmpdir(), 'lemon-exit-'));
    const client = new LemonSqueezyClient({ apiKey: 'good-key', baseUrl: base, minIntervalMs: 0 });
    const { data, manifest } = await exportAll(client, out);
    assert.equal(data.subscriptions.length, 4);
    assert.equal(data['license-keys'].length, 2);
    assert.match(manifest.resources['order-items'].error, /404/);
    const csv = await readFile(join(out, 'csv', 'customers.csv'), 'utf8');
    assert.match(csv, /"Bob, ""Jr"""/);
    const manifestText = await readFile(join(out, 'manifest.json'), 'utf8');
    assert.ok(!manifestText.includes('good-key'), 'API key must never be written to disk');
    const reloaded = await loadExport(out);
    assert.equal(reloaded.customers.length, 3);
  } finally {
    server.close();
  }
});

test('rejected key gives a clear message', async () => {
  const { server, base } = await startMock(makeFixtures(), { failFirst: false });
  try {
    const out = await mkdtemp(join(tmpdir(), 'lemon-exit-'));
    const client = new LemonSqueezyClient({ apiKey: 'bad', baseUrl: base, minIntervalMs: 0 });
    await assert.rejects(exportAll(client, out), /API key was rejected/);
  } finally {
    server.close();
  }
});

test('analysis: MRR, PayPal risk, eligibility, test mode excluded', () => {
  const r = analyze(makeFixtures({ storeCountry: 'IN' }), { now: new Date('2026-12-01T00:00:00Z') });
  assert.equal(r.counts.liveSubscriptions, 2); // test-mode and expired excluded
  assert.equal(r.paypalCount, 1);
  assert.equal(Math.round(r.mrr.card.total), 900);
  assert.equal(Math.round(r.mrr.paypal.total), 800); // 9600/yr -> 800/mo
  assert.equal(r.stores[0].managedPaymentsEligible, false);
  assert.deepEqual(r.renewalsByMonth, { '2027-01': 1, '2027-02': 1 });
  const md = renderMarkdown(r);
  assert.match(md, /not available/);
  assert.match(md, /cannot be migrated anywhere/);
  assert.match(md, /India-issued cards/);

  const us = analyze(makeFixtures({ storeCountry: 'US' }), { now: new Date('2026-12-01T00:00:00Z') });
  assert.equal(us.stores[0].managedPaymentsEligible, true);
  const withTest = analyze(makeFixtures(), { includeTestMode: true });
  assert.equal(withTest.counts.liveSubscriptions, 3);
});

test('monthly normalization', () => {
  assert.equal(monthlyAmount(1200, 'year'), 100);
  assert.equal(monthlyAmount(1000, 'month', 3), 1000 / 3);
  assert.equal(Math.round(monthlyAmount(100, 'week')), 433);
  assert.equal(monthlyAmount(null, 'month'), null);
  assert.equal(monthlyAmount(100, 'fortnight'), null);
});

test('CSV escapes formula injection and quotes', () => {
  const csv = toCsv([{ a: '=cmd|calc', b: '-5', c: 'x,y', d: null }]);
  assert.equal(csv, "a,b,c,d\r\n'=cmd|calc,-5,\"x,y\",\r\n");
  assert.deepEqual(flattenResource({ id: '1', attributes: { urls: { receipt: 'u' }, tiers: [1] } }), { id: '1', 'urls.receipt': 'u', tiers: '[1]' });
});

test('writeReport produces csv side files', async () => {
  const out = await mkdtemp(join(tmpdir(), 'lemon-exit-'));
  await writeReport(out, analyze(makeFixtures(), { now: new Date('2026-12-01T00:00:00Z') }));
  const paypal = await readFile(join(out, 'paypal-subscribers.csv'), 'utf8');
  assert.match(paypal, /bob@example.com/);
  assert.ok(!paypal.includes('ann@example.com'));
});
