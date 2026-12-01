// Builds a migration readiness report from exported Lemon Squeezy data.

import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { toCsv } from './csv.js';

export const SHUTDOWN_DATE = '2027-03-31';

// Stripe Managed Payments eligible business locations (docs.stripe.com/payments/managed-payments/eligibility, read 2026-12-01).
export const MANAGED_PAYMENTS_COUNTRIES = new Set([
  'US', 'CA',
  'AT', 'BE', 'BG', 'CH', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GB', 'GR', 'HR', 'HU', 'IE', 'IT',
  'LI', 'LT', 'LU', 'LV', 'MT', 'NL', 'NO', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK',
  'AU', 'HK', 'JP', 'SG',
]);

// Subscriptions that still bill (or will resume billing) and therefore need a new home.
const LIVE_STATUSES = new Set(['active', 'on_trial', 'past_due', 'paused']);

const attrs = (item) => item?.attributes || {};

function byId(items) {
  const map = new Map();
  for (const it of items || []) map.set(String(it.id), it);
  return map;
}

// Normalizes a recurring price to a monthly amount in minor units. Returns null when unknown.
export function monthlyAmount(unitPrice, intervalUnit, intervalQty = 1, quantity = 1) {
  if (unitPrice === null || unitPrice === undefined || !intervalUnit) return null;
  const qty = Number(intervalQty) || 1;
  const perMonth = { day: 365 / 12, week: 52 / 12, month: 1, year: 1 / 12 }[intervalUnit];
  if (perMonth === undefined) return null;
  return (Number(unitPrice) * (Number(quantity) || 1) * perMonth) / qty;
}

function subscriptionMonthly(sub, prices, variants) {
  const a = attrs(sub);
  const item = a.first_subscription_item;
  const quantity = item?.quantity ?? 1;
  const price = item?.price_id != null ? prices.get(String(item.price_id)) : null;
  if (price) {
    const p = attrs(price);
    if (p.category === 'subscription' || p.renewal_interval_unit) {
      const amount = p.unit_price ?? (p.unit_price_decimal != null ? Number(p.unit_price_decimal) : null);
      const m = monthlyAmount(amount, p.renewal_interval_unit, p.renewal_interval_quantity, quantity);
      if (m !== null) return m;
    }
  }
  // Fallback: deprecated price fields on the variant.
  const v = variants.get(String(a.variant_id));
  if (v) {
    const va = attrs(v);
    return monthlyAmount(va.price, va.interval, va.interval_count, quantity);
  }
  return null;
}

const money = (minor, currency) =>
  minor === null || Number.isNaN(minor) ? 'unknown' : `${(minor / 100).toFixed(2)} ${currency || ''}`.trim();

export function analyze(data, { now = new Date(), includeTestMode = false } = {}) {
  const keep = (items) => (items || []).filter((i) => includeTestMode || attrs(i).test_mode !== true);

  const stores = data.stores || [];
  const prices = byId(data.prices);
  const variants = byId(data.variants);
  const subs = keep(data.subscriptions);
  const keys = data['license-keys'] || [];
  const instances = data['license-key-instances'] || [];
  const customers = keep(data.customers);
  const orders = keep(data.orders);
  const currency = attrs(stores[0]).currency || '';

  const statusCounts = {};
  for (const s of subs) statusCounts[attrs(s).status] = (statusCounts[attrs(s).status] || 0) + 1;

  const live = subs.filter((s) => LIVE_STATUSES.has(attrs(s).status));
  const rows = live.map((s) => {
    const a = attrs(s);
    const monthly = subscriptionMonthly(s, prices, variants);
    return {
      subscription_id: s.id,
      customer_id: a.customer_id,
      email: a.user_email,
      name: a.user_name,
      product: a.product_name,
      variant: a.variant_name,
      status: a.status,
      payment_processor: a.payment_processor || '',
      card_brand: a.card_brand || '',
      renews_at: a.renews_at || '',
      monthly_amount: monthly === null ? '' : (monthly / 100).toFixed(2),
      can_move_to_other_provider: a.payment_processor === 'stripe' ? 'yes (card)' : 'no: customer must re-subscribe',
      _monthly: monthly,
    };
  });

  const sumMonthly = (list) => {
    let total = 0;
    let unknown = 0;
    for (const r of list) {
      if (r._monthly === null) unknown++;
      else total += r._monthly;
    }
    return { total, unknown };
  };

  const paypal = rows.filter((r) => r.payment_processor === 'paypal');
  const card = rows.filter((r) => r.payment_processor !== 'paypal');

  const shutdown = new Date(`${SHUTDOWN_DATE}T23:59:59Z`);
  const renewalsByMonth = {};
  for (const r of rows) {
    if (!r.renews_at) continue;
    const d = new Date(r.renews_at);
    if (d >= now && d <= shutdown) {
      const k = d.toISOString().slice(0, 7);
      renewalsByMonth[k] = (renewalsByMonth[k] || 0) + 1;
    }
  }

  const keyStatus = {};
  for (const k of keys) keyStatus[attrs(k).status] = (keyStatus[attrs(k).status] || 0) + 1;
  const productsWithKeys = (data.variants || []).filter((v) => attrs(v).has_license_keys).length;

  const customerCountries = {};
  for (const c of customers) {
    const k = attrs(c).country || 'unknown';
    customerCountries[k] = (customerCountries[k] || 0) + 1;
  }

  const storeInfo = stores.map((s) => {
    const a = attrs(s);
    const country = (a.country || '').toUpperCase();
    return { id: s.id, name: a.name, country, currency: a.currency, managedPaymentsEligible: MANAGED_PAYMENTS_COUNTRIES.has(country) };
  });

  return {
    generatedAt: now.toISOString(),
    currency,
    stores: storeInfo,
    counts: {
      customers: customers.length,
      orders: orders.length,
      subscriptions: subs.length,
      liveSubscriptions: live.length,
      licenseKeys: keys.length,
      licenseKeyInstances: instances.length,
      variantsWithLicenseKeys: productsWithKeys,
    },
    statusCounts,
    mrr: { all: sumMonthly(rows), paypal: sumMonthly(paypal), card: sumMonthly(card) },
    paypalCount: paypal.length,
    cardCount: card.length,
    renewalsByMonth,
    keyStatus,
    customerCountries,
    liveRows: rows,
  };
}

export function renderMarkdown(r) {
  const L = [];
  const cur = r.currency;
  L.push('# Lemon Squeezy migration readiness report');
  L.push('');
  L.push(`Generated ${r.generatedAt} by lemon-exit. Lemon Squeezy stops processing transactions, including renewals, on **March 31, 2027**.`);
  L.push('');

  L.push('## Stores');
  if (r.stores.length === 0) L.push('- No stores found in the export.');
  for (const s of r.stores) {
    L.push(`- **${s.name}** (${s.country || 'country unknown'}, ${s.currency || '?'}): Stripe Managed Payments ${s.managedPaymentsEligible ? '**available** for this business location' : '**not available** for this business location. You must move to another provider (for example Paddle, Polar or Dodo Payments)'}.`);
  }
  L.push('');

  L.push('## What you have');
  L.push(`- Customers: ${r.counts.customers}`);
  L.push(`- Orders: ${r.counts.orders}`);
  L.push(`- Subscriptions: ${r.counts.subscriptions} (${r.counts.liveSubscriptions} still billing or paused)`);
  L.push(`- License keys: ${r.counts.licenseKeys} with ${r.counts.licenseKeyInstances} activations`);
  L.push('');

  if (Object.keys(r.statusCounts).length) {
    L.push('### Subscriptions by status');
    for (const [k, v] of Object.entries(r.statusCounts).sort((a, b) => b[1] - a[1])) L.push(`- ${k}: ${v}`);
    L.push('');
  }

  L.push('## Recurring revenue that has to move');
  const fmt = (m) => `${money(m.total, cur)} per month${m.unknown ? ` (+${m.unknown} subscriptions with unknown price)` : ''}`;
  L.push(`- All live subscriptions: ${fmt(r.mrr.all)}`);
  L.push(`- Paid by card (${r.cardCount}): ${fmt(r.mrr.card)}. These can be migrated to another provider without customers re-entering card details.`);
  L.push(`- Paid by PayPal (${r.paypalCount}): ${fmt(r.mrr.paypal)}. **These cannot be migrated anywhere.** Each customer has to start a new subscription. See \`paypal-subscribers.csv\`.`);
  L.push('');

  const months = Object.keys(r.renewalsByMonth).sort();
  if (months.length) {
    L.push('### Renewals due before the shutdown');
    for (const m of months) L.push(`- ${m}: ${r.renewalsByMonth[m]}`);
    L.push('');
  }

  L.push('## License keys');
  if (r.counts.licenseKeys === 0) {
    L.push('- No license keys found. Nothing to do here.');
  } else {
    for (const [k, v] of Object.entries(r.keyStatus)) L.push(`- ${k}: ${v}`);
    L.push('');
    L.push('Stripe Managed Payments does **not** issue or validate license keys, and Lemon Squeezy has not said whether its License API keeps working after March 31, 2027. If your app calls `api.lemonsqueezy.com/v1/licenses/*`, plan a replacement before then and ship an app update that points at it. Your keys and activations are saved in `json/license-keys.json` and `json/license-key-instances.json`.');
  }
  L.push('');

  const countries = Object.entries(r.customerCountries).sort((a, b) => b[1] - a[1]).slice(0, 10);
  if (countries.length) {
    L.push('## Top customer countries');
    for (const [k, v] of countries) L.push(`- ${k}: ${v}`);
    L.push('');
    if (r.customerCountries.IN) {
      L.push('Customers in India: Lemon Squeezy says India-issued cards must be reauthorized after a migration to Managed Payments, so expect some failed renewals and plan a reminder email.');
      L.push('');
    }
  }

  L.push('## Next steps');
  const steps = [];
  steps.push('Keep this export somewhere safe. Re-run `lemon-exit export` just before you switch, so the data is current.');
  if (r.stores.some((s) => !s.managedPaymentsEligible)) steps.push('Your business location is not eligible for Stripe Managed Payments. Choose another provider and file the card-subscription transfer through the intake form at app.lemonsqueezy.com/settings/migration.');
  else steps.push('Decide between Stripe Managed Payments (migration tool opens Dec 2, 2026) and another provider. Lemon Squeezy recommends starting by mid-January 2027.');
  if (r.paypalCount) steps.push(`Email your ${r.paypalCount} PayPal subscribers with a link to re-subscribe on your new checkout, timed so nobody is charged twice.`);
  if (r.counts.licenseKeys) steps.push('Replace license-key validation and ship an app update well before March 31, 2027.');
  steps.push('Update checkout links, webhooks and API calls. Lemon Squeezy says none of them redirect automatically.');
  steps.forEach((s, i) => L.push(`${i + 1}. ${s}`));
  L.push('');
  L.push('_This report is generated from your own data and is not affiliated with Lemon Squeezy or Stripe. Double-check eligibility and dates in the official migration docs: docs.lemonsqueezy.com/migration._');
  L.push('');
  return L.join('\n');
}

export async function writeReport(outDir, r) {
  const md = renderMarkdown(r);
  await writeFile(join(outDir, 'migration-report.md'), md);
  const strip = (rows) => rows.map(({ _monthly, ...rest }) => rest);
  await writeFile(join(outDir, 'live-subscriptions.csv'), toCsv(strip(r.liveRows)));
  await writeFile(join(outDir, 'paypal-subscribers.csv'), toCsv(strip(r.liveRows.filter((x) => x.payment_processor === 'paypal'))));
  return md;
}
