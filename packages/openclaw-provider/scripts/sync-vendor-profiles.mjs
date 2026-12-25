/**
 * Refresh src/vendor-profiles.json from the model catalogs OpenClaw bundles for the
 * vendors whose models OpenLux serves under the same ids.
 *
 *   node scripts/sync-vendor-profiles.mjs <path to an openclaw checkout or installed package>
 *
 * Only first-party vendor catalogs are read; resellers carry their own quirks. The
 * snapshot keeps the facts that describe the model itself (name, size, modalities,
 * thinking levels, wire switches) and drops prices and vendor-platform fields.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const VENDORS = ['anthropic', 'openai', 'deepseek', 'google'];
const FIELDS = ['name', 'reasoning', 'input', 'contextWindow', 'maxTokens', 'thinkingLevelMap', 'compat'];

const root = process.argv[2];
if (!root) {
  console.error('usage: node scripts/sync-vendor-profiles.mjs <openclaw dir>');
  process.exit(1);
}

function manifestOf(vendor) {
  for (const dir of ['extensions', 'dist/extensions']) {
    const file = path.join(root, dir, vendor, 'openclaw.plugin.json');
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  }
  throw new Error(`no ${vendor} manifest under ${root}`);
}

const models = {};
for (const vendor of VENDORS) {
  const catalog = manifestOf(vendor).modelCatalog?.providers?.[vendor];
  if (!catalog) throw new Error(`${vendor} manifest has no model catalog`);
  for (const row of catalog.models ?? []) {
    if (typeof row.id !== 'string' || row.id in models || row.status === 'disabled') continue;
    const entry = { api: row.api ?? catalog.api };
    for (const field of FIELDS) if (row[field] !== undefined) entry[field] = row[field];
    // "(Legacy Alias)" and similar notes describe the vendor's own listing.
    if (typeof entry.name === 'string') entry.name = entry.name.replace(/\s*\([^)]*\)\s*$/, '');
    models[row.id] = entry;
  }
}

const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const out = fileURLToPath(new URL('../src/vendor-profiles.json', import.meta.url));
fs.writeFileSync(out, `${JSON.stringify({ openclawVersion: version, vendors: VENDORS, models }, null, 2)}\n`);
console.log(`wrote ${Object.keys(models).length} profiles from openclaw ${version}`);
