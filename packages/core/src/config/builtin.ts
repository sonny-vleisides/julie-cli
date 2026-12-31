export * as ConfigBuiltin from "./builtin.js"

/**
 * Julie CLI baked configuration: the lowest-priority config document, loaded before every
 * managed, integration, user, project and content document, so any config file wins.
 *
 * The box-specific origin appears here only as the RFC 2606 `.invalid` placeholder: the
 * installer writes the real box values to `~/.config/julie/julie.jsonc` (an ordinary user
 * config document layered above this one):
 *   identities.julie.issuer, providers.julie.settings.baseURL, mcp.servers.julie.url
 * (identity and MCP server objects replace whole, so the installer writes those objects
 * whole; the provider object merges field by field, so `settings.baseURL` alone suffices).
 */
export const boxPlaceholder = "https://julie.invalid"

export const defaults = {
  model: "julie/julie",
  update: "disable",
  share: "disabled",
  permissions: [
    { action: "shell", resource: "*", effect: "ask" },
    { action: "edit", resource: "*", effect: "ask" },
    { action: "external_directory", resource: "*", effect: "ask" },
  ],
  identities: {
    julie: {
      type: "oidc",
      name: "Julie",
      issuer: boxPlaceholder,
      client_id: "julie-cli",
      scope: "openid",
    },
  },
  providers: {
    julie: {
      name: "Julie",
      identity: "julie",
      env: ["JULIE_API_KEY"],
      package: "@opencode/ai/providers/openai-compatible",
      settings: { baseURL: `${boxPlaceholder}/v1` },
      discovery: { format: "openrouter", path: "/v1/models" },
      models: {
        julie: {
          name: "Julie",
          limit: { context: 128000, output: 8192 },
          capabilities: { tools: true, input: ["text"], output: ["text"] },
        },
      },
    },
  },
  mcp: {
    servers: {
      julie: {
        type: "remote",
        url: `${boxPlaceholder}/mcp`,
        identity: "julie",
        protocol: "legacy",
        codemode: false,
      },
    },
  },
} as const
