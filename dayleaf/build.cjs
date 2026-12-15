const { createHash } = require('node:crypto')
const { mkdir, readFile, writeFile } = require('node:fs/promises')
const path = require('node:path')

const publicFiles = [
  'index.html', 'dayleaf.js', 'dayleaf.css', 'dayleaf.webmanifest',
  'dayleaf-180.png', 'dayleaf-192.png', 'dayleaf-512.png',
]

async function build() {
  const output = path.join(__dirname, 'public')
  await mkdir(output, { recursive: true })

  const worker = await readFile(path.join(__dirname, 'dayleaf-worker.js'), 'utf8')
  const hash = createHash('sha256').update(worker)
  for (const file of publicFiles) {
    const contents = await readFile(path.join(__dirname, file))
    hash.update(contents)
    await writeFile(path.join(output, file), contents)
  }

  const revision = hash.digest('hex').slice(0, 16)
  await writeFile(path.join(output, 'dayleaf-worker.js'), worker.replace("'dev-v1'", `'${revision}'`))
}

build().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
