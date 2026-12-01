#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { LemonSqueezyClient } from '../src/api.js';
import { exportAll, loadExport } from '../src/export.js';
import { analyze, writeReport } from '../src/report.js';

const HELP = `lemon-exit: back up your Lemon Squeezy store and plan the move before March 31, 2027.

Usage:
  lemon-exit export [--out DIR] [--key KEY] [--include-test-mode]
      Downloads every customer, order, subscription, license key, activation,
      product, variant, price and discount (read-only) into DIR/json and DIR/csv,
      then writes DIR/migration-report.md.

  lemon-exit report [--out DIR] [--include-test-mode]
      Rebuilds the report from an existing export without calling the API.

Options:
  --out DIR              Output folder (default: ./lemon-squeezy-export)
  --key KEY              API key. Prefer the LEMONSQUEEZY_API_KEY environment variable,
                         so the key doesn't end up in your shell history.
  --include-test-mode    Count test-mode records in the report (exported either way)
  -h, --help             Show this help

Create an API key at https://app.lemonsqueezy.com/settings/api. The tool only reads.`;

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string', default: 'lemon-squeezy-export' },
      key: { type: 'string' },
      'include-test-mode': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  const cmd = positionals[0];
  if (values.help || !cmd) {
    console.log(HELP);
    return;
  }
  const outDir = resolve(values.out);
  const log = (m) => console.error(m);

  if (cmd === 'export') {
    const apiKey = values.key || process.env.LEMONSQUEEZY_API_KEY;
    const client = new LemonSqueezyClient({ apiKey, baseUrl: process.env.LEMONSQUEEZY_API_BASE || undefined, log });
    const { data } = await exportAll(client, outDir, { log });
    const r = analyze(data, { includeTestMode: values['include-test-mode'] });
    await writeReport(outDir, r);
    printSummary(r, outDir);
  } else if (cmd === 'report') {
    const data = await loadExport(outDir);
    const r = analyze(data, { includeTestMode: values['include-test-mode'] });
    await writeReport(outDir, r);
    printSummary(r, outDir);
  } else {
    console.error(`Unknown command: ${cmd}\n`);
    console.log(HELP);
    process.exitCode = 2;
  }
}

function printSummary(r, outDir) {
  const c = r.counts;
  console.log('');
  console.log(`Saved to ${outDir}`);
  console.log(`  ${c.customers} customers, ${c.orders} orders, ${c.subscriptions} subscriptions (${c.liveSubscriptions} live), ${c.licenseKeys} license keys`);
  if (r.paypalCount) console.log(`  ${r.paypalCount} live PayPal subscriptions cannot be migrated: see paypal-subscribers.csv`);
  for (const s of r.stores) {
    if (!s.managedPaymentsEligible) console.log(`  Store "${s.name}" (${s.country}) is not eligible for Stripe Managed Payments`);
  }
  console.log(`  Full report: ${outDir}/migration-report.md`);
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exitCode = 1;
});
