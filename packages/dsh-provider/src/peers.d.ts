// The host packages are peers: DSH provides them at run time. Their types are not
// installed here, so they are declared loosely; the end-to-end test runs the plugin
// against the real packages.
declare module '@deepseek-ai/dsh-llm';
declare module '@deepseek-ai/dsh-llm-pi-ai';
declare module '@deepseek-ai/dsh-credentials';
declare module '@deepseek-ai/schemastery';
declare module '@earendil-works/pi-ai';
declare module '@earendil-works/pi-ai/*';
