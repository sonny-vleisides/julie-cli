import { describe, expect, test } from "bun:test"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"

// Fork proof: with only HOME set, the CLI reads `~/.config/julie/julie.jsonc` (the installer-owned
// file) over the baked defaults. The probe runs in a child process so the default Global paths are
// resolved from the temp HOME instead of the test preload's isolated roots.
const probe = path.join(import.meta.dir, "../fixture/julie-home-probe.ts")
const repo = path.resolve(import.meta.dir, "../../../..")

const installerConfig = {
  identities: {
    julie: {
      type: "oidc",
      name: "Julie",
      issuer: "https://box.example",
      client_id: "julie-cli",
      scope: "openid",
    },
  },
  providers: {
    julie: {
      name: "Julie",
      identity: "julie",
      package: "@opencode/ai/providers/openai-compatible",
      settings: { baseURL: "https://box.example/v1" },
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
      julie: { type: "remote", url: "https://box.example/mcp", identity: "julie", protocol: "legacy", codemode: false },
    },
  },
}

describe("julie home config", () => {
  test("reads ~/.config/julie/julie.jsonc when HOME is a temp directory", async () => {
    const home = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "julie-home-")))
    try {
      const configDir = path.join(home, ".config", "julie")
      const project = path.join(home, "work")
      await fs.mkdir(configDir, { recursive: true })
      await fs.mkdir(project, { recursive: true })
      const file = path.join(configDir, "julie.jsonc")
      await fs.writeFile(file, `{\n  // installer-written box values\n  ${JSON.stringify(installerConfig).slice(1)}\n`)

      const env: Record<string, string> = {}
      for (const [key, value] of Object.entries(process.env)) {
        if (value !== undefined) env[key] = value
      }
      for (const key of [
        "OPENCODE_CONFIG_DIR",
        "JULIE_CONFIG_DIR",
        "OPENCODE_TEST_HOME",
        "OPENCODE_CONFIG",
        "OPENCODE_CONFIG_CONTENT",
        "XDG_CONFIG_HOME",
        "XDG_DATA_HOME",
        "XDG_CACHE_HOME",
        "XDG_STATE_HOME",
      ]) {
        delete env[key]
      }
      env.HOME = home
      env.USERPROFILE = home
      env.TMPDIR = os.tmpdir()

      const child = Bun.spawn([process.execPath, "run", probe, project], {
        cwd: repo,
        env,
        stdout: "pipe",
        stderr: "pipe",
      })
      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
      ])
      expect({ exitCode, stderr: exitCode === 0 ? "" : stderr }).toEqual({ exitCode: 0, stderr: "" })

      const result = JSON.parse(stdout.trim().split("\n").at(-1)!)
      expect(result.config).toBe(configDir)
      const user = result.documents.find((document: { path?: string }) => document.path === file)
      expect(user?.info).toMatchObject({
        identities: { julie: { issuer: "https://box.example", client_id: "julie-cli" } },
        providers: { julie: { settings: { baseURL: "https://box.example/v1" }, identity: "julie" } },
        mcp: { servers: { julie: { url: "https://box.example/mcp", identity: "julie" } } },
      })
    } finally {
      await fs.rm(home, { recursive: true, force: true })
    }
  })
})
