
import { round, score } from './score.js';

// Public records are merged from legacy JSON and Supabase until migration is complete.

const dir = './data';

const databaseListKeys = {
    '_list.json': 'main',
    '_platformer.json': 'platformer',
    '_challenge.json': 'challenge',
    '_created.json': 'created',
    '_upcoming.json': 'upcoming',
};

// Reuse static level data and completed list requests during this app session.
// This prevents repeated no-store downloads when navigating between pages.
const levelJsonCache = new Map();
const listRequestCache = new Map();
const leaderboardRequestCache = new Map();
const playerAccountCache = new Map();
const playerFollowCache = new Map();
let legacyRecordsBundleRequest = null;

const PLAYER_ACCOUNT_CACHE_TTL = 2 * 60 * 1000;
const PLAYER_FOLLOW_CACHE_TTL = 30 * 1000;

function fetchLegacyRecordsBundle() {
    if (!legacyRecordsBundleRequest) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5000);

        legacyRecordsBundleRequest = fetch(`${dir}/_legacy_records.json`, {
            signal: controller.signal,
        })
            .then(response => {
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                return response.json();
            })
            .catch(error => {
                console.warn('Legacy records bundle unavailable; using individual level files:', error);
                legacyRecordsBundleRequest = null;
                return null;
            })
            .finally(() => clearTimeout(timeout));
    }
    return legacyRecordsBundleRequest;
}
function fetchLevelJson(path) {
    if (!levelJsonCache.has(path)) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5000);
        const request = fetch(`${dir}/${path}.json`, {
            signal: controller.signal,
        })
            .then(response => {
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                return response.json();
            })
            .catch(error => {
                levelJsonCache.delete(path);
                throw error;
            })
            .finally(() => clearTimeout(timeout));
        levelJsonCache.set(path, request);
    }
    return levelJsonCache.get(path);
}

async function fetchJsonLevel(path, rank) {
    try {
        const level = await fetchLevelJson(path);

        return [
            {
                ...level,
                path,
                records: level.records || [],
            },
            null,
        ];
    } catch (error) {
        console.error(
            `Failed to load level #${rank + 1} ${path}:`,
            error
        );

        return [null, path];
    }
}

async function formatDatabaseLevel(databaseLevel, rank, databaseRecords = null, legacyRecordsBundle = null) {
    const legacyPath = databaseLevel.legacy_path;
    let legacyRecords = [];

    // Use the single generated bundle for historical records. Fall back to
    // individual JSON files only when the bundle is unavailable or incomplete.
    if (legacyPath) {
        const bundledRecords = legacyRecordsBundle?.[legacyPath];
        if (Array.isArray(bundledRecords)) {
            legacyRecords = bundledRecords;
        } else {
            try {
                const legacyLevel = await fetchLevelJson(legacyPath);
                legacyRecords = Array.isArray(legacyLevel.records)
                    ? legacyLevel.records
                    : [];
            } catch (error) {
                console.error(
                    `Could not load complete legacy data for ${legacyPath}:`,
                    error
                );
                // Keep each level atomic: if its historical records cannot be
                // loaded, show an error row rather than a partially populated level.
                return [null, legacyPath];
            }
        }
    }

    const databaseLevelRecords = Array.isArray(databaseRecords)
        ? databaseRecords
            .filter(record => !record.is_first_victor)
            .map(record => {
                const percentage = Number(record.percentage);

                if (percentage >= 100) {
                    return record.player_name;
                }

                return {
                    user: record.player_name,
                    percent: percentage,
                    link: record.video_url || '',
                };
            })
            .filter(record => typeof record === 'string' ? !!record : !!record.user)
        : [];

    // Keep legacy entries first so their existing links and formatting survive.
    // Merge database-only records and avoid duplicate player/percentage entries.
    const records = [];
    const seenRecords = new Set();

    [...legacyRecords, ...databaseLevelRecords].forEach(record => {
        const key = typeof record === 'string'
            ? `completion:${record.trim().toLowerCase()}`
            : `progress:${String(record.user || '').trim().toLowerCase()}:${Number(record.percent)}`;

        if (!key || key.endsWith(':') || seenRecords.has(key)) return;
        seenRecords.add(key);
        records.push(record);
    });

    return [
        {
            id:
                databaseLevel.game_id == null
                    ? null
                    : Number(databaseLevel.game_id),

            databaseId: databaseLevel.id,
            name: databaseLevel.name,
            author: databaseLevel.author || '',
            creators: databaseLevel.creators || [],
            verifier: databaseLevel.verifier || '',
            verification: databaseLevel.verification_url || '',
            showcase: databaseLevel.showcase_url || '',

            percentToQualify:
                databaseLevel.percent_to_qualify == null
                    ? 100
                    : String(databaseLevel.percent_to_qualify),

            records,

            firstVictor: databaseLevel.first_victor_name || '',
            spreadsheetRank:
                databaseLevel.spreadsheet_rank || rank + 1,

            difficulty: databaseLevel.difficulty || '',
            enjoyment: databaseLevel.enjoyment || '',

            pointsReward:
                databaseLevel.points_reward == null
                    ? ''
                    : String(databaseLevel.points_reward),

            path: legacyPath || databaseLevel.id,
        },
        null,
    ];
}

/**
 * Loads a list from Supabase using its list memberships and positions.
 *
 * Returns null when the database list is unavailable or empty, allowing
 * the existing JSON list to remain the fallback.
 */
async function fetchDatabaseList(listKey) {
    try {
        // Begin downloading historical records immediately, in parallel with
        // loading Supabase and the level-list metadata.
        const legacyRecordsBundlePromise = fetchLegacyRecordsBundle();
        const { supabase } = await import('./main.js');

        const { data, error } = await supabase
            .from('level_list_entries')
            .select(`
                position,
                levels!inner (
                    id,
                    legacy_path,
                    game_id,
                    name,
                    author,
                    creators,
                    verifier,
                    verification_url,
                    showcase_url,
                    percent_to_qualify,
                    first_victor_name,
                    spreadsheet_rank,
                    difficulty,
                    enjoyment,
                    points_reward
                )
            `)
            .eq('list_key', listKey)
            .order('position', { ascending: true });

        if (error) {
            console.error(
                `Failed to load ${listKey} from Supabase:`,
                error
            );

            return null;
        }

        // A successful database response is authoritative, including an empty
        // list. Falling back to JSON here would resurrect intentionally deleted levels.
        if (!data) return [];

        const levelIds = data
            .map(entry => entry.levels?.id)
            .filter(Boolean);

        let recordsByLevel = null;

        if (levelIds.length) {
            const { data: recordRows, error: recordsError } = await supabase
                .from('player_records')
                .select('id, level_id, player_name, percentage, video_url, is_first_victor')
                .in('level_id', levelIds)
                .order('created_at', { ascending: true });

            if (recordsError) {
                console.error('Failed to load public player records from Supabase:', recordsError);
            } else {
                recordsByLevel = new Map();

                (recordRows || []).forEach(record => {
                    if (!recordsByLevel.has(record.level_id)) {
                        recordsByLevel.set(record.level_id, []);
                    }

                    recordsByLevel.get(record.level_id).push(record);
                });
            }
        }

        // The database path is only usable when the generated legacy bundle
        // contains every required level. Otherwise let the complete static list
        // bundle win instead of triggering dozens of individual file requests.
        const legacyRecordsBundle = await legacyRecordsBundlePromise;
        if (data.some(entry => {
            const path = entry.levels?.legacy_path;
            return path && !Array.isArray(legacyRecordsBundle?.[path]);
        })) {
            return null;
        }

        return await Promise.all(
            data.map(async (entry, index) => {
                if (!entry.levels) {
                    return [
                        null,
                        `Missing level at position ${index + 1}`,
                    ];
                }

                const databaseLevel = {
                    ...entry.levels,
                    spreadsheet_rank: entry.position,
                };

                return formatDatabaseLevel(
                    databaseLevel,
                    index,
                    recordsByLevel
                        ? recordsByLevel.get(databaseLevel.id) || []
                        : null,
                    legacyRecordsBundle
                );
            })
        );
    } catch (error) {
        console.error(
            `Could not access the ${listKey} database list:`,
            error
        );

        return null;
    }
}

async function fetchStaticList(indexFile = '_list.json') {
    // The build creates one complete Main List payload, avoiding a waterfall
    // of 150 separate level-file requests when the database is slow.
    if (indexFile === '_list.json') {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5000);
        try {
            const response = await fetch(`${dir}/_main_list_bundle.json`, {
                signal: controller.signal,
            });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return await response.json();
        } catch (error) {
            console.warn('Main List bundle unavailable; using individual level files:', error);
        } finally {
            clearTimeout(timeout);
        }
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
        const response = await fetch(`${dir}/${indexFile}`, {
            signal: controller.signal,
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const list = await response.json();
        return await Promise.all(list.map((path, rank) => fetchJsonLevel(path, rank)));
    } catch (error) {
        console.error('Failed to load static list:', error);
        return null;
    } finally {
        clearTimeout(timeout);
    }
}

async function fetchListUncached(indexFile = '_list.json') {
    const listKey = databaseListKeys[indexFile];

    if (listKey) {
        // Start both complete data sources at once. The first fully assembled
        // list wins, so the page never waits for a slow database before using
        // the prebuilt static Main List.
        const staticListPromise = fetchStaticList(indexFile);
        const databaseListPromise = fetchDatabaseList(listKey)
            .then(list => list || staticListPromise)
            .catch(error => {
                console.error(`Database list load failed for ${listKey}:`, error);
                return staticListPromise;
            });

        return Promise.race([databaseListPromise, staticListPromise]);
    }

    return fetchStaticList(indexFile);
}

export function fetchList(indexFile = '_list.json') {
    if (!listRequestCache.has(indexFile)) {
        const request = fetchListUncached(indexFile).catch(error => {
            listRequestCache.delete(indexFile);
            throw error;
        });
        listRequestCache.set(indexFile, request);
    }
    return listRequestCache.get(indexFile);
}

export async function fetchEditors() {
    try {
        const editorsResults = await fetch(`${dir}/_editors.json`);
        const editors = await editorsResults.json();

        return editors;
    } catch {
        return null;
    }
}

export function fetchLeaderboard(indexFile = '_list.json') {
    if (!leaderboardRequestCache.has(indexFile)) {
        const request = buildLeaderboard(indexFile).catch(error => {
            leaderboardRequestCache.delete(indexFile);
            throw error;
        });
        leaderboardRequestCache.set(indexFile, request);
    }
    return leaderboardRequestCache.get(indexFile);
}

async function buildLeaderboard(indexFile) {
    const list = await fetchList(indexFile);

    if (!list) {
        return [[], ['Failed to load list.']];
    }

    const scoreMap = {};
    const errs = [];

    const getUser = name =>
        Object.keys(scoreMap).find(
            user => user.toLowerCase() === name.toLowerCase()
        ) || name;

    const ensureUser = name => {
        const user = getUser(name);

        scoreMap[user] ??= {
            completed: [],
            progressed: [],
            legacy: [],
        };

        return scoreMap[user];
    };

    list.forEach(([level, err], rank) => {
        if (err) {
            errs.push(err);
            return;
        }

        const levelRank = rank + 1;

        const levelScore = score(
            levelRank,
            100,
            level.percentToQualify
        );

        const addCompletion = (username, record) => {
            const target = ensureUser(username);
            (levelRank > 150 ? target.legacy : target.completed).push(record);
        };

        if (level.verifier) {
            addCompletion(level.verifier, {
                rank: levelRank,
                level: level.name,
                path: level.path,
                score: levelScore,
                link: level.verification,
                type: 'verifier',
            });
        }

        if (level.firstVictor) {
            addCompletion(level.firstVictor, {
                rank: levelRank,
                level: level.name,
                path: level.path,
                score: levelScore,
                link: '',
                type: 'first-victor',
            });
        }

        level.records.forEach(record => {
            if (typeof record === 'string') {
                addCompletion(record, {
                    rank: levelRank,
                    level: level.name,
                    path: level.path,
                    score: levelScore,
                    link: '',
                    type: 'completion',
                });

                return;
            }

            const target = ensureUser(record.user);
            const progressRecord = {
                rank: levelRank,
                level: level.name,
                path: level.path,
                percent: record.percent,
                score: score(
                    levelRank,
                    record.percent,
                    level.percentToQualify
                ),
                link: record.link,
            };

            (levelRank > 150 ? target.legacy : target.progressed).push(progressRecord);
        });
    });

    const res = Object.entries(scoreMap).map(([user, scores]) => {
        const { completed, progressed } = scores;

        const total = [...completed, ...progressed, ...scores.legacy].reduce(
            (previous, current) => previous + current.score,
            0
        );

        return {
            user,
            total: round(total),
            ...scores,
        };
    });

    return [
        res.sort((a, b) => b.total - a.total),
        errs,
    ];
}

// Share public player account lookups between the leaderboard and profile pages.
// A short TTL allows profile edits to appear without requiring a full page reload.
export async function fetchPlayerAccount(username) {
    const key = String(username || '').trim().toLowerCase();
    if (!key) return { identity: null, profile: null };
    
    const cached = playerAccountCache.get(key);
    if (cached && Date.now() - cached.timestamp < PLAYER_ACCOUNT_CACHE_TTL) {
        return cached.value;
    }

    const request = (async () => {
        const { supabase } = await import('./main.js');
        const { data: identity, error: identityError } = await supabase
            .from('leaderboard_players')
            .select('id, username, account_id, profile:profiles!leaderboard_players_account_id_fkey(username, role, bio, avatar_url, banner_url, created_at, country_code)')
            .eq('username', username)
            .maybeSingle();
        if (identityError) throw identityError;
        if (!identity) return { identity: null, profile: null };

        let profile = identity.profile || null;
        if (!profile && !identity.account_id) {
            const { data, error: profileError } = await supabase
                .from('profiles')
                .select('username, role, bio, avatar_url, banner_url, created_at, country_code')
                .ilike('username', identity.username)
                .maybeSingle();
            if (profileError) throw profileError;
            profile = data || null;
        }

        const { profile: ignoredProfile, ...playerIdentity } = identity;
        return { identity: playerIdentity, profile };
    })();

    const entry = { timestamp: Date.now(), value: request, resolved: null };
    playerAccountCache.set(key, entry);
    try {
        const value = await request;
        entry.timestamp = Date.now();
        entry.value = Promise.resolve(value);
        entry.resolved = value;
        return value;
    } catch (error) {
        if (playerAccountCache.get(key) === entry) playerAccountCache.delete(key);
        throw error;
    }
}

export function getCachedPlayerFollowSummary(identityId, accountId, userId) {
    if (!identityId) return null;
    const key = [identityId, accountId || '', userId || ''].join(':');
    const cached = playerFollowCache.get(key);
    if (!cached || Date.now() - cached.timestamp >= PLAYER_FOLLOW_CACHE_TTL) return null;
    return cached.resolved || null;
}

export async function fetchPlayerFollowSummary(identityId, accountId, userId) {
    if (!identityId) return { followerCount: 0, followingCount: 0, isFollowing: false };

    const key = [identityId, accountId || '', userId || ''].join(':');
    const cached = playerFollowCache.get(key);
    if (cached && Date.now() - cached.timestamp < PLAYER_FOLLOW_CACHE_TTL) return cached.value;

    const request = (async () => {
        const { supabase } = await import('./main.js');
        const [followers, following, relationship] = await Promise.all([
            supabase.from('player_follows').select('id', { count: 'exact', head: true }).eq('followed_player_id', identityId),
            accountId
                ? supabase.from('player_follows').select('id', { count: 'exact', head: true }).eq('follower_id', accountId)
                : Promise.resolve({ count: 0, error: null }),
            userId && userId !== accountId
                ? supabase.from('player_follows').select('id').eq('follower_id', userId).eq('followed_player_id', identityId).maybeSingle()
                : Promise.resolve({ data: null, error: null }),
        ]);

        if (followers.error) throw followers.error;
        if (following.error) throw following.error;
        if (relationship.error) throw relationship.error;

        return {
            followerCount: followers.count || 0,
            followingCount: following.count || 0,
            isFollowing: !!relationship.data,
        };
    })();

    const entry = { timestamp: Date.now(), value: request };
    playerFollowCache.set(key, entry);
    try {
        const value = await request;
        entry.timestamp = Date.now();
        entry.value = Promise.resolve(value);
        return value;
    } catch (error) {
        if (playerFollowCache.get(key) === entry) playerFollowCache.delete(key);
        throw error;
    }
}

export function invalidatePlayerFollowCache(identityId) {
    if (!identityId) return;
    const prefix = String(identityId) + ':';
    for (const key of playerFollowCache.keys()) {
        if (key.startsWith(prefix)) playerFollowCache.delete(key);
    }
}

export function invalidatePlayerAccountCache(username) {
    const key = String(username || '').trim().toLowerCase();
    if (key) playerAccountCache.delete(key);
}
