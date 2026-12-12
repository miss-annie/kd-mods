import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';

const withCoverage = process.argv.includes('--coverage');
const testsDir = path.resolve(process.cwd(), 'tests');
const testFiles = fs.readdirSync(testsDir)
	.filter(f => f.endsWith('.test.ts'))
	.sort()
	.map(f => path.join(testsDir, f));

if (testFiles.length === 0) {
	console.error('No test files found in tests/');
	process.exit(1);
}

// Keep temp bundles inside gitignored dist/ with non-*.test.mjs suffix so Node's V8 coverage
// maps source-mapped src/*.ts files cleanly when --coverage is enabled.
const tmpDir = path.resolve(process.cwd(), 'dist', '.test-run');
fs.rmSync(tmpDir, { recursive: true, force: true });
fs.mkdirSync(tmpDir, { recursive: true });

const bundledFiles: string[] = [];

try {
	for (const file of testFiles) {
		const base = path.basename(file, '.test.ts');
		const outFile = path.join(tmpDir, `${base}.runner.mjs`);
		await build({
			entryPoints: [file],
			bundle: true,
			platform: 'node',
			format: 'esm',
			target: 'es2022',
			sourcemap: withCoverage ? 'inline' : false,
			outfile: outFile
		});
		bundledFiles.push(outFile);
	}

	const nodeArgs = withCoverage
		? ['--enable-source-maps', '--test', '--experimental-test-coverage', ...bundledFiles]
		: ['--test', ...bundledFiles];

	const result = spawnSync(process.execPath, nodeArgs, {
		stdio: 'inherit'
	});
	process.exit(result.status ?? 1);
} finally {
	fs.rmSync(tmpDir, { recursive: true, force: true });
}
