import { NodeServices } from "@effect/platform-node"
import { expect, test } from "bun:test"
import { Console, Effect, Option, Stdio } from "effect"
import { Commands, Server } from "../src/commands/commands"
import { Runtime } from "../src/framework/runtime"
import { julieLogin, loginDefaults } from "../src/commands/handlers/auth/login"

test("login is a top-level command that signs in to Julie", async () => {
  const [root, login, auth] = await Promise.all([
    run(["--help"]),
    run(["login", "--help"]),
    run(["auth", "login", "--help"]),
  ])

  expect(root.help).toMatch(/^\s+login\s/m)
  expect(root.help).toContain("Sign in to Julie")
  expect(root.help).toContain("Julie CLI")
  expect(login.help).toContain("opencode login [flags] [<target>]")
  expect(login.help).toContain("Sign in to Julie")
  expect(auth.help).toContain("connect an integration")
})

test("login defaults to the Julie integration and its OIDC identity method", () => {
  expect(julieLogin).toEqual({ target: "julie", method: "identity:julie" })
  expect(loginDefaults({})).toEqual({ target: "julie", method: "identity:julie" })
  expect(loginDefaults({ target: "openai" })).toEqual({ target: "openai", method: "identity:julie" })
  expect(loginDefaults({ method: "key" })).toEqual({ target: "julie", method: "key" })
  expect(loginDefaults({ target: "julie", method: "identity:julie" })).toEqual({
    target: "julie",
    method: "identity:julie",
  })
})

test("login parses the same input as auth login, so auth login julie keeps working", async () => {
  const url = "http://127.0.0.1:4096"
  const args = ["julie", "--method", "identity:julie", "--answer", "key=value", "--server", url]
  const [login, auth] = await Promise.all([run(["login", ...args]), run(["auth", "login", ...args])])
  const parsed = {
    input: { target: Option.some("julie"), method: Option.some("identity:julie"), answer: ["key=value"] },
    server: Option.some(url),
  }

  expect(login.calls).toEqual([{ command: "login", ...parsed }])
  expect(auth.calls).toEqual([{ command: "auth login", ...parsed }])
})

async function run(args: ReadonlyArray<string>) {
  const pages: string[] = []
  const calls: Array<{ command: string; input: unknown; server: unknown }> = []
  const capture = (command: string) => async () => ({
    default: (input: unknown) =>
      Effect.gen(function* () {
        calls.push({ command, input, server: yield* Effect.serviceOption(Server).pipe(Effect.map(Option.flatten)) })
      }),
  })
  await Effect.runPromise(
    Runtime.run(
      Commands,
      [
        { spec: Commands.commands.login.spec, load: capture("login") },
        { spec: Commands.commands.auth.commands.login.spec, load: capture("auth login") },
      ],
      { version: "test" },
    ).pipe(
      Effect.provideService(
        Console.Console,
        Object.assign(Object.create(console), { log: (page: string) => pages.push(page) }),
      ),
      Effect.provide(Stdio.layerTest({ args: Effect.succeed(args) })),
      Effect.provide(NodeServices.layer),
    ),
  )
  return { help: pages.join("\n"), calls }
}
