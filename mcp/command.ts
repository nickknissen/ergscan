import { fileURLToPath } from 'node:url';

/** Set by the npm build (scripts/build-mcp.mjs); undefined when running from a checkout through tsx. */
declare const __N_ERGSNAP_MCP__: { name: string; version: string } | undefined;

const published = typeof __N_ERGSNAP_MCP__ === 'undefined' ? null : __N_ERGSNAP_MCP__;

export const VERSION = published?.version ?? '0.0.0-dev';

/** How the user runs this tool, for the commands it prints. */
export const COMMAND = published
  ? `npx -y ${published.name}`
  : `node ${fileURLToPath(new URL('./n-ergsnap-mcp.mjs', import.meta.url))}`;
