// Metro for the phone app (spec 2026-11-25 §9). `src/shared/` lives outside `mobile/`: it is a
// watch folder so Metro bundles it, and its `zod` must be THIS app's copy (the one `frames.ts` sets
// to `jitless` for Hermes), not one from the repo root: two copies would leave the shared schemas on
// the default, JIT, config. Checked 2026-11-26 with a logging resolver: with the repo root's
// `node_modules` installed, `src/shared/remote/protocol.ts` resolves `zod` to
// `mobile/node_modules/zod`.
const path = require('node:path')
const { getDefaultConfig } = require('expo/metro-config')

const config = getDefaultConfig(__dirname)

config.watchFolders = [...(config.watchFolders ?? []), path.resolve(__dirname, '../src/shared')]
config.resolver.extraNodeModules = {
  ...config.resolver.extraNodeModules,
  zod: path.resolve(__dirname, 'node_modules/zod')
}

module.exports = config
