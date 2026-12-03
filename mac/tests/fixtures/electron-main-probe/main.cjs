// Electron main-process entry for asar-fs-probe.mjs: runs the probe inside a real main process
// (where Electron wraps fs for .asar paths) and saves the probe's JSON line to a file.
//   electron <this dir> <probe.mjs> <work dir> <result.json>
const { app } = require('electron');
const { writeFileSync } = require('node:fs');
const { pathToFileURL } = require('node:url');

const [probe, work, out] = process.argv.slice(-3);
process.argv = [process.argv[0], probe, work];
app.whenReady().then(async () => {
  const lines = [];
  const write = process.stdout.write.bind(process.stdout);
  process.stdout.write = (chunk, ...rest) => { lines.push(String(chunk)); return write(chunk, ...rest); };
  process.exit = code => {
    writeFileSync(out, lines.join(''));
    app.exit(code ?? 0);
  };
  try {
    await import(pathToFileURL(probe).href);
  } catch (err) {
    writeFileSync(out, JSON.stringify({ fatal: String(err?.stack ?? err) }));
    app.exit(1);
  }
});
