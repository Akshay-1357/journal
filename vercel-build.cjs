const { mkdir, copyFile, readFile, writeFile } = require('node:fs/promises')
const path = require('node:path')

async function build() {
  const destination = path.join(__dirname, 'vercel-public')
  await mkdir(destination, { recursive: true })
  for (const asset of ['journal.js', 'style.css', 'doodles.svg', 'walk.wav', 'morning.wav']) {
    await copyFile(path.join(__dirname, asset), path.join(destination, asset))
  }
  const page = (await readFile(path.join(__dirname, 'index.html'), 'utf8'))
    .replace('<head>', '<head><script src="https://telegram.org/js/telegram-web-app.js"></script>')
    .replace('<body>', '<body class="telegramMiniApp">')
  await writeFile(path.join(destination, 'index.html'), page)
}

build().catch(error => { console.error(error.message); process.exitCode = 1 })
