// Injected at build time in CI via APP_VERSION; falls back to package version.
export const APP_VERSION = process.env.APP_VERSION ?? '0.1.0';
