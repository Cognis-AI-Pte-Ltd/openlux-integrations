import { SITE_URL } from './constants.ts';

/**
 * Where each integration links new users. `channel` is the OpenLux invite-channel code
 * (c_xxxxxxxx) that attributes sign-ups and top-ups; the site keeps it from whichever page
 * the link opens. `source` goes into utm_source.
 */
export const SIGNUP_SOURCES = {
  openclaw: { source: 'openclaw', channel: 'c_fq4uysaz' },
  'deepseek-harness': { source: 'deepseek-harness', channel: 'c_ucdz5wxa' },
} as const satisfies Record<string, { source: string; channel: string | undefined }>;

export type SignupSource = keyof typeof SIGNUP_SOURCES;

const CHANNEL_CODE = /^c_[a-z0-9]{8}$/;

/** Sign-up link with the invite channel and utm_source of the given integration. */
export function signupUrl(from: SignupSource, site: string = SITE_URL): string {
  const entry: { source: string; channel: string | undefined } = SIGNUP_SOURCES[from];
  const url = new URL('/', site);
  if (entry.channel !== undefined) {
    if (!CHANNEL_CODE.test(entry.channel)) throw new Error(`invalid invite channel code for ${from}`);
    url.searchParams.set('channel', entry.channel);
  }
  url.searchParams.set('utm_source', entry.source);
  return url.toString();
}
