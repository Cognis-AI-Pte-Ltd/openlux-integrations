/**
 * Fixed facts about the provider route this plugin registers.
 *
 * The route id is recorded in every session that used it, so it never changes.
 * It is not `openlux`: the OpenLux desktop app (built on DeepSeek Harness) already
 * declares an `openlux` route in the built-in `llm-pi-ai` adapter, and two adapters
 * claiming one route make the second registration fail.
 */
import { API_KEY_ENV, DEFAULT_BASE_URL, signupUrl } from '@openlux-integrations/shared';

export const PACKAGE_NAME = '@openlux/dsh-provider';
export const ROUTE = 'openlux-api';
export const DISPLAY_NAME = 'OpenLux';
export const DEFAULT_ORIGIN = DEFAULT_BASE_URL;

/**
 * Credential reference the key is stored under. Not `OPENLUX_API_KEY`: the DSH
 * credential store is shared by every DSH-based app on the machine (`~/.dsh`), and the
 * OpenLux desktop app keeps its own key under that name.
 */
export const KEY_REF = 'OPENLUX_DSH_API_KEY';

/** Environment variables read when no key is stored, in order. */
export const KEY_ENV_FALLBACKS = [KEY_REF, API_KEY_ENV] as const;

/** Where the "Get a key" link points, tagged with this integration's source. */
export const CONSOLE_URL = signupUrl('deepseek-harness');
