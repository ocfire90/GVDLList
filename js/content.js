
import { round, score } from './score.js';

// Public records are merged from legacy JSON and Supabase until migration is complete.

const dir = './data';

const databaseListKeys = {
    '_list.json': 'main',
    '_rated_plus.json': 'rated_plus',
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
    let legacyLevel = null;
    let legacyRecords = [];

    // The generated bundle carries the complete original JSON object so the
    // database can supply current list membership while legacy files fill
    // fields that have not yet been migrated.
    if (legacyPath) {
        const bundledLevel = legacyRecordsBundle?.[legacyPath];

        if (bundledLevel && !Array.isArray(bundledLevel) && typeof bundledLevel === 'object') {
            legacyLevel = bundledLevel;
        } else if (Array.isArray(bundledLevel)) {
            // Backwards compatibility with the previous records-only bundle.
            legacyRecords = bundledLevel;
        } else {
            try {
                legacyLevel = await fetchLevelJson(legacyPath);
            } catch (error) {
                console.error(`Could not load legacy data for ${legacyPath}:`, error);
            }
        }

        if (Array.isArray(legacyLevel?.records)) {
            legacyRecords = legacyLevel.records;
        }
    }

    const databaseLevelRecords = Array.isArray(databaseRecords)
        ? databaseRecords
            .filter(record => !record.is_first_victor)
            .map(record => {
                const percentage = Number(record.percentage);
                if (percentage >= 100) return record.player_name;
                return {
                    user: record.player_name,
                    percent: percentage,
                    link: record.video_url || '',
                };
            })
            .filter(record => typeof record === 'string' ? !!record : !!record.user)
        : [];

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

    const legacy = legacyLevel || {};
    const creators = Array.isArray(databaseLevel.creators) && databaseLevel.creators.length
        ? databaseLevel.creators
        : (legacy.creators || []);

    return [
        {
            id: databaseLevel.game_id == null
                ? (legacy.id ?? null)
                : Number(databaseLevel.game_id),
            databaseId: databaseLevel.id,
            name: databaseLevel.name || legacy.name || '',
            author: databaseLevel.author || legacy.author || '',
            creators,
            verifier: databaseLevel.verifier || legacy.verifier || '',
            verification: databaseLevel.verification_url || databaseLevel.showcase_url || legacy.verification || legacy.showcase || '',
            showcase: databaseLevel.verification_url || databaseLevel.showcase_url || legacy.verification || legacy.showcase || '',
            percentToQualify: databaseLevel.percent_to_qualify == null
                ? (legacy.percentToQualify == null ? '100' : String(legacy.percentToQualify))
                : String(databaseLevel.percent_to_qualify),
            password: legacy.password || 'Unknown',
            records,
            firstVictor: databaseLevel.first_victor_name || legacy.firstVictor || '',
            spreadsheetRank: databaseLevel.spreadsheet_rank || legacy.spreadsheetRank || rank + 1,
            difficulty: databaseLevel.difficulty || legacy.difficulty || '',
            enjoyment: databaseLevel.enjoyment || legacy.enjoyment || '',
            pointsReward: databaseLevel.points_reward == null
                ? (legacy.pointsReward == null ? '' : String(legacy.pointsReward))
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

        let data;
        let error;

        if (listKey === 'rated_plus') {
            // PostgREST cannot reliably infer a levels foreign-key relationship
            // through this UNION-backed view. Fetch memberships, then hydrate
            // their level rows explicitly by primary key.
            const { data: memberships, error: membershipError } = await supabase
                .from('rated_plus_list_entries')
                .select('level_id, position')
                .order('position', { ascending: true });

            if (membershipError) {
                error = membershipError;
            } else if (!memberships?.length) {
                data = [];
            } else {
                const levelIds = memberships.map(entry => entry.level_id);
                const { data: levelRows, error: levelError } = await supabase
                    .from('levels')
                    .select(`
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
                    `)
                    .in('id', levelIds);

                if (levelError) {
                    error = levelError;
                } else {
                    const levelsById = new Map((levelRows || []).map(level => [level.id, level]));
                    data = memberships.map(entry => ({
                        position: entry.position,
                        levels: levelsById.get(entry.level_id) || null,
                    }));
                }
            }
        } else {
            const { data: listRows, error: listError } = await supabase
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

            data = listRows;
            error = listError;
        }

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

        const legacyRecordsBundle = await legacyRecordsBundlePromise;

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
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    try {
        const response = await fetch(`${dir}/${indexFile}`, {
            signal: controller.signal,
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        const list = await response.json();
        if (!Array.isArray(list)) {
            throw new Error(`Invalid list index: ${indexFile}`);
        }

        return await Promise.all(
            list.map((path, rank) => fetchJsonLevel(path, rank))
        );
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
        try {
            const databaseList = await fetchDatabaseList(listKey);
            if (databaseList) return databaseList;
        } catch (error) {
            console.error(`Database list load failed for ${listKey}:`, error);
        }
        return fetchStaticList(indexFile);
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
