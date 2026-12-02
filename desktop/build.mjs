import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const frontend = join(root, 'frontend')
const distribution = join(frontend, 'dist')
const bin = join(root, 'bin')
const pkg = JSON.parse(readFileSync(join(frontend, 'package.json'), 'utf8'))
const version = process.env.CODEX_SWITCH_APP_VERSION || pkg.version
if (!/^\d+\.\d+\.\d+(?:-[a-z\d.-]+)?$/i.test(version)) throw new Error('Invalid app version')
const mac = process.platform === 'darwin'
const windows = process.platform === 'win32'
// On macOS Wails opts in to WKWebView transparency through this build tag.
const buildTags = mac ? 'production,private_mac_apis' : 'production'
const env = { ...process.env }
if (mac)
  Object.assign(env, {
    MACOSX_DEPLOYMENT_TARGET: '13.0',
    CGO_CFLAGS: '-mmacosx-version-min=13.0',
    CGO_LDFLAGS: '-mmacosx-version-min=13.0',
  })

function run(command, args, cwd = root) {
  const result = spawnSync(command, args, { cwd, env, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}

mkdirSync(distribution, { recursive: true })
const index = join(distribution, 'index.html')
if (!existsSync(index)) writeFileSync(index, '<!doctype html>')
run('go', ['tool', 'wails3', 'generate', 'bindings', '-ts', '-i', '-clean=true', '.'])
if (process.argv.includes('--bindings')) process.exit(0)
if (windows) run('cmd.exe', ['/d', '/s', '/c', 'npm', 'run', 'build'], frontend)
else run('npm', ['run', 'build'], frontend)
mkdirSync(bin, { recursive: true })
run('go', ['run', './cmd/icon', bin])

const executable = windows ? 'Codex Switch.exe' : 'codex-switch-app'
const bundle = join(bin, 'Codex Switch.app')
let output = join(bin, executable)
if (mac) {
  const contents = join(bundle, 'Contents')
  mkdirSync(join(contents, 'MacOS'), { recursive: true })
  mkdirSync(join(contents, 'Resources'), { recursive: true })
  copyFileSync(join(bin, 'App.icns'), join(contents, 'Resources', 'App.icns'))
  output = join(contents, 'MacOS', executable)
  writeFileSync(
    join(contents, 'Info.plist'),
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "https://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>net.silkage.codex-switch</string>
<key>CFBundleName</key><string>Codex Switch</string>
<key>CFBundleDisplayName</key><string>Codex Switch</string>
<key>CFBundleExecutable</key><string>${executable}</string>
<key>CFBundleIconFile</key><string>App.icns</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>${version.split('-')[0]}</string>
<key>CFBundleShortVersionString</key><string>${version.split('-')[0]}</string>
<key>LSMinimumSystemVersion</key><string>13.0</string>
<key>NSHighResolutionCapable</key><true/>
<key>NSAppleEventsUsageDescription</key><string>Codex Switch asks Codex to quit so your account can be changed safely.</string>
</dict></plist>`,
  )
}
if (windows) {
  const arch = env.GOARCH || (process.arch === 'arm64' ? 'arm64' : 'amd64')
  run('go', [
    'tool',
    'wails3',
    'generate',
    'syso',
    '-arch',
    arch,
    '-icon',
    join(bin, 'App.ico'),
    '-manifest',
    join(root, 'assets', 'windows.manifest'),
    '-out',
    `rsrc_windows_${arch}.syso`,
  ])
}
run('go', [
  'build',
  '-tags',
  buildTags,
  '-trimpath',
  '-ldflags',
  `${windows ? '-H windowsgui ' : ''}-X main.version=${version}`,
  '-o',
  output,
  '.',
])
if (mac) {
  run('codesign', ['--force', '--sign', '-', bundle])
  run('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', bundle, join(bin, 'codex-switch-macos.zip')])
}
console.log(`Built ${output}`)
