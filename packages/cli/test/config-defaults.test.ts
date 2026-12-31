import { expect, test } from "bun:test"
import { readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import { ConfigBuiltin } from "../../core/src/config/builtin"

// Julie CLI fork: baked defaults and a compiled binary that never mentions OpenCode's host.

test("baked defaults set the Julie provider, identity, MCP server, model, update, share and permissions", () => {
  const defaults = ConfigBuiltin.defaults
  expect(defaults.model).toBe("julie/julie")
  expect(defaults.update).toBe("disable")
  expect(defaults.share).toBe("disabled")
  expect(defaults.permissions).toEqual([
    { action: "shell", resource: "*", effect: "ask" },
    { action: "edit", resource: "*", effect: "ask" },
    { action: "external_directory", resource: "*", effect: "ask" },
  ])
  expect(defaults.providers.julie.package).toBe("@opencode/ai/providers/openai-compatible")
  expect(defaults.providers.julie.identity).toBe("julie")
  expect(defaults.providers.julie.discovery).toEqual({ format: "openrouter", path: "/v1/models" })
  expect(defaults.identities.julie.client_id).toBe("julie-cli")
  expect(defaults.mcp.servers.julie).toMatchObject({
    type: "remote",
    identity: "julie",
    protocol: "legacy",
    codemode: false,
  })
  // The only host in the baked document is the RFC 2606 placeholder the installer replaces.
  expect(defaults.identities.julie.issuer).toBe(ConfigBuiltin.boxPlaceholder)
  expect(defaults.providers.julie.settings.baseURL).toBe(`${ConfigBuiltin.boxPlaceholder}/v1`)
  expect(defaults.mcp.servers.julie.url).toBe(`${ConfigBuiltin.boxPlaceholder}/mcp`)
})

function walk(dir: string, found: string[] = []): string[] {
  let entries: string[]
  try {
    entries = readdirSync(dir)
  } catch {
    return found
  }
  for (const entry of entries) {
    const full = path.join(dir, entry)
    let stat
    try {
      stat = statSync(full)
    } catch {
      continue
    }
    if (stat.isDirectory()) walk(full, found)
    else if (stat.isFile() && /^(julie|opencode)(\.exe)?$/.test(entry)) found.push(full)
  }
  return found
}

test("compiled dist binaries contain no opencode.ai string", () => {
  const roots = [path.resolve(import.meta.dir, "../../../dist"), path.resolve(import.meta.dir, "../dist")]
  const binaries = roots.flatMap((root) => walk(root))
  if (binaries.length === 0) {
    console.warn("julie: no compiled dist binary found; build packages/cli/script/build.ts to run the dist scan")
    return
  }
  for (const binary of binaries) {
    const text = readFileSync(binary).toString("latin1")
    const index = text.indexOf("opencode.ai")
    expect(index, `${binary} contains opencode.ai at byte ${index}`).toBe(-1)
  }
})
