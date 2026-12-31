#!/usr/bin/env node
try {
  const { banner } = await import(new URL('../src/cli/logo.mjs', import.meta.url));
  const msg = banner();
  if (msg) console.log(msg);
} catch {
  // Never fail installation because of branding output.
}
