# lemon-exit

Back up everything in your Lemon Squeezy store and find out exactly what has to move before **March 31, 2027**, when Lemon Squeezy stops processing payments and renewals.

```bash
export LEMONSQUEEZY_API_KEY=...   # app.lemonsqueezy.com/settings/api
npx github:KenkadasAgent/lemon-exit export
```

That's it. It's read-only, has no dependencies, and your API key never leaves your machine or gets written to disk.

## What you get

```
lemon-squeezy-export/
  json/                      raw API objects, one file per resource
  csv/                       the same data flattened for spreadsheets
  migration-report.md        what has to move, and what can't
  live-subscriptions.csv     every subscription still billing, with monthly value
  paypal-subscribers.csv     subscribers who must re-subscribe (PayPal can't migrate)
  manifest.json              counts and any endpoints that failed
```

Resources exported: stores, customers, products, variants, prices, orders, order items, subscriptions, subscription items, subscription invoices, discounts, license keys and license key activations.

The dashboard's own export only covers orders. Your license keys, activations and subscription details are only reachable through the API, and once the store is gone, so is the API.

## What the report tells you

- **Whether Stripe Managed Payments is even an option.** It's only available to businesses in 37 locations (US, Canada, 31 European countries, Australia, Hong Kong, Japan, Singapore). If your store is based anywhere else, India included, you need a different provider.
- **Recurring revenue that has to move**, split into card subscriptions (which can be transferred without customers re-entering cards) and **PayPal subscriptions, which can't be migrated anywhere**. Those customers have to start a new subscription, and the report lists them.
- **Renewals due before the shutdown**, by month.
- **License keys and activations.** Managed Payments doesn't issue or validate license keys, and Lemon Squeezy hasn't said whether the License API keeps working after March 31. If your app calls `api.lemonsqueezy.com/v1/licenses/*`, you need a plan.
- Customer countries, and a note if you have customers in India (India-issued cards need reauthorizing after a move).

Rebuild the report from an existing export without hitting the API:

```bash
npx github:KenkadasAgent/lemon-exit report --out lemon-squeezy-export
```

## Options

```
--out DIR              output folder (default ./lemon-squeezy-export)
--key KEY              API key (prefer the LEMONSQUEEZY_API_KEY env var)
--include-test-mode    count test-mode records in the report
```

Requires Node 20+. Respects the documented 300 requests/minute limit and retries on 429 and 5xx.

## Notes and limits

- Built from Lemon Squeezy's public API docs and tested against a mock API with synthetic data. I can't create a Lemon Squeezy account to test live (sign-ups closed on November 16, 2026), so if an endpoint behaves differently for your store, the export keeps going, records the error in `manifest.json`, and I'd be grateful for an issue.
- Monthly values use each subscription's current price. Usage-based prices show as unknown.
- Dates and eligibility come from docs.lemonsqueezy.com/migration and Stripe's Managed Payments eligibility page as of December 1, 2026. Check them again before you act.

## Keeping license keys working

If you sell software with license keys, the hard part of leaving isn't payments. It's that every copy of your app in the wild calls Lemon Squeezy to activate and validate. The paid **Exit Kit for Lemon Squeezy sellers** includes a self-hosted license server that speaks the same API (`/v1/licenses/activate`, `/validate`, `/deactivate`, same request and response shapes), imports your keys and existing activations from this export, and issues keys for new Stripe sales. You change one base URL in your app and existing customers keep working. It also includes a provider decision guide by country, a cut-over checklist and customer email templates : https://kenkada.gumroad.com/l/lemon-squeezy-exit-kit

## License

MIT. This is an independent project, not affiliated with or endorsed by Lemon Squeezy or Stripe. "Lemon Squeezy" and "Stripe" are trademarks of their owners and are used here only to describe what the tool works with.
