// Test-only TypeScript loader for Node versions that do not natively strip TS types.
// Keeps the mobile pure-logic helpers testable from the backend's Node test suite.
// Tests must never write to the real MongoDB Atlas database in backend/.env.
// An empty value here wins over .env (dotenv does not override existing variables),
// so the data store stays on the local JSON fallback during `npm test`.
process.env.MONGO_URI = '';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

// Tests also use their own store file, so test users never land in the real
// db_store.json (which the backend uploads to Atlas when it starts).
// One file per test process: test files run in parallel and would otherwise overwrite each other.
const testStoreFile = path.join(os.tmpdir(), `guardianx-test-store-${process.pid}.json`);
process.env.DATA_STORE_FILE = testStoreFile;
process.on('exit', () => {
  try { fs.unlinkSync(testStoreFile); } catch {}
});
const Module = require('node:module');
const ts = require(path.resolve(__dirname, '../../../mobile/node_modules/typescript'));

const originalResolveFilename = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  try {
    return originalResolveFilename.call(this, request, parent, isMain, options);
  } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND' || !request.startsWith('.')) throw error;
    const base = path.resolve(path.dirname(parent.filename), request);
    for (const candidate of [`${base}.ts`, path.join(base, 'index.ts')]) {
      if (fs.existsSync(candidate)) return candidate;
    }
    throw error;
  }
};

require.extensions['.ts'] = function (module, filename) {
  const source = fs.readFileSync(filename, 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
      allowSyntheticDefaultImports: true,
    },
    fileName: filename,
  }).outputText;
  module._compile(output, filename);
};
