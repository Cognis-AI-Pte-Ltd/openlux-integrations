// OpenClaw is a peer: the host provides it at run time. Its types are not installed
// here, so the two SDK subpaths used are declared loosely; the end-to-end check runs
// the built plugin inside a real OpenClaw.
declare module 'openclaw/plugin-sdk/plugin-entry';
declare module 'openclaw/plugin-sdk/provider-auth';
