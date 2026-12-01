import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { RESOURCES } from './api.js';
import { flattenResource, toCsv } from './csv.js';

export async function exportAll(client, outDir, { resources = RESOURCES, log = () => {} } = {}) {
  await mkdir(join(outDir, 'json'), { recursive: true });
  await mkdir(join(outDir, 'csv'), { recursive: true });

  const data = {};
  const manifest = { tool: 'lemon-exit', exported_at: new Date().toISOString(), resources: {} };

  for (const resource of resources) {
    log(`Exporting ${resource}...`);
    try {
      const items = await client.listAll(resource, {
        onPage: ({ page, lastPage, count }) => log(`  ${resource}: page ${page}${lastPage ? `/${lastPage}` : ''} (${count} so far)`),
      });
      data[resource] = items;
      await writeFile(join(outDir, 'json', `${resource}.json`), JSON.stringify(items, null, 2));
      await writeFile(join(outDir, 'csv', `${resource}.csv`), toCsv(items.map(flattenResource)));
      manifest.resources[resource] = { count: items.length };
      log(`  ${resource}: ${items.length} records`);
    } catch (err) {
      if (err.status === 401) throw new Error('The API key was rejected (401). Create a new key at app.lemonsqueezy.com/settings/api. Keys expire after one year.');
      manifest.resources[resource] = { error: err.message };
      data[resource] = [];
      log(`  ${resource}: skipped (${err.message})`);
    }
  }

  await writeFile(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return { data, manifest };
}

export async function loadExport(outDir, resources = RESOURCES) {
  const data = {};
  for (const resource of resources) {
    try {
      data[resource] = JSON.parse(await readFile(join(outDir, 'json', `${resource}.json`), 'utf8'));
    } catch {
      data[resource] = [];
    }
  }
  return data;
}
