import type { NextConfig } from 'next';

// Next would send statistics of every build and start. Set here, as a variable in a script is written in another
// way on Windows.
process.env.NEXT_TELEMETRY_DISABLED = '1';

const config: NextConfig = {
  // Everything stays on this computer: compressing costs time and saves nothing.
  compress: false,
  poweredByHeader: false,
  // `next dev` would write an AGENTS.md: the guides of this repository are its CLAUDE.md files.
  agentRules: false,
  // Next gives up on a request passed to the service after 30 s without an answer. The levels of a long period or a
  // slow exchange can take longer, and the browser says itself when it no longer waits.
  experimental: {
    proxyTimeout: 600_000,
    // Asks the network for newer versions at every start. The Security workflow looks for vulnerable ones.
    agentUpgrade: false,
  },
  // `pnpm check` finds type errors. Finding them again takes most of the time of a start.
  typescript: { ignoreBuildErrors: true },
};

export default config;
