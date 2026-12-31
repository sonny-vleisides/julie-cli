#!/usr/bin/env bun
import { $ } from "bun"
import { createHash } from "node:crypto"
import { copyFile, link, mkdir, rm, stat, utimes } from "node:fs/promises"
import path from "node:path"

// Packs the built CLI (packages/cli/dist by default) into julie-<target> archives plus SHA256SUMS.
// Linux targets are .tar.gz, macOS and Windows targets are .zip. Every archive carries
// bin/julie[.exe] together with LICENSE and NOTICE at the archive root.
const dir = path.resolve(import.meta.dirname, "..")
const repo = path.resolve(dir, "../..")
const distDir = resolveArg("--dist=") ?? path.join(dir, "dist")
const outdir = resolveArg("--outdir=") ?? path.join(repo, "dist", "archives")
if (outdir === repo || outdir === distDir) throw new Error(`Refusing to use ${outdir} as the archive output directory`)

const binary = "julie"
const fixed = new Date("1980-01-01T00:00:00Z")

await rm(outdir, { recursive: true, force: true })
await mkdir(outdir, { recursive: true })

const packages: string[] = []
for await (const file of new Bun.Glob("*/package.json").scan({ cwd: distDir })) {
  const pkg = await Bun.file(path.join(distDir, file)).json()
  if (typeof pkg.name !== "string" || !pkg.name.startsWith("@opencode/cli-")) continue
  packages.push(path.basename(path.dirname(file)))
}
packages.sort()
if (!packages.length) throw new Error(`No built CLI packages found in ${distDir}`)

const archives: { file: string; output: string }[] = []
for (const name of packages) {
  const target = name.replace(/^cli-/, "")
  const windows = target.startsWith("windows-")
  const executableName = windows ? `${binary}.exe` : binary
  const executable = path.join(distDir, name, "bin", executableName)
  const info = await stat(executable).catch(() => undefined)
  if (!info?.size) throw new Error(`Missing binary: ${executable}`)
  await utimes(executable, fixed, fixed)

  const extension = target.startsWith("linux-") ? "tar.gz" : "zip"
  const output = path.join(outdir, `${binary}-${target}.${extension}`)
  const stage = path.join(outdir, `.stage-${target}`)
  const staged = path.join(stage, "bin", executableName)
  await mkdir(path.dirname(staged), { recursive: true })
  try {
    await link(executable, staged)
  } catch {
    await copyFile(executable, staged)
    await utimes(staged, fixed, fixed)
  }
  for (const file of ["LICENSE", "NOTICE"]) {
    const destination = path.join(stage, file)
    await copyFile(path.join(repo, file), destination)
    await utimes(destination, fixed, fixed)
  }

  const member = `bin/${executableName}`
  if (extension === "tar.gz") {
    await $`tar --mtime=@0 --owner=0 --group=0 --numeric-owner -czf ${output} -C ${stage} ${member} LICENSE NOTICE`
  } else {
    await $`zip -X -q ${output} ${member} LICENSE NOTICE`.cwd(stage)
  }
  await rm(stage, { recursive: true, force: true })
  archives.push({ file: path.basename(output), output })
  console.log(`archived ${path.basename(output)}`)
}

const lines: string[] = []
for (const archive of archives.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0))) {
  const hash = createHash("sha256")
  for await (const chunk of Bun.file(archive.output).stream()) hash.update(chunk)
  lines.push(`${hash.digest("hex")}  ${archive.file}`)
}
await Bun.write(path.join(outdir, "SHA256SUMS"), lines.join("\n") + "\n")
console.log(`${archives.length} archives and SHA256SUMS written to ${outdir}`)

function resolveArg(prefix: string) {
  const value = process.argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length)
  return value ? path.resolve(value) : undefined
}
