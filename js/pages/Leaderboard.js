import { fetchLeaderboard, fetchList, fetchPlayerAccount, fetchPlayerFollowSummary, getCachedPlayerFollowSummary, invalidatePlayerFollowCache } from '../content.js';
import { localize } from '../util.js';
import { store, supabase } from '../main.js';
import Spinner from '../components/Spinner.js';

const COUNTRY_CODES = 'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW'.split(' ');

function countryFlagEmoji(countryCode) {
    const code = String(countryCode || '').toUpperCase();
    if (!/^[A-Z]{2}$/.test(code)) return '';
    return [...code].map(char => String.fromCodePoint(127397 + char.charCodeAt(0))).join('');
}

function countryDisplayName(countryCode) {
    try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(countryCode) || countryCode; }
    catch { return countryCode; }
}

const PROFILE_LISTS = [
    { key: 'main', label: 'Main List', file: '_list.json' },
    { key: 'rated_plus', label: 'Rated+', file: '_rated_plus.json' },
    { key: 'platformer', label: 'Platformer', file: '_platformer.json' },
    { key: 'challenge', label: 'Challenge', file: '_challenge.json' },
    { key: 'created', label: 'Created', file: '_created.json' },
];

export default {
    components: { Spinner },

    data: () => ({
        leaderboard: [],
        mainListPaths: [],
        displayNames: {},
        loading: true,
        selectedUser: '',
        mobilePlayerOpen: false,
        selectedList: ['main', 'rated_plus'].includes(store.activeList) ? store.activeList : 'main',
        listRequest: 0,
        listLeaderboards: {},
        listErrors: {},
        search: '',
        profile: null,
        playerIdentity: null,
        isFollowing: false,
        followBusy: false,
        followError: '',
        followerCount: 0,
        profileLoading: false,
        profileError: '',
        profileRequest: 0,
        err: [],
        store,
    }),

    computed: {
        countryFlag() { return countryFlagEmoji(this.profile?.country_code); },

        filteredLeaderboard() {
            const query = this.search.trim().toLowerCase();
            if (!query) return this.leaderboard;
            return this.leaderboard.filter(item =>
                item.user.toLowerCase().includes(query)
            );
        },

        entry() {
            return this.leaderboard.find(item => item.user === this.selectedUser) || null;
        },

        profileListOptions() {
            const username = this.selectedUser.toLowerCase();
            if (!username) return [];

            return PROFILE_LISTS.filter(list => {
                const player = (this.listLeaderboards[list.key] || []).find(item =>
                    item.user.toLowerCase() === username
                );
                return !!player && (
                    player.completed.length > 0 ||
                    player.progressed.length > 0 ||
                    player.legacy.length > 0
                );
            });
        },

        selectedRank() {
            return this.leaderboard.findIndex(item => item.user === this.selectedUser) + 1;
        },

        stats() {
            if (!this.entry) {
                return { records: 0, verifications: 0, firstVictories: 0, hardest: null };
            }
            const allRecords = [
                ...this.entry.completed,
                ...this.entry.progressed,
                ...this.entry.legacy,
            ];
            const completedRecords = allRecords.filter(item =>
                ['completion', 'verifier', 'first-victor'].includes(item.type)
            );
            const hardestRank = completedRecords.reduce((hardest, item) =>
                Number.isFinite(Number(item.rank))
                    ? Math.min(hardest, Number(item.rank))
                    : hardest,
                Infinity
            );
            return {
                records: allRecords.length,
                verifications: allRecords.filter(item => item.type === 'verifier').length,
                firstVictories: allRecords.filter(item => item.type === 'first-victor').length,
                hardest: Number.isFinite(hardestRank) ? hardestRank : null,
            };
        },

        registrationDate() {
            if (!this.profile?.created_at) return 'Not available';
            return new Date(this.profile.created_at).toLocaleDateString('en-AU', {
                day: 'numeric',
                month: 'long',
                year: 'numeric',
            });
        },
    },

    template: `
        <main v-if="loading">
            <Spinner></Spinner>
        </main>

        <main v-else class="page-leaderboard-container">
            <div class="page-leaderboard" :class="{ 'mobile-player-open': mobilePlayerOpen }">
                <div class="error-container">
                    <p class="error" v-if="err.length > 0">
                        Leaderboard may be incorrect, as the following levels could not be loaded: {{ err.join(', ') }}
                    </p>
                </div>

                <section class="board-container">
                    <div class="leaderboard-search">
                        <label for="leaderboard-player-search">Find a player</label>
                        <input
                            id="leaderboard-player-search"
                            v-model="search"
                            type="search"
                            placeholder="Search players..."
                            autocomplete="off"
                        />
                        <span>{{ filteredLeaderboard.length }} players</span>
                    </div>

                    <div class="leaderboard-list-switch" role="group" aria-label="Choose leaderboard">
                        <button type="button" :class="{ active: selectedList === 'main' }" :aria-pressed="selectedList === 'main'" @click="changeProfileList('main')">
                            Main List
                        </button>
                        <button type="button" :class="{ active: selectedList === 'rated_plus' }" :aria-pressed="selectedList === 'rated_plus'" @click="changeProfileList('rated_plus')">
                            Rated+
                        </button>
                    </div>

                    <div v-if="filteredLeaderboard.length" class="leaderboard-list-scroll">
                        <table class="board">
                            <tbody>
                                <tr
                                    v-for="(ientry, i) in filteredLeaderboard"
                                    :key="ientry.user"
                                    :class="{ 'active': selectedUser === ientry.user }"
                                    @click="selectPlayer(ientry.user)"
                                >
                                    <td class="rank">
                                        <p class="type-label-lg">#{{ leaderboard.indexOf(ientry) + 1 }}</p>
                                    </td>
                                    <td class="user" :class="{ 'active': selectedUser === ientry.user }">
                                        <button
                                            type="button"
                                            class="leaderboard-player-link"
                                            :aria-pressed="selectedUser === ientry.user"
                                            @click="selectPlayer(ientry.user)"
                                        >
                                            <span class="leaderboard-player-points">{{ formatLeaderboardPoints(ientry.total) }}</span>
                                            <span class="leaderboard-player-name type-label-lg">{{ displayName(ientry.user) }}</span>
                                        </button>
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                    <div v-else class="leaderboard-empty-search">
                        <strong>No players found</strong>
                        <p>Try a different search.</p>
                    </div>
                </section>

                <section class="player-container">
                    <button
                        class="leaderboard-mobile-back"
                        type="button"
                        @click="backToLeaderboard"
                        aria-label="Back to the leaderboard"
                    >
                        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="m15 18-6-6 6-6"></path></svg>
                        <span>Back to leaderboard</span>
                    </button>
                    <div v-if="!entry" class="player-empty">
                        <h2>Select a player</h2>
                        <p>Choose someone from the leaderboard to view their profile and records.</p>
                    </div>

                    <div v-else class="player">
                        <div class="player-profile-card">
                            <div class="player-profile-banner">
                                <img
                                    v-if="profile?.banner_url"
                                    class="player-profile-banner-image"
                                    :src="profile.banner_url"
                                    alt="Player profile banner"
                                    loading="eager"
                                    fetchpriority="high"
                                    decoding="async"
                                />
                                <div v-else class="banner-pattern"></div>
                                <span class="banner-label">GVDL PLAYER</span>
                            </div>

                            <div class="player-profile-main">
                                <div class="player-profile-avatar">
                                    <img v-if="profile?.avatar_url" :src="profile.avatar_url" alt="Player avatar" loading="eager" fetchpriority="high" decoding="async" />
                                    <span v-else>{{ displayName(entry.user).charAt(0).toUpperCase() }}</span>
                                </div>

                                <div class="player-profile-identity">
                                    <div class="player-profile-name">
                                        <h2>{{ displayName(entry.user) }}</h2>
                                        <span v-if="countryFlag" class="player-country-flag" :title="profile?.country_code">{{ countryFlag }}</span>
                                        <span class="player-role">{{ profile?.role || 'Player' }}</span>
                                    </div>
                                    <p class="player-joined">Member since {{ registrationDate }}</p>
                                    <div class="player-social-row">
                                        <button
                                            v-if="playerIdentity?.id && store.user && store.user.id !== playerIdentity.account_id"
                                            type="button"
                                            class="player-follow-button"
                                            :class="{ following: isFollowing }"
                                            :disabled="followBusy"
                                            @click="toggleLeaderboardFollow"
                                        >{{ followBusy ? 'Please wait...' : (isFollowing ? 'Following' : 'Follow') }}</button>
                                        <span v-else-if="playerIdentity?.id && !store.user" class="player-follow-signin">Sign in to follow</span>
                                        <span v-if="playerIdentity?.id" class="player-follow-counts">
                                            <span><strong>{{ followerCount }}</strong> Followers</span>
                                        </span>
                                    </div>
                                    <span v-if="followError" class="player-follow-error" role="alert">{{ followError }}</span>
                                </div>

                                <div class="player-profile-bio">
                                    <h3>ABOUT</h3>
                                    <p v-if="profile?.bio">{{ profile.bio }}</p>
                                    <p v-else class="player-no-bio">This player hasn't written a biography yet.</p>
                                </div>

                                <div class="player-profile-divider"></div>

                                <div class="player-stats-heading leaderboard-profile-stats-heading">
                                    <div>
                                        <h3>PLAYER STATISTICS</h3>
                                        <span>GVDL RECORDS</span>
                                    </div>

                                </div>

                                <div class="player-stats-grid">
                                    <div class="player-stat">
                                        <strong>{{ stats.records }}</strong>
                                        <span>Records</span>
                                    </div>
                                    <div class="player-stat">
                                        <strong>{{ stats.verifications }}</strong>
                                        <span>Verifications</span>
                                    </div>
                                    <div class="player-stat">
                                        <strong>{{ stats.firstVictories }}</strong>
                                        <span>First Victories</span>
                                    </div>
                                    <div class="player-stat">
                                        <strong>{{ stats.hardest ? '#' + stats.hardest : '—' }}</strong>
                                        <span>Hardest</span>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div v-if="profileLoading" class="leaderboard-profile-note">Loading account profile...</div>
                        <div v-if="profileError" class="leaderboard-profile-note">{{ profileError }}</div>

                        <section v-if="entry.completed.length" class="leaderboard-record-section">
                            <h2>Completions <span>({{ entry.completed.length }})</span></h2>
                            <table class="table records-table">
                                <tbody>
                                    <tr
                                        v-for="(item, index) in entry.completed"
                                        :key="item.rank + '-' + item.type + '-' + index"
                                        class="record-row"
                                        :class="{
                                            'verification-record': item.type === 'verifier',
                                            'first-victor-record': item.type === 'first-victor',
                                            'completion-record': item.type !== 'verifier' && item.type !== 'first-victor'
                                        }"
                                    >
                                        <td class="rank"><p>{{ levelPositionLabel(item.rank) }}</p></td>
                                        <td class="level">
                                            <div class="level-name-group">
                                                <a v-if="item.path" class="type-label-lg" :href="levelUrl(item)">{{ item.level }}</a>
                                                <span v-else class="type-label-lg">{{ item.level }}</span>
                                                <span v-if="selectedList === 'rated_plus' && item.path && !mainListPaths.includes(String(item.path))" class="rated-plus-marker" title="Rated+ level" aria-label="Rated+ level">+</span>
                                                <span v-if="item.type === 'verifier'" class="achievement-label verifier-label">Verifier</span>
                                                <span v-if="item.type === 'first-victor'" class="achievement-label first-victor-label">First Victor</span>
                                            </div>
                                        </td>
                                        <td class="score"><p>+{{ localize(item.score) }}</p></td>
                                    </tr>
                                </tbody>
                            </table>
                        </section>

                        <section v-if="entry.progressed.length" class="leaderboard-record-section">
                            <h2>Progress <span>({{ entry.progressed.length }})</span></h2>
                            <table class="table records-table">
                                <tbody>
                                    <tr
                                        v-for="item in entry.progressed"
                                        :key="item.rank + '-' + item.percent"
                                        class="record-row progress-record"
                                    >
                                        <td class="rank"><p>{{ levelPositionLabel(item.rank) }}</p></td>
                                        <td class="level">
                                            <a v-if="item.path" class="type-label-lg" :href="levelUrl(item)">{{ item.percent }}% {{ item.level }}</a>
                                            <span v-else class="type-label-lg">{{ item.percent }}% {{ item.level }}</span>
                                            <span v-if="selectedList === 'rated_plus' && item.path && !mainListPaths.includes(String(item.path))" class="rated-plus-marker" title="Rated+ level" aria-label="Rated+ level">+</span>
                                        </td>
                                        <td class="score"><p>+{{ localize(item.score) }}</p></td>
                                    </tr>
                                </tbody>
                            </table>
                        </section>

                        <section v-if="entry.legacy.length" class="leaderboard-record-section leaderboard-legacy-section">
                            <h2>Legacy <span>({{ entry.legacy.length }})</span></h2>
                            <table class="table records-table">
                                <tbody>
                                    <tr
                                        v-for="(item, index) in entry.legacy"
                                        :key="'legacy-' + item.rank + '-' + item.type + '-' + index"
                                        class="record-row"
                                        :class="{
                                            'verification-record': item.type === 'verifier',
                                            'first-victor-record': item.type === 'first-victor',
                                            'progress-record': item.percent != null,
                                            'completion-record': item.percent == null && item.type !== 'verifier' && item.type !== 'first-victor'
                                        }"
                                    >
                                        <td class="rank legacy-rank"><p>Legacy</p></td>
                                        <td class="level">
                                            <div class="level-name-group">
                                                <a v-if="item.path" class="type-label-lg" :href="levelUrl(item)">{{ item.percent != null ? item.percent + '% ' : '' }}{{ item.level }}</a>
                                                <span v-else class="type-label-lg">{{ item.percent != null ? item.percent + '% ' : '' }}{{ item.level }}</span>
                                                <span v-if="item.type === 'verifier'" class="achievement-label verifier-label">Verifier</span>
                                                <span v-if="item.type === 'first-victor'" class="achievement-label first-victor-label">First Victor</span>
                                            </div>
                                        </td>
                                        <td class="score"><p>+{{ localize(item.score) }}</p></td>
                                    </tr>
                                </tbody>
                            </table>
                        </section>

                        <div v-if="!entry.completed.length && !entry.progressed.length && !entry.legacy.length" class="leaderboard-no-records">
                            <p>This player currently has no listed records.</p>
                        </div>
                    </div>
                </section>
            </div>
        </main>
    `,

    methods: {
        formatLeaderboardPoints(points) {
            const value = Number(points) || 0;
            return value.toLocaleString(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
            });
        },

        localize,

        levelPositionLabel(position) {
            return this.selectedList === 'main' && position > 150
                ? 'Legacy'
                : `#${position}`;
        },

        displayName(username) {
            return this.displayNames[username] || username;
        },

        selectPlayer(username) {
            if (!this.leaderboard.some(item => item.user === username)) return;

            // On mobile, open the dedicated public profile route instead of
            // the inline desktop details panel, which is hidden by the mobile layout.
            if (window.matchMedia('(max-width: 760px)').matches) {
                this.$router.push(`/player/${encodeURIComponent(username)}`);
                return;
            }

            this.selectedUser = username;
            this.mobilePlayerOpen = true;
        },

        backToLeaderboard() {
            this.mobilePlayerOpen = false;
        },

        async changeProfileList(listKey) {
            if (!['main', 'rated_plus'].includes(listKey) || listKey === this.selectedList) return;
            this.selectedList = listKey;
            if (listKey === 'rated_plus' && !this.mainListPaths.length) {
                const mainList = await fetchList('_list.json');
                this.mainListPaths = (mainList || []).map(([level]) => String(level?.path || '')).filter(Boolean);
            }
            this.store.setActiveList(listKey);
            await this.loadLeaderboardForList(listKey, this.selectedUser);
        },

        async loadLeaderboardForList(listKey, preferredPlayer = '') {
            const listFiles = {
                main: '_list.json',
                rated_plus: '_rated_plus.json',
                created: '_created.json',
                challenge: '_challenge.json',
                platformer: '_platformer.json',
            };
            const indexFile = listFiles[listKey];
            const request = ++this.listRequest;

            const cachedLeaderboard = this.listLeaderboards[listKey];
            this.loading = !cachedLeaderboard;
            this.err = [];

            if (!indexFile) {
                this.leaderboard = [];
                this.selectedUser = '';
                this.err = ['The leaderboard is unavailable for this list.'];
                this.loading = false;
                return;
            }

            try {
                let leaderboard = this.listLeaderboards[listKey];
                let err = this.listErrors[listKey] || [];
                if (!leaderboard) {
                    [leaderboard, err] = await fetchLeaderboard(indexFile);
                    this.listLeaderboards[listKey] = leaderboard;
                    this.listErrors[listKey] = err;
                }
                if (request !== this.listRequest) return;

                this.leaderboard = leaderboard;
                this.err = err;
                const requestedEntry = leaderboard.find(item =>
                    item.user.toLowerCase() === String(preferredPlayer || '').toLowerCase()
                );
                this.selectedUser = requestedEntry?.user || leaderboard[0]?.user || '';
            } catch (error) {
                console.error('Failed to load leaderboard:', error);
                if (request === this.listRequest) {
                    this.leaderboard = [];
                    this.selectedUser = '';
                    this.err = ['Failed to load leaderboard. Please try again.'];
                }
            } finally {
                if (request === this.listRequest) this.loading = false;
            }
        },

        async loadSelectedProfile() {
            const request = ++this.profileRequest;
            const username = this.selectedUser;
            this.profile = null;
            this.playerIdentity = null;
            this.isFollowing = false;
            this.followerCount = 0;
            this.followError = '';
            this.profileError = '';

            if (!username) return;

            this.profileLoading = true;
            try {
                const { identity, profile } = await fetchPlayerAccount(username);

                if (request !== this.profileRequest) return;
                this.playerIdentity = identity || null;
                this.profile = profile || null;
                this.loadLeaderboardFollowData();
            } catch (error) {
                console.error('Failed to load selected player profile:', error);
                if (request === this.profileRequest) {
                    this.profileError = 'Account profile details are unavailable. Leaderboard records are still shown.';
                }
            } finally {
                if (request === this.profileRequest) this.profileLoading = false;
            }
        },

        async loadLeaderboardFollowData() {
            const identityId = this.playerIdentity?.id;
            if (!identityId) return;
            const accountId = this.playerIdentity.account_id;
            const userId = this.store.user?.id;
            const cached = getCachedPlayerFollowSummary(identityId, accountId, userId);
            if (cached) {
                this.followerCount = cached.followerCount;
                this.isFollowing = cached.isFollowing;
            }

            try {
                const summary = await fetchPlayerFollowSummary(identityId, accountId, userId);
                this.followerCount = summary.followerCount;
                this.isFollowing = summary.isFollowing;
            } catch (error) {
                console.error('Could not load leaderboard follow details:', error);
            }
        },

        async toggleLeaderboardFollow() {
            const identityId = this.playerIdentity?.id;
            const userId = this.store.user?.id;
            if (!identityId || !userId || userId === this.playerIdentity.account_id || this.followBusy) return;

            this.followBusy = true;
            this.followError = '';
            const wasFollowing = this.isFollowing;
            try {
                const result = wasFollowing
                    ? await supabase.from('player_follows').delete()
                        .eq('follower_id', userId)
                        .eq('followed_player_id', identityId)
                    : await supabase.from('player_follows').insert({
                        follower_id: userId,
                        followed_player_id: identityId,
                    });
                if (result.error) throw result.error;
                this.isFollowing = !wasFollowing;
                this.followerCount = Math.max(0, this.followerCount + (wasFollowing ? -1 : 1));
                invalidatePlayerFollowCache(identityId);
            } catch (error) {
                console.error('Could not update leaderboard follow relationship:', error);
                this.followError = `Could not ${wasFollowing ? 'unfollow' : 'follow'} this player: ${error?.message || 'Unknown database error'}`;
            } finally {
                this.followBusy = false;
            }
        },

        levelUrl(item) {
            const routes = {
                main: '/list',
                rated_plus: '/rated-plus',
                created: '/created',
                challenge: '/challenge',
                platformer: '/platformer',
            };
            const route = routes[this.store.activeList] || '/';
            return `#${route}?level=${encodeURIComponent(item.path)}`;
        },
    },

    watch: {
        selectedUser() {
            this.loadSelectedProfile();
        },

        search() {
            if (!this.filteredLeaderboard.length) return;
            if (!this.filteredLeaderboard.some(item => item.user === this.selectedUser)) {
                this.selectedUser = this.filteredLeaderboard[0].user;
            }
        },
    },

    async mounted() {
        this.loading = true;

        if (this.selectedList === 'rated_plus') {
            const mainList = await fetchList('_list.json');
            this.mainListPaths = (mainList || []).map(([level]) => String(level?.path || '')).filter(Boolean);
        }

        const activeList = this.selectedList === 'rated_plus'
            ? { key: 'rated_plus', label: 'Rated+', file: '_rated_plus.json' }
            : { key: 'main', label: 'Main List', file: '_list.json' };

        try {
            // Load only the selected leaderboard before showing the page.
            // Other list variants are fetched after the visible leaderboard is ready.
            const [leaderboard, errors] = await fetchLeaderboard(activeList.file);
            this.listLeaderboards[activeList.key] = leaderboard;
            this.listErrors[activeList.key] = errors;
            this.leaderboard = leaderboard || [];
            this.err = errors || [];

            const requestedPlayer = String(this.$route.query.player || '').toLowerCase();
            const requestedEntry = this.leaderboard.find(item => item.user.toLowerCase() === requestedPlayer);
            this.selectedUser = requestedEntry?.user || this.leaderboard[0]?.user || '';
        } catch (error) {
            console.error('Failed to initialise leaderboard:', error);
            this.leaderboard = [];
            this.selectedUser = '';
            this.err = ['The leaderboard could not be loaded. Please refresh and try again.'];
        } finally {
            this.loading = false;
        }

        // These are supplementary to the first render. Load them in the
        // background so they never hold the leaderboard behind a spinner.
        Promise.all([
            supabase
                .from('leaderboard_players')
                .select('username, profiles:profiles!leaderboard_players_account_id_fkey(username)')
                .not('account_id', 'is', null),
            ...PROFILE_LISTS
                .filter(list => list.key !== activeList.key && list.key !== 'rated_plus')
                .map(async list => ({
                    list,
                    result: await fetchLeaderboard(list.file),
                })),
        ]).then(([linkedPlayersResult, ...otherLists]) => {
            const { data: linkedPlayers, error: linkedPlayersError } = linkedPlayersResult;
            if (linkedPlayersError) {
                console.error('Could not load linked account display names:', linkedPlayersError);
            } else {
                this.displayNames = Object.fromEntries((linkedPlayers || [])
                    .filter(player => player.profiles?.username)
                    .map(player => [player.username, player.profiles.username]));
            }

            otherLists.forEach(({ list, result }) => {
                this.listLeaderboards[list.key] = result[0] || [];
                this.listErrors[list.key] = result[1] || [];
            });
        }).catch(error => {
            console.error('Could not finish loading supplementary leaderboard data:', error);
        });
    },
};
