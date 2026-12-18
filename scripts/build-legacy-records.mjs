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

            const key = relative(dataDirectory.pathname, fullPath)
                .replace(/\\\\/g, '/')
                .replace(/\\.json$/i, '');

            // Every level file gets a bundle entry. Levels without historical
            // records are represented by an empty array, not a missing key.
            bundle[key] = { ...parsed, records: Array.isArray(parsed.records) ? parsed.records : [] };
        } catch (error) {
            console.warn('Skipping invalid legacy level file ' + fullPath + ':', error.message);
        }
    }
}

await visit(dataDirectory.pathname);
await writeFile(outputPath, JSON.stringify(bundle));
console.log('Built legacy records bundle with ' + Object.keys(bundle).length + ' levels.');

const mainListPaths = JSON.parse(await readFile(new URL('../data/_list.json', import.meta.url), 'utf8'));
const mainListBundle = await Promise.all(mainListPaths.map(async path => {
    try {
        const level = JSON.parse(await readFile(join(dataDirectory.pathname, path + '.json'), 'utf8'));
        return [{ ...level, path, records: Array.isArray(level.records) ? level.records : [] }, null];
    } catch (error) {
        console.warn('Skipping unavailable Main List level ' + path + ':', error.message);
        return [null, path];
    }
}));
await writeFile(new URL('../data/_main_list_bundle.json', import.meta.url), JSON.stringify(mainListBundle));
console.log('Built Main List bundle with ' + mainListBundle.length + ' levels.');
