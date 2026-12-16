import { store, supabase } from '../main.js';
import Spinner from '../components/Spinner.js';
import { fetchLeaderboard } from '../content.js';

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
    { key: 'platformer', label: 'Platformer', file: '_platformer.json' },
    { key: 'challenge', label: 'Challenge', file: '_challenge.json' },
    { key: 'created', label: 'Created', file: '_created.json' },
];

export default {
    components: { Spinner },
    data: () => ({
        store,
        loading: true,
        error: '',
        identity: null,
        profile: null,
        isFollowing: false,
        followBusy: false,
        followError: '',
        followerCount: 0,
        followingCount: 0,
        followListType: '',
        followList: [],
        followListLoading: false,
        entry: null,
        rank: null,
        selectedList: ['main', 'created', 'challenge', 'platformer'].includes(store.activeList) ? store.activeList : 'main',
        playerLists: {},
        stats: {
            records: 0,
            verifications: 0,
            firstVictories: 0,
            hardest: null,
        },
    }),

    computed: {
        countryFlag() { return countryFlagEmoji(this.profile?.country_code); },

        username() {
            return this.profile?.username || this.identity?.username || 'Player';
        },

        profileListOptions() {
            const username = this.identity?.username?.toLowerCase();
            if (!username) return [];

            return PROFILE_LISTS.filter(list => {
                const player = (this.playerLists[list.key] || []).find(item =>
                    item.user.toLowerCase() === username
                );
                return !!player && (
                    player.completed.length > 0 ||
                    player.progressed.length > 0 ||
                    player.legacy.length > 0
                );
            });
        },

        avatarUrl() {
            return this.profile?.avatar_url || '';
        },

        bannerUrl() {
            return this.profile?.banner_url || '';
        },

        bio() {
            return this.profile?.bio || '';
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
        <main class="page-public-player">
            <div class="public-player-content">
                <div v-if="loading" class="player-profile-card">
                    <Spinner message="Loading player profile..." />
                </div>

                <div v-else-if="error" class="player-profile-card">
                    <div class="content-heading">
                        <div>
                            <h1>Player Profile</h1>
                            <p>{{ error }}</p>
                        </div>
                    </div>
                    <router-link to="/leaderboard">Return to leaderboard</router-link>
                </div>

                <template v-else>
                    <div class="content-heading public-player-page-heading">
                        <div>
                            <h1>Player Profile</h1>
                            <p>Public player profile and GVDL statistics.</p>
                        </div>
                        <span class="content-tag">PLAYER PROFILE</span>
                    </div>

                    <div class="player-profile-card">
                        <div class="player-profile-banner">
                            <img
                                v-if="bannerUrl"
                                class="player-profile-banner-image"
                                :src="bannerUrl"
                                alt="Player profile banner"
                            />
                            <div v-else class="banner-pattern"></div>
                            <span class="banner-label">GVDL PLAYER</span>
                        </div>

                        <div class="player-profile-main">
                            <div class="player-profile-avatar">
                                <img v-if="avatarUrl" :src="avatarUrl" alt="Player avatar" />
                                <span v-else>{{ username.charAt(0).toUpperCase() }}</span>
                            </div>

                            <div class="player-profile-identity">
                                <div class="player-profile-name">
                                    <h2>{{ username }}</h2>
                                    <span v-if="countryFlag" class="player-country-flag" :title="profile?.country_code">{{ countryFlag }}</span>
                                    <span class="player-role">{{ profile?.role || 'Player' }}</span>
                                </div>
                                <p class="player-joined">Member since {{ registrationDate }}</p>
                                <div class="player-social-row">
                                    <button
                                        v-if="identity.id && store.user && store.user.id !== identity.account_id"
                                        type="button"
                                        class="player-follow-button"
                                        :class="{ following: isFollowing }"
                                        :disabled="followBusy"
                                        @click="toggleFollow"
                                    >{{ followBusy ? 'Please wait...' : (isFollowing ? 'Following' : 'Follow') }}</button>
                                    <span v-else-if="identity.id && !store.user" class="player-follow-signin">Sign in to follow</span>
                                    <div class="player-follow-counts">
                                        <button type="button" @click="openFollowList('followers')"><strong>{{ followerCount }}</strong><span>Followers</span></button>
                                        <button v-if="identity.account_id" type="button" @click="openFollowList('following')"><strong>{{ followingCount }}</strong><span>Following</span></button>
                                    </div>
                                </div>
                                <span v-if="followError" class="player-follow-error" role="alert">{{ followError }}</span>
                            </div>

                            <div class="player-profile-bio">
                                <h3>ABOUT</h3>
                                <p v-if="bio">{{ bio }}</p>
                                <p v-else class="player-no-bio">This player hasn't written a biography yet.</p>
                            </div>

                            <div class="player-profile-divider"></div>

                            <div class="player-stats-heading leaderboard-profile-stats-heading">
                                <div>
                                    <h3>PLAYER STATISTICS</h3>
                                    <span>GVDL RECORDS</span>
                                </div>
                                <label v-if="profileListOptions.length >= 2" class="profile-list-picker">
                                    <span>LIST</span>
                                    <select v-model="selectedList" @change="changeProfileList">
                                        <option v-for="list in profileListOptions" :key="list.key" :value="list.key">{{ list.label }}</option>
                                    </select>
                                </label>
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

                            <div class="player-profile-footer">
                                <span>GRAB VR DEMON LIST</span>
                                <span>PLAYER PROFILE</span>
                            </div>
                        </div>
                    </div>

                    <div v-if="followListType" class="follow-list-backdrop" @click.self="followListType = ''">
                        <section class="follow-list-dialog" role="dialog" aria-modal="true" :aria-label="followListType === 'followers' ? 'Followers' : 'Following'">
                            <div class="follow-list-heading">
                                <h3>{{ followListType === 'followers' ? 'Followers' : 'Following' }}</h3>
                                <button type="button" aria-label="Close" @click="followListType = ''">×</button>
                            </div>
                            <div v-if="followListLoading" class="follow-list-empty"><Spinner message="Loading players..." /></div>
                            <p v-else-if="!followList.length" class="follow-list-empty">No players to show yet.</p>
                            <div v-else class="follow-list-items">
                                <router-link v-for="person in followList" :key="person.id" :to="person.route" class="follow-list-person" @click="followListType = ''">
                                    <span class="follow-list-avatar"><img v-if="person.avatarUrl" :src="person.avatarUrl" alt="" /><span v-else>{{ person.username.charAt(0).toUpperCase() }}</span></span>
                                    <strong>{{ person.username }}</strong>
                                    <span class="follow-list-arrow">›</span>
                                </router-link>
                            </div>
                        </section>
                    </div>
                </template>
            </div>
        </main>
    `,

    watch: {
        'store.user'() {
            if (this.identity?.account_id) this.loadFollowData();
        },
    },

    methods: {
        async loadFollowData() {
            const identityId = this.identity?.id;
            if (!identityId) {
                this.isFollowing = false;
                this.followerCount = 0;
                this.followingCount = 0;
                return;
            }
            const [followers, following] = await Promise.all([
                supabase.from('player_follows').select('id', { count: 'exact', head: true }).eq('followed_player_id', identityId),
                this.identity.account_id
                    ? supabase.from('player_follows').select('id', { count: 'exact', head: true }).eq('follower_id', this.identity.account_id)
                    : Promise.resolve({ count: 0, error: null }),
            ]);
            if (followers.error) console.error('Could not load follower count:', followers.error);
            if (following.error) console.error('Could not load following count:', following.error);
            this.followerCount = followers.count || 0;
            this.followingCount = following.count || 0;

            if (store.user && store.user.id !== this.identity.account_id) {
                const { data, error } = await supabase
                    .from('player_follows')
                    .select('id')
                    .eq('follower_id', store.user.id)
                    .eq('followed_player_id', identityId)
                    .maybeSingle();
                if (error) console.error('Could not check follow status:', error);
                this.isFollowing = !!data;
            } else {
                this.isFollowing = false;
            }
        },

        async toggleFollow() {
            const identityId = this.identity?.id;
            const userId = store.user?.id;
            if (!identityId || !userId || (this.identity.account_id && userId === this.identity.account_id) || this.followBusy) return;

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

                // Update the profile immediately. A follow should not depend on a
                // second SELECT request succeeding after the relationship is saved.
                this.isFollowing = !wasFollowing;
                this.followerCount = Math.max(0, this.followerCount + (wasFollowing ? -1 : 1));
            } catch (error) {
                console.error('Could not update follow relationship:', error);
                const detail = error?.message || error?.details || 'Unknown database error';
                this.followError = `Could not ${wasFollowing ? 'unfollow' : 'follow'} this player: ${detail}`;
            } finally {
                this.followBusy = false;
            }
        },

        async openFollowList(type) {
            const identityId = this.identity?.id;
            if (!identityId) return;
            const isFollowers = type === 'followers';
            if (!isFollowers && !this.identity.account_id) return;
            this.followListType = type;
            this.followListLoading = true;
            this.followList = [];

            const relation = isFollowers
                ? 'profiles!player_follows_follower_id_fkey(id, username, avatar_url)'
                : 'leaderboard_players!player_follows_followed_player_id_fkey(id, username, account_id)';
            const idField = isFollowers ? 'follower_id' : 'followed_player_id';
            const filterField = isFollowers ? 'followed_player_id' : 'follower_id';
            const filterValue = isFollowers ? identityId : this.identity.account_id;
            const { data, error } = await supabase
                .from('player_follows')
                .select(idField + ', created_at, ' + relation)
                .eq(filterField, filterValue)
                .order('created_at', { ascending: false });
            if (error) {
                console.error('Could not load follow list:', error);
                this.followListLoading = false;
                return;
            }

            const rows = data || [];
            let identityByAccount = new Map();
            let profileByAccount = new Map();

            if (isFollowers) {
                const accountIds = rows.map(row => row.follower_id).filter(Boolean);
                if (accountIds.length) {
                    const result = await supabase
                        .from('leaderboard_players')
                        .select('account_id, username')
                        .in('account_id', accountIds);
                    if (result.error) console.error('Could not load follower identities:', result.error);
                    identityByAccount = new Map((result.data || []).map(item => [item.account_id, item.username]));
                }
            } else {
                const accountIds = rows.map(row => row.leaderboard_players?.account_id).filter(Boolean);
                if (accountIds.length) {
                    const result = await supabase
                        .from('profiles')
                        .select('id, avatar_url')
                        .in('id', accountIds);
                    if (result.error) console.error('Could not load followed player avatars:', result.error);
                    profileByAccount = new Map((result.data || []).map(item => [item.id, item]));
                }
            }

            this.followList = rows.map(row => {
                if (isFollowers) {
                    const profile = row.profiles || {};
                    const leaderboardUsername = identityByAccount.get(row.follower_id);
                    return {
                        id: row.follower_id,
                        username: profile.username || leaderboardUsername || 'Player',
                        avatarUrl: profile.avatar_url || '',
                        route: leaderboardUsername ? '/player/' + encodeURIComponent(leaderboardUsername) : '/leaderboard',
                    };
                }
                const identity = row.leaderboard_players || {};
                const profile = identity.account_id ? profileByAccount.get(identity.account_id) : null;
                return {
                    id: identity.id || row.followed_player_id,
                    username: identity.username || 'Player',
                    avatarUrl: profile?.avatar_url || '',
                    route: identity.username ? '/player/' + encodeURIComponent(identity.username) : '/leaderboard',
                };
            });
            this.followListLoading = false;
        },

        async changeProfileList() {
            store.setActiveList(this.selectedList);
            const results = await Promise.all(PROFILE_LISTS.map(async list => {
                const [leaderboard] = await fetchLeaderboard(list.file);
                return { key: list.key, leaderboard };
            }));
            results.forEach(result => {
                this.playerLists[result.key] = result.leaderboard;
            });

            const availableLists = this.profileListOptions;
            if (availableLists.length && !availableLists.some(list => list.key === this.selectedList)) {
                this.selectedList = availableLists[0].key;
            }

            await this.loadPlayerStats(this.selectedList);
        },

        async loadPlayerStats(listKey) {
            const listFiles = {
                main: '_list.json',
                created: '_created.json',
                challenge: '_challenge.json',
                platformer: '_platformer.json',
            };
            const indexFile = listFiles[listKey];
            if (!indexFile || !this.identity) return;

            try {
                let leaderboard = this.playerLists[listKey];
                if (!leaderboard) {
                    [leaderboard] = await fetchLeaderboard(indexFile);
                    this.playerLists[listKey] = leaderboard;
                }
                const entry = leaderboard.find(item =>
                    item.user.toLowerCase() === this.identity.username.toLowerCase()
                );

                this.entry = entry || null;
                this.rank = entry ? leaderboard.indexOf(entry) + 1 : null;
                const allRecords = [
                    ...(entry?.completed || []),
                    ...(entry?.progressed || []),
                    ...(entry?.legacy || []),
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
                this.stats = {
                    records: allRecords.length,
                    verifications: allRecords.filter(item => item.type === 'verifier').length,
                    firstVictories: allRecords.filter(item => item.type === 'first-victor').length,
                    hardest: Number.isFinite(hardestRank) ? hardestRank : null,
                };
            } catch (error) {
                console.error('Could not load player statistics for selected list:', error);
                this.entry = null;
                this.rank = null;
                this.stats = { records: 0, verifications: 0, firstVictories: 0, hardest: null };
            }
        },
    },

    async mounted() {
        const username = String(this.$route.params.username || '').trim();

        try {
            const { data: identity, error: identityError } = await supabase
                .from('leaderboard_players')
                .select('id, username, account_id')
                .eq('username', username)
                .maybeSingle();

            if (identityError) throw identityError;
            if (!identity) {
                this.error = 'This leaderboard player does not exist.';
                return;
            }

            this.identity = identity;

            let profileQuery = supabase
                .from('profiles')
                .select('username, role, bio, avatar_url, banner_url, created_at, country_code');

            profileQuery = identity.account_id
                ? profileQuery.eq('id', identity.account_id)
                : profileQuery.ilike('username', identity.username);

            const { data: profile, error: profileError } = await profileQuery.maybeSingle();
            if (profileError) console.error('Could not load the player account profile:', profileError);
            this.profile = profile || null;

            await Promise.all([this.loadPlayerStats(this.selectedList), this.loadFollowData()]);
        } catch (error) {
            console.error('Could not load player profile:', error);
            this.error = 'The player profile could not be loaded. Please try again.';
        } finally {
            this.loading = false;
        }
    },
};
