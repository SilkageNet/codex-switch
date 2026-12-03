import { readFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync(new URL('./frontend/package.json', import.meta.url), 'utf8'))
export const version = process.env.CODEX_SWITCH_APP_VERSION || `${pkg.version}-dev`
export const numericVersion = version.split('-')[0]

const core = '(?:0|[1-9][0-9]*)'
const identifier = '(?:0|[1-9][0-9]*|[a-zA-Z0-9-]*[a-zA-Z-][a-zA-Z0-9-]*)'
const semver = new RegExp(`^${core}\\.${core}\\.${core}(?:-${identifier}(?:\\.${identifier})*)?$`)
if (!semver.test(version) || numericVersion.split('.').some((part) => Number(part) > 65535))
  throw new Error('Invalid desktop app version')
