// Synthetic Lemon Squeezy data shaped like the documented API objects.
const res = (type, id, attributes) => ({ type, id: String(id), attributes, relationships: {}, links: { self: `https://api.lemonsqueezy.com/v1/${type}/${id}` } });

export function makeFixtures({ storeCountry = 'IN' } = {}) {
  return {
    stores: [res('stores', 1, { name: 'Acme Apps', slug: 'acme', country: storeCountry, currency: 'USD', total_sales: 40, total_revenue: 120000 })],
    customers: [
      res('customers', 10, { store_id: 1, name: 'Ann', email: 'ann@example.com', status: 'subscribed', country: 'US', mrr: 900, test_mode: false }),
      res('customers', 11, { store_id: 1, name: 'Bob, "Jr"', email: 'bob@example.com', status: 'subscribed', country: 'IN', mrr: 8000, test_mode: false }),
      res('customers', 12, { store_id: 1, name: 'Test', email: 'test@example.com', status: 'subscribed', country: 'US', mrr: 0, test_mode: true }),
    ],
    products: [res('products', 100, { store_id: 1, name: 'Acme Pro', status: 'published', price: 900, test_mode: false })],
    variants: [
      res('variants', 200, { product_id: 100, name: 'Monthly', has_license_keys: true, license_activation_limit: 3, status: 'published', price: 900, is_subscription: true, interval: 'month', interval_count: 1 }),
      res('variants', 201, { product_id: 100, name: 'Yearly', has_license_keys: true, license_activation_limit: 3, status: 'published', price: 9600, is_subscription: true, interval: 'year', interval_count: 1 }),
    ],
    prices: [
      res('prices', 300, { variant_id: 200, category: 'subscription', scheme: 'standard', unit_price: 900, renewal_interval_unit: 'month', renewal_interval_quantity: 1 }),
      res('prices', 301, { variant_id: 201, category: 'subscription', scheme: 'standard', unit_price: 9600, renewal_interval_unit: 'year', renewal_interval_quantity: 1 }),
    ],
    orders: [
      res('orders', 400, { store_id: 1, customer_id: 10, order_number: 1, user_email: 'ann@example.com', currency: 'USD', total: 900, status: 'paid', test_mode: false }),
      res('orders', 401, { store_id: 1, customer_id: 11, order_number: 2, user_email: 'bob@example.com', currency: 'USD', total: 9600, status: 'paid', test_mode: false }),
    ],
    'order-items': [],
    subscriptions: [
      res('subscriptions', 500, { store_id: 1, customer_id: 10, variant_id: 200, product_name: 'Acme Pro', variant_name: 'Monthly', user_name: 'Ann', user_email: 'ann@example.com', status: 'active', payment_processor: 'stripe', card_brand: 'visa', renews_at: '2027-01-05T00:00:00.000000Z', first_subscription_item: { id: 600, price_id: 300, quantity: 1 }, test_mode: false }),
      res('subscriptions', 501, { store_id: 1, customer_id: 11, variant_id: 201, product_name: 'Acme Pro', variant_name: 'Yearly', user_name: 'Bob, "Jr"', user_email: 'bob@example.com', status: 'active', payment_processor: 'paypal', card_brand: '', renews_at: '2027-02-10T00:00:00.000000Z', first_subscription_item: { id: 601, price_id: 301, quantity: 1 }, test_mode: false }),
      res('subscriptions', 502, { store_id: 1, customer_id: 10, variant_id: 200, product_name: 'Acme Pro', variant_name: 'Monthly', user_email: 'ann@example.com', status: 'expired', payment_processor: 'stripe', test_mode: false }),
      res('subscriptions', 503, { store_id: 1, customer_id: 12, variant_id: 200, product_name: 'Acme Pro', variant_name: 'Monthly', user_email: 'test@example.com', status: 'active', payment_processor: 'stripe', test_mode: true }),
    ],
    'subscription-items': [],
    'subscription-invoices': [],
    discounts: [],
    'license-keys': [
      res('license-keys', 700, { store_id: 1, customer_id: 10, order_id: 400, order_item_id: 410, product_id: 100, user_name: 'Ann', user_email: 'ann@example.com', key: '38b1460a-5104-4067-a91d-77b872934d51', key_short: 'XXXX-77b872934d51', activation_limit: 3, instances_count: 1, disabled: false, status: 'active', expires_at: null }),
      res('license-keys', 701, { store_id: 1, customer_id: 11, order_id: 401, order_item_id: 411, product_id: 100, user_name: 'Bob', user_email: 'bob@example.com', key: '=cmd|calc', key_short: 'XXXX-cmd|calc', activation_limit: 1, instances_count: 0, disabled: false, status: 'inactive', expires_at: null }),
    ],
    'license-key-instances': [res('license-key-instances', 800, { license_key_id: 700, identifier: '47596ad9-a811-4ebf-ac8a-03fc7b6d2a17', name: 'Ann-MacBook' })],
  };
}
