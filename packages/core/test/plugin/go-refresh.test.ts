import { expect, test } from "bun:test"
import { ProviderPlugins } from "../../src/plugin/provider"
import { PluginInternal } from "../../src/plugin/internal"

// Julie CLI fork: the OpenCode Console provider plugin (device sign-in, free models, Console config) is not
// registered, so no location ever fetches an OpenCode Console config.
test("the OpenCode Console provider plugin is not registered", () => {
  expect(ProviderPlugins.map((plugin) => plugin.id)).not.toContain("opencode.provider.opencode")
  expect(PluginInternal.guarded.has("opencode.provider.opencode")).toBe(true)
})
