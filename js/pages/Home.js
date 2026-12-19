import { normalizeDifficulty } from "../util.js";
import { supabase } from '../main.js';
import { fetchList, fetchLeaderboard } from '../content.js';
import Spinner from '../components/Spinner.js';

const dateLabel = value => {
    if (!value) return 'Date unavailable';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Date unavailable';
    return date.toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
    });
};

const changeLabel = action => ({
    added: 'Added to the Main List',
    removed: 'Removed from the Main List',
    moved: 'Position changed',
}[action] || 'Main List updated');


const primaryListUpdates = levels => {
    const sorted = (levels || [])
        .filter(item => {
            const change = item.main_list_change;
            if (!change?.changed_at || change.is_primary_change === false) return false;
            return !(change.action === 'moved' && Number(change.old_position) > 150 && Number(change.new_position) > 150);
        })
        .sort((a, b) => new Date(b.main_list_change.changed_at) - new Date(a.main_list_change.changed_at));

    // Older events predate the primary-change marker. Collapse rapid batches
    // from one editor and keep the level with the largest actual rank change.
    const legacy = sorted.filter(item => item.main_list_change.is_primary_change === undefined);
    const marked = sorted.filter(item => item.main_list_change.is_primary_change === true);
    const clusters = [];

    for (const item of legacy) {
        const change = item.main_list_change;
        const timestamp = new Date(change.changed_at).getTime();
        const actor = change.changed_by || 'unknown';
        let cluster = clusters.find(group =>
            group.actor === actor && Math.abs(group.timestamp - timestamp) <= 250
        );

        if (!cluster) {
            cluster = { actor, timestamp, items: [] };
            clusters.push(cluster);
        }
        cluster.items.push(item);
    }

    const legacyPrimaries = clusters.map(cluster =>
        cluster.items.sort((a, b) => {
            const distance = item => {
                const change = item.main_list_change;
                if (change.action === 'moved') return Math.abs(change.new_position - change.old_position);
                return Number.MAX_SAFE_INTEGER;
            };
            return distance(b) - distance(a);
        })[0]
    );

    return [...marked, ...legacyPrimaries]
        .sort((a, b) => new Date(b.main_list_change.changed_at) - new Date(a.main_list_change.changed_at));
};

export default {
    components: { Spinner },

    data: () => ({
        loading: true,
        error: '',
        hardest: null,
        bestPlayer: null,
        latestAchievement: null,
        updates: [],
        mainListCount: 0,
    }),

    template: `
        <main class="page-home" :class="{ dark: $root.store?.dark }">
            <div class="home-shell">
                <section class="home-intro">
                    <div class="home-intro-copy">
                        <h1>The GVDL<br><span>Dashboard.</span></h1>
                        <p class="home-description">
                            The latest rankings, player achievements, and changes across the Main List.
                        </p>
                        <div class="home-actions">
                            <router-link to="/list" class="home-primary-link">Explore the Main List <span>↗</span></router-link>
                            <router-link to="/leaderboard" class="home-secondary-link">View leaderboard</router-link>
                        </div>
                    </div>
                    <div class="home-intro-mark" aria-hidden="true">
                        <div class="home-mark-ring"></div>
                        <div class="home-mark-core">GVDL</div>
                    </div>
                </section>

                <div v-if="loading" class="home-loading"><Spinner /></div>
                <div v-else class="home-content">
                    <section class="home-feature-grid">
                        <article class="home-feature-card home-hardest">
                            <div class="home-card-topline"><span class="home-kicker">CURRENT HARDEST</span><span class="home-index">01 / MAIN LIST</span></div>
                            <template v-if="hardest">
                                <div class="home-feature-body">
                                    <p class="home-feature-rank">#1</p>
                                    <h2>{{ hardest.name }}</h2>
                                    <p class="home-feature-meta">by {{ hardest.author || 'Unknown publisher' }}</p>
                                </div>
                                <div class="home-feature-bottom">
                                    <span class="home-difficulty">{{ normalizeDifficulty(hardest.difficulty) || 'Main List #1' }}</span>
                                    <router-link :to="{ path: '/list', query: { level: hardest.path } }">View level <span>↗</span></router-link>
                                </div>
                            </template>
                            <p v-else class="home-muted">The Main List is currently unavailable.</p>
                        </article>

                        <article class="home-feature-card home-best-player">
                            <div class="home-card-topline"><span class="home-kicker">TOP PLAYER</span><span class="home-index">02 / LEADERBOARD</span></div>
                            <template v-if="bestPlayer">
                                <div class="home-feature-body">
                                    <p class="home-feature-rank">#1</p>
                                    <h2>{{ bestPlayer.user }}</h2>
                                    <p class="home-feature-meta">Highest-ranked player on the Main List</p>
                                </div>
                                <div class="home-feature-bottom">
                                    <span class="home-player-score">{{ formatScore(bestPlayer.total) }} points</span>
                                    <router-link :to="{ path: '/leaderboard', query: { player: bestPlayer.user } }">View profile <span>↗</span></router-link>
                                </div>
                            </template>
                            <p v-else class="home-muted">No leaderboard players are currently listed.</p>
                        </article>
                    </section>

                    <section class="home-lower-grid">
                        <article class="home-panel home-updates">
                            <div class="home-section-heading">
                                <div><p class="home-kicker">WHAT'S CHANGING</p><h2>Latest list updates</h2></div>
                                <router-link to="/list">Full list <span>↗</span></router-link>
                            </div>
                            <div v-if="updates.length" class="home-update-list">
                                <div v-for="(update, index) in updates" :key="update.id" class="home-update-item">
                                    <span class="home-update-marker" :class="'is-' + update.change.action"></span>
                                    <div class="home-update-content">
                                        <div class="home-update-title">
                                            <router-link
                                                v-if="update.levelPath"
                                                :to="{ path: '/list', query: { level: update.levelPath } }"
                                                class="home-update-level-link"
                                            >{{ update.levelName }}</router-link>
                                            <strong v-else>{{ update.levelName }}</strong>
                                            <span class="home-update-type">{{ changeText(update.change.action) }}</span>
                                        </div>
                                        <p>{{ positionText(update.change) }}</p>
                                        <time>{{ formatDate(update.change.changed_at) }}</time>
                                    </div>
                                </div>
                            </div>
                            <div v-else class="home-empty-state">
                                <strong>No recent list changes yet</strong>
                                <p>New additions, removals, and rank changes will appear here automatically.</p>
                            </div>
                        </article>

                        <article class="home-panel home-victory">
                            <div class="home-achievement-heading">
                                <div>
                                    <p class="home-kicker">LATEST ACHIEVEMENT</p>
                                    <h2>{{ latestAchievement?.eyebrow || 'Top 10 activity' }}</h2>
                                </div>
                                <span class="home-trophy" aria-hidden="true">✦</span>
                            </div>
                            <template v-if="latestAchievement">
                                <div class="home-achievement-main">
                                    <div class="home-achievement-copy">
                                        <h3>{{ latestAchievement.levelName }}</h3>
                                        <p>{{ latestAchievement.detail }}</p>
                                    </div>
                                    <div class="home-achievement-rank">
                                        <strong>#{{ latestAchievement.position }}</strong>
                                        <span>MAIN LIST</span>
                                    </div>
                                </div>
                                <div class="home-achievement-footer">
                                    <time>{{ formatDate(latestAchievement.date) }}</time>
                                    <router-link :to="{ path: '/list', query: { level: latestAchievement.levelPath } }">View level <span>↗</span></router-link>
                                </div>
                            </template>
                            <div v-else class="home-empty-state">
                                <strong>No recent Top 10 achievements yet</strong>
                                <p>Top 10 completions, verifications, and new entries will appear here.</p>
                            </div>
                        </article>
                    </section>

                </div>
                <p v-if="error" class="home-error">{{ error }}</p>
            </div>
        </main>
    `,

    methods: {
        normalizeDifficulty,
        formatDate: dateLabel,
        changeText: changeLabel,
        formatScore(value) {
            return Number(value || 0).toLocaleString(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
            });
        },
        positionLabel(position) {
            return position > 150 ? 'Legacy' : `#${position}`;
        },
        entryDisplacementText(change) {
            const details = [];
            if (change.pushed_to_extended) details.push(`pushing ${change.pushed_to_extended} into the Extended List`);
            if (change.pushed_to_legacy) details.push(`${change.pushed_to_legacy} into Legacy`);
            return details.length ? ', ' + details.join(' and ') : '';
        },
        positionText(change) {
            if (change.action === 'added') {
                if (change.new_position > 150) return 'Entered the Legacy List';
                if (change.new_position && change.new_position <= 75) {
                    return `Entered at #${change.new_position}${this.entryDisplacementText(change)}`;
                }
                return change.new_position ? `Entered at #${change.new_position}` : 'Added to the list';
            }
            if (change.action === 'removed') {
                return change.old_position > 150
                    ? 'Removed from the Legacy List'
                    : change.old_position ? `Removed from #${change.old_position}` : 'Removed from the list';
            }
            if (change.action === 'moved') {
                if (change.old_position > 150 && change.new_position <= 150) {
                    return change.new_position <= 75
                        ? `Left Legacy and entered at #${change.new_position}${this.entryDisplacementText(change)}`
                        : `Left the Legacy List for #${change.new_position}`;
                }
                if (change.old_position <= 150 && change.new_position > 150) return 'Entered the Legacy List';
                if (change.old_position > 150 && change.new_position > 150) return '';
                if (change.old_position > 75 && change.new_position <= 75) {
                    return `Moved into the Top 75 at #${change.new_position}${this.entryDisplacementText(change)}`;
                }
                return `Moved from ${this.positionLabel(change.old_position)} to ${this.positionLabel(change.new_position)}`;
            }
            return 'Main List updated';
        },
    },

    async mounted() {
        try {
            const [list, leaderboard] = await Promise.all([
                fetchList('_list.json'),
                fetchLeaderboard('_list.json'),
            ]);

            if (list) {
                this.mainListCount = list.filter(([level]) => !!level).length;
                this.hardest = list[0]?.[0] || null;
            }

            if (leaderboard?.[0]?.length) {
                this.bestPlayer = leaderboard[0][0];
            }

            const { data: changedLevels, error: changesError } = await supabase
                .from('levels')
                .select('id, name, verifier, main_list_change')
                .not('main_list_change', 'is', null);

            if (changesError) throw changesError;

            this.updates = primaryListUpdates(changedLevels)
                .slice(0, 6)
                .map(item => ({
                    id: item.id,
                    levelName: item.name,
                    levelPath: list?.find(([level]) => level?.databaseId === item.id)?.[0]?.path || null,
                    change: item.main_list_change,
                }));

            const topTen = (list || [])
                .slice(0, 10)
                .map(([level], index) => level ? { id: level.databaseId, position: index + 1, name: level.name, path: level.path } : null)
                .filter(Boolean);

            const topTenById = new Map(topTen.filter(level => level.id).map(level => [level.id, level]));
            const achievementCandidates = [];
            const levelIds = topTen.map(level => level.id).filter(Boolean);

            if (levelIds.length) {
                const { data: records, error: recordsError } = await supabase
                    .from('player_records')
                    .select('player_name, percentage, is_first_victor, achieved_at, created_at, level_id')
                    .in('level_id', levelIds)
                    .eq('percentage', 100)
                    .order('achieved_at', { ascending: false, nullsFirst: false })
                    .order('created_at', { ascending: false })
                    .limit(1);

                if (recordsError) throw recordsError;
                if (records?.length) {
                    const record = records[0];
                    const level = topTenById.get(record.level_id);
                    if (level) {
                        achievementCandidates.push({
                            eyebrow: 'Top 10 completion',
                            detail: 'Completed by ' + record.player_name + (record.is_first_victor ? ' · First victory' : ''),
                            levelName: level.name,
                            levelPath: level.path,
                            position: level.position,
                            date: record.achieved_at || record.created_at,
                        });
                    }
                }
            }

            const topTenEvents = primaryListUpdates(changedLevels || []).filter(item => {
                const change = item.main_list_change;
                if (!change) return false;
                const enteredByAddition = change.action === 'added' && Number(change.new_position) <= 10;
                const movedIntoTopTen = change.action === 'moved'
                    && Number(change.old_position) > 10
                    && Number(change.new_position) <= 10;
                return enteredByAddition || movedIntoTopTen;
            });

            for (const item of topTenEvents) {
                const level = topTenById.get(item.id);
                if (!level) continue;

                const change = item.main_list_change;
                const isVerification = change.action === 'added' && !!item.verifier;
                achievementCandidates.push({
                    eyebrow: isVerification ? 'Top 10 verification' : 'New Top 10 entry',
                    detail: isVerification ? 'Verified by ' + item.verifier : 'Entered the Top 10',
                    levelName: level.name,
                    levelPath: level.path,
                    position: level.position,
                    date: change.changed_at,
                });
            }

            achievementCandidates.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
            this.latestAchievement = achievementCandidates[0] || null;
        } catch (error) {
            console.error('Failed to load GVDL homepage:', error);
            this.error = 'Some homepage information could not be loaded. Please refresh to try again.';
        } finally {
            this.loading = false;
        }
    },
};
