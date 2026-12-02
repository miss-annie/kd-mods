import * as fs from 'node:fs';
import * as path from 'node:path';
import * as fflate from 'fflate';

function packMod(): void {
	const baseDir = path.resolve(import.meta.dirname, '..');
	const modJsonPath = path.join(baseDir, 'mod.json');

	if (!fs.existsSync(modJsonPath)) {
		console.error(`Error: mod.json not found at ${modJsonPath}`);
		process.exit(1);
	}

	const modJsonRaw = fs.readFileSync(modJsonPath, 'utf-8');
	let modData: any;
	try {
		modData = JSON.parse(modJsonRaw);
	} catch (err) {
		console.error('Error parsing mod.json:', err);
		process.exit(1);
	}

	const modName = modData.modname || 'KDAnnieMods';
	const modBuild = modData.modbuild || '1.0.0';
	const fileOrder: string[] = modData.fileorder || ['init.js'];

	const zipFilename = 'KDAnnieMods.zip';
	const zipPath = path.join(baseDir, zipFilename);

	console.log(`Packing mod: '${modName}' v${modBuild} -> ${zipFilename}`);

	const zipEntries: Record<string, Uint8Array> = {};

	// 1. Pack mod.json
	zipEntries['mod.json'] = fs.readFileSync(modJsonPath);
	console.log(`  + Added: mod.json (${fs.statSync(modJsonPath).size.toLocaleString()} bytes)`);

	// 2. Pack files declared in fileorder
	for (const relFile of fileOrder) {
		const fullPath = path.join(baseDir, relFile);
		if (fs.existsSync(fullPath)) {
			zipEntries[relFile] = fs.readFileSync(fullPath);
			console.log(`  + Added: ${relFile} (${fs.statSync(fullPath).size.toLocaleString()} bytes)`);
		} else {
			console.warn(`Warning: File '${relFile}' declared in fileorder not found at ${fullPath}`);
		}
	}

	// 3. Optional asset directories
	const assetDirs = ['Audio', 'Enemies', 'Data', 'TextureAtlas'];
	for (const dirName of assetDirs) {
		const fullDirPath = path.join(baseDir, dirName);
		if (fs.existsSync(fullDirPath) && fs.statSync(fullDirPath).isDirectory()) {
			addDirectoryRecursive(fullDirPath, baseDir, zipEntries);
		}
	}

	// 4. Create ZIP using fflate
	const zipped = fflate.zipSync(zipEntries, { level: 9 });
	fs.writeFileSync(zipPath, Buffer.from(zipped));

	console.log(`\nSuccessfully created loadable mod archive:`);
	console.log(`  Path: ${zipPath}`);
	console.log(`  Size: ${zipped.length.toLocaleString()} bytes\n`);
}

function addDirectoryRecursive(dirPath: string, rootDir: string, zipEntries: Record<string, Uint8Array>): void {
	const entries = fs.readdirSync(dirPath, { withFileTypes: true });
	for (const entry of entries) {
		const fullPath = path.join(dirPath, entry.name);
		if (entry.isDirectory()) {
			addDirectoryRecursive(fullPath, rootDir, zipEntries);
		} else if (entry.isFile()) {
			const relPath = path.relative(rootDir, fullPath).replace(/\\/g, '/');
			zipEntries[relPath] = fs.readFileSync(fullPath);
			console.log(`  + Added: ${relPath} (${fs.statSync(fullPath).size.toLocaleString()} bytes)`);
		}
	}
}

packMod();
