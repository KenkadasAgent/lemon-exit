// Minimal read-only Lemon Squeezy API client: JSON:API, pagination, rate limiting, retries.

const DEFAULT_BASE = 'https://api.lemonsqueezy.com/v1';

export const RESOURCES = [
  'stores',
  'customers',
  'products',
  'variants',
  'prices',
  'orders',
  'order-items',
  'subscriptions',
  'subscription-items',
  'subscription-invoices',
  'discounts',
  'license-keys',
  'license-key-instances',
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class LemonSqueezyClient {
  constructor({ apiKey, baseUrl = DEFAULT_BASE, minIntervalMs = 210, maxRetries = 5, fetchImpl = globalThis.fetch, log = () => {} }) {
    if (!apiKey) throw new Error('Missing API key. Set LEMONSQUEEZY_API_KEY or pass --key.');
    this.apiKey = apiKey;
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    // 300 requests/minute documented limit -> stay just under 5/s.
    this.minIntervalMs = minIntervalMs;
    this.maxRetries = maxRetries;
    this.fetch = fetchImpl;
    this.log = log;
    this.lastRequestAt = 0;
  }

  async request(url) {
    for (let attempt = 0; ; attempt++) {
      const wait = this.lastRequestAt + this.minIntervalMs - Date.now();
      if (wait > 0) await sleep(wait);
      this.lastRequestAt = Date.now();

      let res;
      try {
        res = await this.fetch(url, {
          headers: {
            Accept: 'application/vnd.api+json',
            'Content-Type': 'application/vnd.api+json',
            Authorization: `Bearer ${this.apiKey}`,
          },
        });
      } catch (err) {
        if (attempt >= this.maxRetries) throw new Error(`Network error for ${redact(url)}: ${err.message}`);
        await sleep(backoff(attempt));
        continue;
      }

      if (res.status === 429 || res.status >= 500) {
        if (attempt >= this.maxRetries) throw new Error(`HTTP ${res.status} for ${redact(url)} after ${attempt + 1} attempts`);
        const retryAfter = Number(res.headers.get('retry-after'));
        const delay = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : backoff(attempt);
        this.log(`  HTTP ${res.status}, retrying in ${Math.round(delay / 1000)}s`);
        await sleep(delay);
        continue;
      }

      const text = await res.text();
      let body;
      try {
        body = text ? JSON.parse(text) : {};
      } catch {
        throw new Error(`Non-JSON response (HTTP ${res.status}) from ${redact(url)}`);
      }
      if (!res.ok) {
        const detail = body?.errors?.[0]?.detail || body?.errors?.[0]?.title || text.slice(0, 200);
        const err = new Error(`HTTP ${res.status} for ${redact(url)}: ${detail}`);
        err.status = res.status;
        throw err;
      }
      return body;
    }
  }

  // Fetches every page of a list endpoint. Returns raw JSON:API resource objects.
  async listAll(resource, { pageSize = 100, onPage } = {}) {
    const items = [];
    let url = `${this.baseUrl}/${resource}?page[size]=${pageSize}&page[number]=1`;
    let page = 1;
    while (url) {
      const body = await this.request(url);
      const data = Array.isArray(body.data) ? body.data : [];
      items.push(...data);
      const lastPage = body?.meta?.page?.lastPage;
      onPage?.({ resource, page, lastPage, count: items.length });
      const next = body?.links?.next;
      if (next) {
        url = next;
      } else if (lastPage && page < lastPage) {
        url = `${this.baseUrl}/${resource}?page[size]=${pageSize}&page[number]=${page + 1}`;
      } else {
        url = null;
      }
      page++;
      if (page > 100000) throw new Error(`Pagination did not terminate for ${resource}`);
    }
    return items;
  }

  async me() {
    return this.request(`${this.baseUrl}/users/me`);
  }
}

function backoff(attempt) {
  return Math.min(60000, 1000 * 2 ** attempt) + Math.floor(Math.random() * 250);
}

function redact(url) {
  return String(url).replace(/(api_key|key)=[^&]+/gi, '$1=***');
}
