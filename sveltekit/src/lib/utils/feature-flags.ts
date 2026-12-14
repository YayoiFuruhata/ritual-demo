// This app uses @sveltejs/adapter-static, which prerenders at build time —
// there's no server at runtime to serve $env/dynamic/public, so it always
// resolves empty. $env/static/public is inlined at build time instead,
// which is what adapter-static needs.
import * as publicEnv from '$env/static/public';

/**
 * Career feature flag — defaults OFF so a checkout with no .env (e.g. the
 * public demo export) never shows career UI on shared pages, even if a
 * future export misses one of the gated spots. The private dev .env
 * sets PUBLIC_CAREER_ENABLED=true to keep the real app unchanged.
 */
export const CAREER_ENABLED = (publicEnv as Record<string, string | undefined>).PUBLIC_CAREER_ENABLED === 'true';

/**
 * The user's real career-search preferences — read from a private .env
 * (PUBLIC_CAREER_DEFAULT_LOCATION / PUBLIC_CAREER_SALARY_MIN), never
 * written as literals in source. A checkout/export with no .env gets the
 * neutral fallback ('any' / 0) regardless of CAREER_ENABLED, so these
 * values can never end up baked into a public build's source either.
 */
const envRecord = publicEnv as Record<string, string | undefined>;
type LocationMode = 'nyc_remote' | 'nyc_only' | 'remote_only' | 'any';
const VALID_LOCATION_MODES: LocationMode[] = ['nyc_remote', 'nyc_only', 'remote_only', 'any'];
const rawLocationMode = envRecord.PUBLIC_CAREER_DEFAULT_LOCATION;
export const CAREER_DEFAULT_LOCATION_MODE: LocationMode = VALID_LOCATION_MODES.includes(rawLocationMode as LocationMode)
	? (rawLocationMode as LocationMode)
	: 'any';
export const CAREER_DEFAULT_SALARY_MIN = Number(envRecord.PUBLIC_CAREER_SALARY_MIN) || 0;
