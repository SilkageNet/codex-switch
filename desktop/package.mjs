import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { version } from './version.mjs'

const root = dirname(fileURLToPath(import.meta.url))
const windows = process.platform === 'win32'
const mac = process.platform === 'darwin'
const bin = join(root, 'bin')
const target = `${windows ? 'windows' : process.platform}_${process.arch === 'x64' ? 'amd64' : process.arch}`
if (!windows && !mac) throw new Error('Desktop release packaging currently supports macOS and Windows')

function collect(licenses, name, dir) {
  const files = readdirSync(dir).filter(
    (file) =>
      /^(licen[sc]e|copying|notice|copyright)([._-].*)?$/i.test(file) && statSync(join(dir, file)).isFile(),
  )
  if (!files.length) throw new Error(`License file missing for ${name}`)
  const destination = join(licenses, name.replaceAll(/[^a-z0-9.@_-]/gi, '_'))
  mkdirSync(destination, { recursive: true })
  for (const file of files) copyFileSync(join(dir, file), join(destination, file))
}

function packageApp(staging) {
  const licenses = join(staging, 'THIRD-PARTY-LICENSES')
  mkdirSync(licenses)
  copyFileSync(join(root, '../LICENSE'), join(staging, 'LICENSE'))
  copyFileSync(join(root, '../THIRD_PARTY_NOTICES.md'), join(staging, 'THIRD_PARTY_NOTICES.md'))
  cpSync(join(root, '../LICENSES'), join(staging, 'LICENSES'), { recursive: true })
  const modules = execFileSync(
    'go',
    [
      'list',
      '-deps',
      '-tags',
      mac ? 'production,private_mac_apis' : 'production',
      '-f',
      '{{with .Module}}{{.Path}}|{{.Version}}|{{.Dir}}{{end}}',
      '.',
    ],
    { cwd: root, encoding: 'utf8' },
  )
  for (const line of new Set(modules.trim().split(/\r?\n/).filter(Boolean))) {
    const [module, moduleVersion, dir] = line.split('|')
    if (dir && !module.startsWith('github.com/SilkageNet/codex-switch'))
      collect(licenses, `${module}@${moduleVersion}`, dir)
  }
  const frontend = join(root, 'frontend')
  const lock = JSON.parse(readFileSync(join(frontend, 'package-lock.json'), 'utf8'))
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (!path || entry.dev || entry.optional) continue
    const name = path.slice(path.lastIndexOf('node_modules/') + 13)
    // The npm runtime omits its MIT license file. It is in the matching Go release.
    const dir =
      name === '@wailsio/runtime'
        ? execFileSync(
            'go',
            [
              'list',
              '-m',
              '-f',
              `{{if eq .Version "v${entry.version}"}}{{.Dir}}{{end}}`,
              'github.com/wailsapp/wails/v3',
            ],
            { cwd: root, encoding: 'utf8' },
          ).trim()
        : join(frontend, path)
    if (!dir) throw new Error('Wails Go and npm runtime versions must match')
    collect(licenses, `npm-${name}@${entry.version}`, dir)
  }

  const app = mac ? 'Codex Switch.app' : 'Codex Switch.exe'
  const executable = mac ? join(bin, app, 'Contents/MacOS/codex-switch-app') : join(bin, app)
  const builtVersion = execFileSync(executable, ['--version'], { encoding: 'utf8' }).trim()
  if (builtVersion !== version) throw new Error(`Built version ${builtVersion} does not match package version ${version}`)
  cpSync(join(bin, app), join(staging, app), { recursive: true, verbatimSymlinks: true })
  const archive = join(bin, `codex-switch-desktop_${version}_${target}.zip`)
  if (mac) execFileSync('ditto', ['-c', '-k', '--sequesterRsrc', staging, archive], { stdio: 'inherit' })
  else execFileSync('tar.exe', ['-a', '-cf', archive, '-C', staging, '.'], { stdio: 'inherit' })
  console.log(`Packaged ${basename(archive)}`)

  // The native updater accepts one top-level executable or app bundle.
  const update = join(bin, `codex-switch-update_${version}_${target}.zip`)
  if (mac) execFileSync('ditto', ['-c', '-k', '--keepParent', '--norsrc', join(bin, app), update], { stdio: 'inherit' })
  else execFileSync('tar.exe', ['-a', '-cf', update, '-C', bin, app], { stdio: 'inherit' })
  console.log(`Packaged ${basename(update)}`)
}

const staging = mkdtempSync(join(bin, 'package-'))
try {
  packageApp(staging)
} finally {
  rmSync(staging, { recursive: true })
}
