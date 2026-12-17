import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, extname } from 'node:path';

const dataDirectory = new URL('../data/', import.meta.url);
const outputPath = new URL('../data/_legacy_records.json', import.meta.url);
const bundle = {};

async function visit(directory) {
    const entries = await readdir(directory, { withFileTypes: true });

    for (const entry of entries) {
        const fullPath = join(directory, entry.name);

        if (entry.isDirectory()) {
            await visit(fullPath);
            continue;
        }

        if (!entry.isFile() || extname(entry.name) !== '.json' || entry.name.startsWith('_')) {
            continue;
        }

        try {
            const parsed = JSON.parse(await readFile(fullPath, 'utf8'));
            if (!Array.isArray(parsed.records)) continue;

            const key = relative(dataDirectory.pathname, fullPath)
                .replace(/\\/g, '/')
                .replace(/\.json$/i, '');

            bundle[key] = parsed.records;
        } catch (error) {
            console.warn('Skipping invalid legacy level file ' + fullPath + ':', error.message);
        }
    }
}

await visit(dataDirectory.pathname);
await writeFile(outputPath, JSON.stringify(bundle));
console.log('Built legacy records bundle with ' + Object.keys(bundle).length + ' levels.');
