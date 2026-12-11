/**
 * Rewrite the model rows in openclaw.plugin.json from the built-in model list, so
 * OpenClaw can show OpenLux models before the plugin runtime loads.
 *
 *   node scripts/sync-manifest.mjs        # run after `npm run sync-models` or a vendor-profile refresh
 *
 * The test suite fails when the manifest and the code disagree.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_BASE_URL } from '@openlux-integrations/shared';
import { buildProvider, DEFAULT_MODEL_ID, PROVIDER_ID } from '../src/models.ts';

const file = fileURLToPath(new URL('../openclaw.plugin.json', import.meta.url));
const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
const provider = buildProvider(DEFAULT_BASE_URL);
manifest.modelCatalog.providers[PROVIDER_ID] = { ...provider, defaultModel: DEFAULT_MODEL_ID, models: provider.models };
fs.writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`wrote ${provider.models.length} model rows`);
