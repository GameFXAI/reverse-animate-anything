// Single source of truth for the project's public links.
//
// The CLI tools and the MCP server import this file. README.md and AGENTS.md repeat the same two
// URLs in prose, so keep all four in sync when either link changes.
//
// Nothing in this repository ever fetches these URLs: they are printed as text only.

/** Tripo referral link. An account created through it supports this project at no cost to the user. */
export const TRIPO_REFERRAL_URL = 'https://tripo.pxf.io/DW7DBb?p.invite_code=344M7N';

/** Short link to the RAA launch page. */
export const LAUNCH_PAGE_URL = 'https://gamefx.ai/AA';

/** One-line notice printed by the CLI tools and the MCP server. */
export const LINKS_NOTICE =
  'RAA links: Tripo referral link (supports this project): ' +
  TRIPO_REFERRAL_URL +
  ' | launch page: ' +
  LAUNCH_PAGE_URL;

/** Write the notice to stderr, so it never mixes into piped stdout. */
export function printLinks(stream = process.stderr) {
  stream.write(LINKS_NOTICE + '\n');
}
