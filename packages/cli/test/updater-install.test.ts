import { NodeServices } from "@effect/platform-node"
import { EffectFlock } from "@opencode/util/effect-flock"
import { LayerNode } from "@opencode/util/effect/layer-node"
import { Global } from "@opencode/util/global"
import { AppProcess } from "@opencode/util/process"
import { expect } from "bun:test"
import { Effect, FileSystem, Layer, Stream } from "effect"
import { ChildProcessSpawner } from "effect/process"
import path from "node:path"
import { Updater } from "../src/services/updater"
import { testEffect } from "../../core/test/lib/effect"

const it = testEffect(NodeServices.layer)

// Julie CLI fork: the updater never reaches an update service and never installs over itself.
it.live("never fetches an update service, runs an installer, or detects brew/winget", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "julie-updater-" })
    const executable = path.join(root, "lib", "node_modules", "@opencode", "cli", "bin", "opencode")
    yield* fs.makeDirectory(path.dirname(executable), { recursive: true })
    yield* fs.writeFileString(executable, "binary")
    yield* fs.writeFileString(
      path.join(root, "lib", "node_modules", "@opencode", "cli", "package.json"),
      JSON.stringify({ name: "@opencode/cli", bin: { opencode: "bin/opencode" } }),
    )
    const global = Global.make({
      home: path.join(root, "home"),
      data: path.join(root, "data"),
      cache: path.join(root, "cache"),
      config: path.join(root, "config"),
      state: path.join(root, "state"),
      tmp: path.join(root, "tmp"),
      bin: path.join(root, "bin"),
      log: path.join(root, "log"),
      repos: path.join(root, "repos"),
    })
    const executed: string[][] = []
    const updater = yield* Updater.Service.pipe(
      Effect.provide(Updater.layer),
      Effect.provide(
        LayerNode.compile(EffectFlock.node, {
          replacements: [Global.node.replace(Layer.succeed(Global.Service, global))],
        }),
      ),
      Effect.provideService(Global.Service, global),
      Effect.provideService(FileSystem.FileSystem, {
        ...fs,
        realPath: (input) => (input === process.execPath ? fs.realPath(executable) : fs.realPath(input)),
      }),
      Effect.provideService(
        AppProcess.Service,
        AppProcess.Service.of({
          ...spawner,
          run: (command) =>
            Effect.suspend(() => {
              if (command._tag === "StandardCommand") executed.push([command.command, ...command.args.map(String)])
              return Effect.die("The Julie CLI updater must not run commands")
            }),
          runStream: () => Stream.die("The Julie CLI updater must not run commands"),
        }),
      ),
    )

    // No OpenCode Homebrew or WinGet targets remain.
    expect(Updater.methods).not.toContain("brew")
    expect(Updater.methods).not.toContain("winget")

    // No release check goes out; it fails as a disabled self-updater.
    const latest = yield* updater.latest("npm").pipe(Effect.flip)
    expect(latest).toBeInstanceOf(Updater.UpgradeError)
    expect((latest as Updater.UpgradeError).title).toContain("does not self-update")

    // No installer path (curl, npm, ...) runs.
    for (const method of Updater.methods) {
      const failure = yield* updater.upgrade(method, "v2.3.4").pipe(Effect.flip)
      expect(failure).toBeInstanceOf(Updater.UpgradeError)
      expect((failure as Updater.UpgradeError).title).toContain("does not self-update")
    }
    expect(executed).toEqual([])

    // Nothing to remove for the curl install layout; package removals stay for the normal managers.
    expect(updater.removal("curl")).toBeUndefined()
    expect(updater.removal("npm")?.command.slice(0, 3)).toEqual(["npm", "uninstall", "--global"])
  }),
)
