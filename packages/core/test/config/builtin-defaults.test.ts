import { describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { ConfigBuiltin } from "../../src/config/builtin"
import { parseInline, latest } from "../../src/config"
import { Identity } from "../../src/identity"
import { Config } from "@opencode/schema/config"

describe("Julie CLI baked defaults", () => {
  test("the built-in document decodes as a valid config", () => {
    const document = Effect.runSync(Effect.fromOption(parseInline(JSON.stringify(ConfigBuiltin.defaults))))
    expect(document.info.model).toEqual({ providerID: "julie", model: "julie" })
  })

  test("sets the Julie provider, identity, MCP server, update, share and model defaults", () => {
    const { info } = Effect.runSync(Effect.fromOption(parseInline(JSON.stringify(ConfigBuiltin.defaults))))
    expect(info.model).toEqual({ providerID: "julie", model: "julie" })
    expect(info.update).toBe("disable")
    expect(info.share).toBe("disabled")
    expect(info.providers?.julie).toMatchObject({
      name: "Julie",
      identity: "julie",
      env: ["JULIE_API_KEY"],
      package: "@opencode/ai/providers/openai-compatible",
      discovery: { format: "openrouter", path: "/v1/models" },
    })
    expect(info.providers?.julie?.models?.julie).toMatchObject({
      name: "Julie",
      limit: { context: 128000, output: 8192 },
      capabilities: { tools: true, input: ["text"], output: ["text"] },
    })
    expect(info.identities?.julie).toMatchObject({
      type: "oidc",
      name: "Julie",
      client_id: "julie-cli",
      scope: "openid",
    })
    expect(info.mcp?.servers?.julie).toMatchObject({
      type: "remote",
      identity: "julie",
      protocol: "legacy",
      codemode: false,
    })
    // The box origin only ever comes from the installer's user config; no OpenCode host is baked in.
    expect(JSON.stringify(ConfigBuiltin.defaults)).not.toContain("opencode.ai")
  })

  test("asks before shell, edit and external_directory, in that order", () => {
    const { info } = Effect.runSync(Effect.fromOption(parseInline(JSON.stringify(ConfigBuiltin.defaults))))
    expect(info.permissions).toEqual([
      { action: "shell", resource: "*", effect: "ask" },
      { action: "edit", resource: "*", effect: "ask" },
      { action: "external_directory", resource: "*", effect: "ask" },
    ])
  })

  test("a later user document overrides the box values and keeps the rest", () => {
    const builtin = Effect.runSync(Effect.fromOption(parseInline(JSON.stringify(ConfigBuiltin.defaults))))
    const user = Effect.runSync(
      Effect.fromOption(
        parseInline(
          JSON.stringify({
            identities: {
              julie: {
                type: "oidc",
                name: "Julie",
                issuer: "https://box.example",
                client_id: "julie-cli",
                scope: "openid",
              },
            },
            providers: { julie: { settings: { baseURL: "https://box.example/v1" } } },
            mcp: {
              servers: {
                julie: {
                  type: "remote",
                  url: "https://box.example/mcp",
                  identity: "julie",
                  protocol: "legacy",
                  codemode: false,
                },
              },
            },
          }),
        ),
      ),
    )
    const entries = [builtin, user]
    expect(latest(entries, "model")).toEqual({ providerID: "julie", model: "julie" })
    // Identity objects replace whole, so the installer writes the identity object.
    expect(Identity.configured(entries).julie).toMatchObject({
      type: "oidc",
      issuer: "https://box.example",
      client_id: "julie-cli",
    })
    // The provider still comes from the built-in document and points at the box.
    expect(Identity.providers(entries).get("julie")).toEqual({ identity: "julie", name: "Julie" })
    const servers = Object.assign({}, ...entries.map((entry) => entry.info.mcp?.servers ?? {}))
    expect(servers.julie).toMatchObject({ type: "remote", url: "https://box.example/mcp" })
    // Permissions from the built-in document stay in force.
    expect(entries.flatMap((entry) => entry.info.permissions ?? [])).toHaveLength(3)
  })
})
