import { Duration, Effect, Layer } from "effect"
import { Config } from "../../src/config"
import { AppNodeBuilder } from "../../src/effect/app-node-builder"
import { LayerNode } from "@opencode/util/effect/layer-node"
import { Bus } from "../../src/bus"
import { Location } from "../../src/location"
import { Project } from "../../src/project"
import { AbsolutePath } from "../../src/schema"
import { Watcher } from "../../src/filesystem/watcher"

// Reads the fork's real global config with the default Global paths (HOME / XDG) and prints the
// document entries as JSON. Spawned by julie-home.test.ts with HOME pointed at a temp directory.
const dir = process.argv[2]!
const absolute = AbsolutePath.make(dir)
const locationLayer = Layer.succeed(
  Location.Service,
  Location.Service.of({
    directory: absolute,
    project: { id: Project.ID.global, directory: absolute, canonical: absolute },
  } as unknown as Location.Interface),
)
const layer = AppNodeBuilder.build(LayerNode.group([Config.node, Bus.node]), [
  Config.node.replace(Config.configured({ system: false, debounce: Duration.millis(5), project: false })),
  Location.node.replace(locationLayer),
  Watcher.node.replace(Watcher.testLayer),
])
const entries = await Effect.runPromise(
  Effect.gen(function* () {
    const config = yield* Config.Service
    return yield* config.entries()
  }).pipe(Effect.provide(Layer.mergeAll(layer, Watcher.testLayer)), Effect.scoped),
)
const documents = entries
  .filter((entry) => entry.type === "document")
  .map((entry) => ({
    path: "path" in entry ? entry.path : undefined,
    info: entry.info,
  }))
process.stdout.write(JSON.stringify({ config: (await import("@opencode/util/global")).Global.Path.config, documents }) + "\n")
