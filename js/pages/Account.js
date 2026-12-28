import { normalizeDifficulty, localize } from "../util.js";
import Spinner from '../components/Spinner.js';
import { supabase, store } from '../main.js';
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

        activeTab: 'login',
        activeSection: 'profile',
        activeAdminTab: 'overview',
        adminListContext: 'main',
        adminNotificationTitle: '',
        adminNotificationMessage: '',
        adminNotificationLevelId: '',
        adminNotificationSending: false,
        bulkUpdateType: 'difficulty',
        bulkUpdateSort: 'default',
        bulkUpdateSearch: '',
        bulkUpdateDrafts: {},
        bulkUpdate100Overrides: {},
        bulkUpdateSaving: false,
        bulkUpdateMessage: '',
        bulkUpdateError: '',

        username: '',
        email: '',
        password: '',
        passwordChange: { current: '', next: '', confirm: '' },
        passwordSaving: false,

        editUsername: '',
        editBio: '',
        editCountryCode: '',
        editingProfile: false,
        completedHighlightEnabled: true,
        completedHighlightColor: '#438FC5',

        loading: false,
        uploadingAvatar: false,
        uploadingBanner: false,
        bannerPreview: '',

        message: '',
        messageType: '',

        submissions: [],
        levelSubmissions: [],
        submissionsLoading: false,
        followingPlayers: [],
        followingLoading: false,
        followingError: '',
        submissionFilter: 'all',
        submissionView: 'records',

        adminLoading: false,
        adminError: '',
        adminActionMessage: '',
        adminActionMessageType: '',

        adminSubmissions: [],
        adminLevelSubmissions: [],
        adminSubmissionFilter: 'all',
        adminSubmissionSort: 'newest',
        adminLevelSubmissionFilter: 'all',
        adminLevelSubmissionSort: 'newest',
        adminLevels: [],
        adminPlayers: [],
        adminLogs: [],
        adminRecords: [],
        importingLevels: false,
        importProgress: 0,
        importMessage: '',
        importMessageType: '',

        levelPositionDrafts: {},
        savingLevelPosition: null,

        adminListEntries: [],
        ratedPlusExtras: [],
        ratedPlusAddLevelId: '',
        ratedPlusAddAnchor: 0,
        ratedPlusSaving: false,
        ratedPlusSearch: '',
        levelEditorOpen: false,
        levelEditorSaving: false,
        levelDeleting: false,
        levelEditorRecordsLoading: false,
        levelEditorError: '',
        levelEditorMessage: '',
        levelEditorDraft: null,
        levelEditorRecords: [],
        levelManagementSearch: '',
        levelEditorListOptions: [
            { key: 'main', label: 'Main List' },
        ],

        stats: {
            records: 0,
            verifications: 0,
            firstVictories: 0,
            hardest: null,
        },
        statsLoading: true,
        profileEntry: null,
        profileLists: {},
        profileLeaderboardUsername: '',
        selectedProfileList: ['main', 'created', 'challenge', 'platformer'].includes(store.activeList) ? store.activeList : 'main',
    }),

    computed: {
        countryOptions() {
            return COUNTRY_CODES.map(code => ({ code, name: countryDisplayName(code), flag: countryFlagEmoji(code) })).sort((x, y) => x.name.localeCompare(y.name));
        },

        countryFlag() { return countryFlagEmoji(this.profile?.country_code); },

        profileListOptions() {
            const username = this.profileLeaderboardUsername.toLowerCase();
            if (!username) return [];
            return PROFILE_LISTS.filter(list => {
                const player = (this.profileLists[list.key] || []).find(item =>
                    item.user.toLowerCase() === username
                );
                return !!player && (
                    player.completed.length > 0 ||
                    player.progressed.length > 0 ||
                    player.legacy.length > 0
                );
            });
        },

        loggedIn() {
            return !!this.store.user;
        },

        profile() {
            return this.store.profile;
        },

        isAdmin() {
            return ['admin', 'owner'].includes(
                this.profile?.role?.toLowerCase()
            );
        },

        isOwner() {
            return this.profile?.role?.toLowerCase() === 'owner';
        },

        adminMissingDataNotifications() {
            const fields = [
                { type: 'difficulty', label: 'Difficulty' },
                { type: 'enjoyment', label: 'Enjoyment' },
                { type: 'id', label: 'ID' },
                { type: 'video', label: 'Video submission' },
                { type: 'publisher', label: 'Publisher' },
                { type: 'minimum-percent', label: 'Minimum percent' },
            ];

            return fields.map(item => ({
                ...item,
                count: item.count ?? this.adminLevels.filter(level => {
                    if (item.type === 'minimum-percent') {
                        const rank = Number(level.spreadsheet_rank);
                        if (!Number.isFinite(rank) || rank < 1 || rank > 75) return false;
                    }
                    return this.isBulkUpdateFieldMissing(level, item.type);
                }).length,
            })).filter(item => item.count > 0);
        },

        adminMissingDataTotal() {
            return this.adminMissingDataNotifications.reduce((total, item) => total + item.count, 0);
        },

        sortedBulkUpdateLevels() {
            let levels = [...this.adminContextLevels];
            if (this.bulkUpdateType === 'minimum-percent') {
                levels = levels.filter(level => {
                    const rank = Number(level.spreadsheet_rank);
                    return Number.isFinite(rank) && rank >= 1 && rank <= 75;
                });
                levels.sort((a, b) => Number(a.spreadsheet_rank) - Number(b.spreadsheet_rank));
            }
            if (this.bulkUpdateSort !== 'missing-first') return levels;

            // Sort from persisted values only. Draft input must never change row
            // positions while the administrator is typing; saved data refreshes
            // the order after saveBulkUpdate updates the level objects.
            return levels
                .map((level, index) => ({ level, index }))
                .sort((a, b) => {
                    const missingDifference =
                        Number(this.isBulkUpdateFieldMissing(b.level, this.bulkUpdateType)) -
                        Number(this.isBulkUpdateFieldMissing(a.level, this.bulkUpdateType));
                    return missingDifference || a.index - b.index;
                })
                .map(item => item.level);
        },

        filteredBulkUpdateLevels() {
            const query = this.bulkUpdateSearch.trim().toLowerCase();
            if (!query) return this.sortedBulkUpdateLevels;
            return this.sortedBulkUpdateLevels.filter(level =>
                [level.name, level.author].some(value => String(value || '').toLowerCase().includes(query))
            );
        },

        adminContextLevelIds() {
            const ids = new Set(this.adminListEntries.filter(entry => entry.list_key === 'main').map(entry => entry.level_id));
            if (this.adminListContext === 'rated_plus') this.ratedPlusExtras.forEach(entry => ids.add(entry.level_id));
            return ids;
        },

        adminContextLevels() {
            return this.adminLevels.filter(level => this.adminContextLevelIds.has(level.id));
        },

        filteredAdminDatabaseLevels() {
            const query = this.levelManagementSearch.trim().toLowerCase();
            const levels = [...this.adminLevels];
            if (!query) return levels;
            return levels.filter(level =>
                [level.name, level.author, level.verifier, level.game_id, level.legacy_path]
                    .some(value => String(value || '').toLowerCase().includes(query))
            );
        },

        adminContextSubmissions() {
            return this.adminSubmissions.filter(submission => this.adminContextLevelIds.has(submission.level_id));
        },

        adminContextLevelSubmissions() {
            return this.adminListContext === 'rated_plus'
                ? this.adminLevelSubmissions.filter(submission => submission.list_key === 'rated_plus')
                : this.adminLevelSubmissions.filter(submission => !submission.list_key || submission.list_key === 'main');
        },

        adminStats() {
            return {
                players: this.adminPlayers.length,
                levels: this.adminLevels.length,
                submissions: this.adminSubmissions.length,
                pendingLevelSubmissions: this.adminLevelSubmissions.filter(item => item.status === 'pending').length,
                pending: this.adminSubmissions.filter(
                    item => item.status === 'pending'
                ).length,
                approved: this.adminSubmissions.filter(
                    item => item.status === 'approved'
                ).length,
                rejected: this.adminSubmissions.filter(
                    item => item.status === 'rejected'
                ).length,
                records: this.adminRecords.length,
            };
        },

        pendingSubmissions() {
            return this.adminSubmissions.filter(
                item => item.status === 'pending'
            );
        },

        filteredAdminSubmissions() {
            const source = this.adminContextSubmissions;
            const filtered = this.adminSubmissionFilter === 'all'
                ? source
                : source.filter(item => item.status === this.adminSubmissionFilter);

            return [...filtered].sort((a, b) => {
                const timeA = new Date(this.getSubmissionInteractionDate(a) || 0).getTime();
                const timeB = new Date(this.getSubmissionInteractionDate(b) || 0).getTime();
                return this.adminSubmissionSort === 'oldest' ? timeA - timeB : timeB - timeA;
            });
        },

        filteredAdminLevelSubmissions() {
            const source = this.adminContextLevelSubmissions;
            const filtered = this.adminLevelSubmissionFilter === 'all'
                ? source
                : source.filter(item => item.status === this.adminLevelSubmissionFilter);

            return [...filtered].sort((a, b) => {
                const timeA = new Date(this.getSubmissionInteractionDate(a) || 0).getTime();
                const timeB = new Date(this.getSubmissionInteractionDate(b) || 0).getTime();
                return this.adminLevelSubmissionSort === 'oldest' ? timeA - timeB : timeB - timeA;
            });
        },

        filteredSubmissions() {
            if (this.submissionFilter === 'all') return this.submissions;
            return this.submissions.filter(item => item.status === this.submissionFilter);
        },

        previewUsername() {
            if (this.editingProfile) {
                return this.editUsername.trim() || 'Username';
            }

            return this.profile?.username || 'Username';
        },

        previewBio() {
            if (this.editingProfile) {
                return this.editBio.trim();
            }

            return this.profile?.bio || '';
        },

        usernameCooldown() {
            const changedAt = this.profile?.username_changed_at;

            if (!changedAt) return 0;

            const elapsed = Date.now() - new Date(changedAt).getTime();
            const remaining = 7 * 24 * 60 * 60 * 1000 - elapsed;

            return Math.max(0, remaining);
        },

        canChangeUsername() {
            return this.usernameCooldown === 0;
        },

        usernameCooldownText() {
            if (this.canChangeUsername) {
                return 'You can change your username.';
            }

            const days = Math.floor(
                this.usernameCooldown / (24 * 60 * 60 * 1000)
            );

            const hours = Math.floor(
                (this.usernameCooldown % (24 * 60 * 60 * 1000)) /
                (60 * 60 * 1000)
            );

            if (days > 0) {
                return `You can change your username again in ${days} day${days === 1 ? '' : 's'} and ${hours} hour${hours === 1 ? '' : 's'}.`;
            }

            return `You can change your username again in ${hours} hour${hours === 1 ? '' : 's'}.`;
        },

        registrationDate() {
            if (!this.profile?.created_at) return 'Not available';

            return new Date(this.profile.created_at).toLocaleDateString(
                'en-AU',
                {
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                }
            );
        },

        avatarUrl() {
            return this.profile?.avatar_url || '';
        },

        bannerUrl() {
            return this.bannerPreview || this.profile?.banner_url || '';
        },
    },

    watch: {
        profile: {
            immediate: true,
            handler(profile) {
                this.loadCompletedHighlightSettings();
                if (!profile) return;

                this.editUsername = profile.username || '';
                this.editBio = profile.bio || '';
                this.editCountryCode = profile.country_code || '';

                if (['admin', 'owner'].includes(profile.role?.toLowerCase())) {
                    this.loadAdminData();
                } else {
                    this.clearAdminData();
                }
            },
        },

        'store.user': {
            immediate: true,
            handler(user) {
                if (user) {
                    this.loadPlayerStats(user.id);
                    this.loadSubmissions(user.id);
                } else {
                    this.stats = {
                        records: 0,
                        verifications: 0,
                        firstVictories: 0,
                        hardest: null,
                    };

                    this.submissions = [];
                    this.levelSubmissions = [];
                    this.clearAdminData();

                    this.statsLoading = false;
                    this.submissionsLoading = false;
                }
            },
        },
    },

    beforeUnmount() {
        if (this.bannerPreview) {
            URL.revokeObjectURL(this.bannerPreview);
        }
    },

    methods: {
        normalizeDifficulty,
        countryFlagEmoji,
        countryDisplayName,
        loadCompletedHighlightSettings() {
            let saved = {};
            try {
                saved = JSON.parse(localStorage.getItem('gvdl-completed-highlight-settings') || '{}');
            } catch {
                saved = {};
            }
            this.completedHighlightEnabled = saved.enabled !== false;
            this.completedHighlightColor = /^#[0-9a-f]{6}$/i.test(saved.color || '') ? saved.color : '#438FC5';
        },
        saveCompletedHighlightSettings() {
            const settings = {
                enabled: this.completedHighlightEnabled,
                color: /^#[0-9a-f]{6}$/i.test(this.completedHighlightColor) ? this.completedHighlightColor : '#438FC5',
            };
            localStorage.setItem('gvdl-completed-highlight-settings', JSON.stringify(settings));
            window.dispatchEvent(new CustomEvent('gvdl-completed-highlight-change', { detail: settings }));
            this.showMessage('Completed level highlight settings saved.', 'success');
        },
        setSection(section) {
            if (section === 'admin' && !this.isAdmin) return;

            this.activeSection = section;
            this.message = '';
            this.messageType = '';

            if (section !== 'admin') {
                this.editingProfile = false;
            }

            if (section === 'admin') {
                this.loadAdminData();
            }
            if (section === 'following') {
                this.loadFollowingPlayers();
            }
        },

        async loadFollowingPlayers() {
            if (!this.store.user) return;
            this.followingLoading = true;
            this.followingError = '';
            const { data, error } = await supabase
                .from('player_follows')
                .select('followed_player_id, created_at, leaderboard_players!player_follows_followed_player_id_fkey(id, username, account_id)')
                .eq('follower_id', this.store.user.id)
                .order('created_at', { ascending: false });
            if (error) {
                console.error('Failed to load followed players:', error);
                this.followingError = 'Your following list could not be loaded.';
                this.followingPlayers = [];
                this.followingLoading = false;
                return;
            }
            const rows = data || [];
            const accountIds = rows.map(row => row.leaderboard_players?.account_id).filter(Boolean);
            let profiles = [];
            if (accountIds.length) {
                const result = await supabase
                    .from('profiles')
                    .select('id, avatar_url')
                    .in('id', accountIds);
                if (result.error) console.error('Failed to load followed player avatars:', result.error);
                profiles = result.data || [];
            }
            const profileById = new Map(profiles.map(item => [item.id, item]));
            this.followingPlayers = rows
                .filter(row => row.leaderboard_players)
                .map(row => {
                    const identity = row.leaderboard_players;
                    const profile = identity.account_id ? profileById.get(identity.account_id) : null;
                    return {
                        playerId: identity.id,
                        username: identity.username,
                        avatarUrl: profile?.avatar_url || '',
                        leaderboardUsername: identity.username,
                        route: '/player/' + encodeURIComponent(identity.username),
                    };
                });
            this.followingLoading = false;
        },

        async unfollowPlayer(player) {
            if (!this.store.user || !player?.playerId) return;
            const { error } = await supabase
                .from('player_follows')
                .delete()
                .eq('follower_id', this.store.user.id)
                .eq('followed_player_id', player.playerId);
            if (error) {
                console.error('Failed to unfollow player:', error);
                this.followingError = 'That player could not be unfollowed. Please try again.';
                return;
            }
            await this.loadFollowingPlayers();
        },

        setAdminTab(tab) {
            const allowedTabs = [
                'overview',
                'submissions',
                'level-submissions',
                'levels',
                'bulk-update',
                'players',
                'admins',
                'logs',
                'notifications',
            ];

            if (!allowedTabs.includes(tab)) return;
            if (tab === 'admins' && !this.isOwner) return;

            this.activeAdminTab = tab;
        },

        bulkUpdateField() {
            return ({
                difficulty: 'difficulty',
                enjoyment: 'enjoyment',
                id: 'game_id',
                video: 'verification_url',
                publisher: 'author',
                'minimum-percent': 'percent_to_qualify',
            })[this.bulkUpdateType] || 'difficulty';
        },

        bulkUpdateValue(level) {
            const field = this.bulkUpdateField();
            const draft = this.bulkUpdateDrafts[level.id];
            return draft !== undefined ? draft : (level[field] ?? '');
        },

        isBulkUpdateFieldMissing(level, type) {
            const fields = {
                difficulty: 'difficulty',
                enjoyment: 'enjoyment',
                id: 'game_id',
                video: 'verification_url',
                publisher: 'author',
                'minimum-percent': 'percent_to_qualify',
            };
            const value = level?.[fields[type]];
            if (value === null || value === undefined) return true;

            const normalized = String(value).trim().toLowerCase();
            if (type === 'minimum-percent') {
                if (normalized === '' || normalized === 'unknown') return true;
                return Number(normalized) === 100;
            }
            return normalized === '' || normalized === '0' || normalized === 'unknown';
        },

        isBulkUpdateMissing(level) {
            const value = this.bulkUpdateValue(level);
            if (value === null || value === undefined) return true;

             const normalized = String(value).trim().toLowerCase();
            if (this.bulkUpdateType === 'minimum-percent') {
                if (normalized === '' || normalized === 'unknown') return true;
                return Number(normalized) === 100 && !this.bulkUpdate100Overrides[level.id];
            }
            return normalized === '' || normalized === '0' || normalized === 'unknown';
        },

        toggleBulkUpdate100Override(level) {
            this.bulkUpdate100Overrides = {
                ...this.bulkUpdate100Overrides,
                [level.id]: !this.bulkUpdate100Overrides[level.id],
            };
        },

        isBulkUpdateDirty(level) {
            if (!Object.prototype.hasOwnProperty.call(this.bulkUpdateDrafts, level.id)) return false;
            const field = this.bulkUpdateField();
             return String(this.bulkUpdateDrafts[level.id] ?? '').trim() !== String(level[field] ?? '').trim();
        },

        isBulkUpdateSaved(level) {
            return !this.isBulkUpdateMissing(level) && !this.isBulkUpdateDirty(level);
        },

        setBulkUpdateType(type) {
            const allowed = ['difficulty', 'enjoyment', 'id', 'video', 'publisher', 'minimum-percent'];
            if (!allowed.includes(type)) return;
            this.bulkUpdateType = type;
            this.bulkUpdateSearch = '';
            this.bulkUpdateDrafts = {};
            this.bulkUpdate100Overrides = {};
            this.bulkUpdateMessage = '';
            this.bulkUpdateError = '';
        },

        async saveBulkUpdate() {
            if (!this.isAdmin || !this.store.user || this.bulkUpdateSaving) return;
            const field = this.bulkUpdateField();
            const changes = this.adminContextLevels
                .filter(level => Object.prototype.hasOwnProperty.call(this.bulkUpdateDrafts, level.id))
                .filter(level => this.isBulkUpdateDirty(level));

            if (!changes.length) {
                this.bulkUpdateMessage = 'There are no changes to save.';
                this.bulkUpdateError = '';
                return;
            }

            this.bulkUpdateSaving = true;
            this.bulkUpdateMessage = '';
            this.bulkUpdateError = '';
            const failures = [];

            try {
                for (const level of changes) {
                    let value = String(this.bulkUpdateDrafts[level.id] ?? '').trim();
                    if (this.bulkUpdateType === 'difficulty') {
                        value = normalizeDifficulty(value);
                    } else if (this.bulkUpdateType === 'minimum-percent') {
                        value = value === '' ? null : Number(value);
                        if (value !== null && (!Number.isFinite(value) || value < 0 || value > 100)) {
                            failures.push(level.name + ': minimum percent must be between 0 and 100.');
                            continue;
                        }
                        if (value === 100 && !this.bulkUpdate100Overrides[level.id]) {
                            failures.push(level.name + ': use the 100% override button to allow this value.');
                            continue;
                        }
                    }
                    const { error } = await supabase
                        .from('levels')
                        .update({ [field]: value === '' || value === null ? null : value })
                        .eq('id', level.id);
                    if (error) failures.push(level.name + ': ' + error.message);
                    else level[field] = value || null;
                }

                if (failures.length) {
                    this.bulkUpdateError = 'Some updates could not be saved: ' + failures.join(' | ');
                } else {
                    this.bulkUpdateMessage = changes.length + ' level' + (changes.length === 1 ? '' : 's') + ' updated successfully.';
                    this.bulkUpdateDrafts = {};
                    this.bulkUpdate100Overrides = {};
                }
            } catch (error) {
                this.bulkUpdateError = error.message || 'Bulk update failed.';
            } finally {
                this.bulkUpdateSaving = false;
            }
        },

        hasMainListPlacement(level) {
            return this.adminListEntries.some(
                entry => entry.level_id === level?.id && entry.list_key === 'main'
            );
        },

        getMainListPosition(level) {
            const entry = this.adminListEntries.find(
                item => item.level_id === level?.id && item.list_key === 'main'
            );
            return entry?.position ?? null;
        },

        clearAdminData() {
            this.adminSubmissions = [];
            this.adminLevelSubmissions = [];
            this.adminLevels = [];
            this.adminPlayers = [];
            this.adminLogs = [];
            this.adminRecords = [];
            this.adminListEntries = [];
            this.levelEditorOpen = false;
            this.levelEditorDraft = null;
            this.levelEditorRecords = [];
            this.levelEditorRecordsLoading = false;
            this.levelPositionDrafts = {};
            this.adminError = '';
            this.adminLoading = false;

            if (this.activeSection === 'admin') {
                this.activeSection = 'profile';
            }
        },

        async sendAdminNotification() {
            if (!this.isAdmin || this.adminNotificationSending) return;
            this.adminNotificationSending = true;
            this.adminActionMessage = '';
            this.adminActionMessageType = '';
            try {
                const { data, error } = await supabase.rpc('publish_global_notification', {
                    p_title: this.adminNotificationTitle,
                    p_message: this.adminNotificationMessage,
                    p_level_id: this.adminNotificationLevelId || null,
                });
                if (error) throw error;
                this.adminActionMessage = `Global notification sent to ${data ?? 'all'} registered players.`;
                this.adminActionMessageType = 'success';
                this.adminNotificationTitle = '';
                this.adminNotificationMessage = '';
                this.adminNotificationLevelId = '';
            } catch (error) {
                console.error('Failed to publish global notification:', error);
                this.adminActionMessage = error.message || 'The global notification could not be sent.';
                this.adminActionMessageType = 'error';
            } finally {
                this.adminNotificationSending = false;
            }
        },

        async loadAdminData() {
            if (!this.isAdmin || !this.store.user) return;

            this.adminLoading = true;
            this.adminError = '';

            const [
                submissionsResult,
                levelsResult,
                playersResult,
                restrictionsResult,
                logsResult,
                recordsResult,
                listEntriesResult,
                levelSubmissionsResult,
                ratedPlusExtrasResult,
            ] = await Promise.all([
                supabase
                    .from('record_submissions')
                    .select('id, submitted_by, level_id, percentage, video_url, status, moderator_note, submitted_at, reviewed_at')
                    .order('submitted_at', { ascending: false }),

                supabase
                    .from('levels')
                    .select('id, legacy_path, name, author, creators, verifier, game_id, verification_url, showcase_url, percent_to_qualify, first_victor_name, spreadsheet_rank, difficulty, enjoyment, points_reward, created_at')
                    .order('spreadsheet_rank', { ascending: true, nullsFirst: false }),

                supabase
                    .from('profiles')
                    .select('id, username, role, created_at')
                    .order('username', { ascending: true }),

                supabase
                    .from('account_restrictions')
                    .select('user_id, status, expires_at, reason, updated_at'),

                supabase
                    .from('moderation_logs')
                    .select('action, target_type, target_id, details, created_at')
                    .order('created_at', { ascending: false })
                    .limit(30),

                supabase
                    .from('player_records')
                    .select('id, level_id, player_id, player_name, percentage, video_url, is_first_victor, source, achieved_at')
                    .order('created_at', { ascending: true }),

                supabase
                    .from('level_list_entries')
                    .select('id, level_id, list_key, position')
                    .order('list_key', { ascending: true })
                    .order('position', { ascending: true }),

                supabase
                    .from('level_submissions')
                    .select('*')
                    .order('submitted_at', { ascending: false }),

                supabase
                    .from('rated_plus_extra_entries')
                    .select('id, level_id, after_main_position, sort_order')
                    .order('after_main_position', { ascending: true })
                    .order('sort_order', { ascending: true }),

            ]);

            const errors = [
                submissionsResult.error,
                levelsResult.error,
                playersResult.error,
                restrictionsResult.error,
                logsResult.error,
                recordsResult.error,
                listEntriesResult.error,
                levelSubmissionsResult.error,
                ratedPlusExtrasResult.error,
            ].filter(Boolean);

            this.adminSubmissions = (submissionsResult.data || []).map(submission => ({
                ...submission,
                reviewNote: '',
            }));
            this.adminLevelSubmissions = (levelSubmissionsResult.data || []).map(submission => ({
                ...submission,
                reviewPosition: submission.suggested_position,
                reviewDifficulty: normalizeDifficulty(submission.recommended_difficulty),
                reviewEnjoyment: submission.recommended_enjoyment,
            }));

            this.adminLevels = (levelsResult.data || []).sort((a, b) => {
                const rankA = a.spreadsheet_rank ?? Infinity;
                const rankB = b.spreadsheet_rank ?? Infinity;

                return rankA - rankB;
            });

            this.levelPositionDrafts = {};

            const mainListPositions = new Map(
                (listEntriesResult.data || [])
                    .filter(entry => entry.list_key === 'main')
                    .map(entry => [entry.level_id, Number(entry.position)])
            );

            this.adminLevels.forEach(level => {
                const position = mainListPositions.get(level.id);
                if (position != null) {
                    this.levelPositionDrafts[level.id] = position;
                }
            });

            const restrictionsByUser = new Map((restrictionsResult.data || []).map(item => [item.user_id, item]));
            this.adminPlayers = (playersResult.data || []).map(player => ({
                ...player,
                restriction: (() => { const item = restrictionsByUser.get(player.id); return item && (item.status === 'banned' || new Date(item.expires_at).getTime() > Date.now()) ? item : null; })(),
                moderationReason: restrictionsByUser.get(player.id)?.reason || '',
                suspensionDays: 7,
                roleDraft: player.role === 'owner' ? 'owner' : (player.role || 'player'),
            }));
            this.adminLogs = logsResult.data || [];
            this.adminRecords = recordsResult.data || [];
            this.adminListEntries = listEntriesResult.data || [];
            this.ratedPlusExtras = ratedPlusExtrasResult.data || [];

            if (errors.length) {
                console.error('Some Admin Panel data could not be loaded:', errors);

                this.adminError =
                    'Some dashboard information could not be loaded. Check your Supabase permissions and browser console.';
            }

            this.adminLoading = false;
        },

        createEmptyLevelDraft() {
            return {
                id: null,
                name: '',
                author: '',
                creators: [],
                verifier: '',
                game_id: '',
                legacy_path: '',
                verification_url: '',
                showcase_url: '',
                percent_to_qualify: 100,
                difficulty: '',
                enjoyment: '',
                points_reward: 0,
                // Main List membership is optional. Rated+ placement is managed separately.
                listKeys: ['main'],
                listPositions: {},
                ratedPlusPosition: Math.max(1, this.adminListEntries.length + this.ratedPlusExtras.length + 1),
            };
        },

        async openLevelEditor(level = null) {
            const draft = this.createEmptyLevelDraft();

            if (level) {
                const memberships = this.adminListEntries.filter(
                    entry => entry.level_id === level.id
                );

                draft.id = level.id;
                draft.name = level.name || '';
                draft.author = level.author || '';
                // Preserve legacy database fields without exposing them as editor controls.
                draft.creators = Array.isArray(level.creators) ? level.creators : [];
                draft.ratedPlusPosition = this.getRatedPlusPositionForLevel(level.id) || 1;
                draft.verifier = level.verifier || '';
                draft.game_id = level.game_id || '';
                draft.legacy_path = level.legacy_path || '';
                draft.verification_url = level.verification_url || '';
                draft.showcase_url = level.showcase_url || '';
                draft.percent_to_qualify = Number(level.percent_to_qualify ?? 100);
                draft.difficulty = normalizeDifficulty(level.difficulty);
                draft.enjoyment = level.enjoyment || '';
                draft.points_reward = Number(level.points_reward ?? 0);
                draft.listKeys = memberships.some(entry => entry.list_key === 'main') ? ['main'] : [];
                memberships.forEach(entry => {
                    draft.listPositions[entry.list_key] = Number(entry.position);
                });
            }

            this.levelEditorDraft = draft;
            this.levelEditorRecords = [];
            this.levelEditorError = '';
            this.levelEditorMessage = '';
            this.levelEditorOpen = true;
            this.levelEditorRecordsLoading = !!level;

            if (!level) return;

            try {
                const { data, error } = await supabase
                    .from('player_records')
                    .select('id, level_id, player_id, player_name, percentage, video_url, is_first_victor, source, achieved_at, created_at')
                    .eq('level_id', level.id)
                    .order('created_at', { ascending: true });

                if (!this.levelEditorOpen || this.levelEditorDraft?.id !== level.id) return;
                if (error) throw error;

                const records = data || [];
                this.levelEditorRecords = records.map(record => {
                    return {
                        id: record.id,
                        player_name: record.player_name || '',
                        percentage: Number(record.percentage),
                        // Keep existing metadata intact even though it is not editable in the panel.
                        video_url: record.video_url || '',
                        is_first_victor: !!record.is_first_victor,
                        achieved_at: record.achieved_at || null,
                        source: record.source || 'submission',
                    };
                });

                this.adminRecords = [
                    ...this.adminRecords.filter(record => record.level_id !== level.id),
                    ...records,
                ];
            } catch (error) {
                console.error('Could not load level records:', error);
                if (this.levelEditorOpen && this.levelEditorDraft?.id === level.id) {
                    this.levelEditorError = error.message || 'Could not load this level’s player records.';
                }
            } finally {
                if (this.levelEditorOpen && this.levelEditorDraft?.id === level.id) {
                    this.levelEditorRecordsLoading = false;
                }
            }
        },

        closeLevelEditor() {
            if (this.levelEditorSaving || this.levelDeleting) return;
            this.levelEditorOpen = false;
            this.levelEditorDraft = null;
            this.levelEditorRecords = [];
            this.levelEditorRecordsLoading = false;
            this.levelEditorError = '';
            this.levelEditorMessage = '';
        },

        addLevelEditorRecord() {
            this.levelEditorRecords.push({
                id: null,
                player_name: '',
                percentage: 100,
                video_url: '',
                is_first_victor: false,
                achieved_at: '',
                source: 'submission',
            });
        },

        removeLevelEditorRecord(index) {
            this.levelEditorRecords.splice(index, 1);
        },

        setFirstVictorRecord(index, checked) {
            if (checked) {
                this.levelEditorRecords.forEach((record, recordIndex) => {
                    record.is_first_victor = recordIndex === index;
                });
                return;
            }

            if (this.levelEditorRecords[index]) {
                this.levelEditorRecords[index].is_first_victor = false;
            }
        },

        getRatedPlusPositionForMainPosition(position) {
            const mainPosition = Number(position);
            if (!Number.isInteger(mainPosition) || mainPosition < 1) return '';
            const extrasBefore = this.ratedPlusExtras.filter(entry =>
                Number(entry.after_main_position) < mainPosition
            ).length;
            return mainPosition + extrasBefore;
        },

        getRatedPlusPositionForLevel(levelId) {
            const main = [...this.adminListEntries]
                .filter(entry => entry.list_key === 'main')
                .sort((a, b) => Number(a.position) - Number(b.position));
            const extras = [...this.ratedPlusExtras]
                .sort((a, b) => Number(a.after_main_position) - Number(b.after_main_position) || Number(a.sort_order) - Number(b.sort_order));
            const sequence = [];
            for (let anchor = 0; anchor <= main.length; anchor++) {
                extras.filter(entry => Number(entry.after_main_position) === anchor)
                    .forEach(entry => sequence.push(entry.level_id));
                if (anchor < main.length) sequence.push(main[anchor].level_id);
            }
            const index = sequence.indexOf(levelId);
            return index < 0 ? null : index + 1;
        },

        async syncRatedPlusPlacement(levelId, requestedPosition, removeExtra = false) {
            const existing = this.ratedPlusExtras.find(entry => entry.level_id === levelId);
            if (removeExtra) {
                if (existing) {
                    const { error } = await supabase.from('rated_plus_extra_entries').delete().eq('id', existing.id);
                    if (error) throw error;
                }
                return;
            }

            const main = [...this.adminListEntries]
                .filter(entry => entry.list_key === 'main')
                .sort((a, b) => Number(a.position) - Number(b.position));
            const otherExtras = [...this.ratedPlusExtras]
                .filter(entry => entry.level_id !== levelId)
                .sort((a, b) => Number(a.after_main_position) - Number(b.after_main_position) || Number(a.sort_order) - Number(b.sort_order));

            const sequence = [];
            for (let anchor = 0; anchor <= main.length; anchor++) {
                otherExtras.filter(entry => Number(entry.after_main_position) === anchor)
                    .forEach(entry => sequence.push({ kind: 'extra', entry }));
                if (anchor < main.length) sequence.push({ kind: 'main', entry: main[anchor] });
            }

            const insertAt = Math.max(0, Math.min(sequence.length, Number(requestedPosition) - 1));
            sequence.splice(insertAt, 0, { kind: 'current' });

            let anchor = 0;
            for (const item of sequence.slice(0, insertAt)) {
                if (item.kind === 'main') anchor++;
            }

            let savedExtra = existing;
            const temporaryOrder = Math.max(10000, ...otherExtras.map(entry => Number(entry.sort_order) || 0)) + 10000;
            if (existing) {
                // Move the row out of any potentially conflicting anchor/sort slot
                // before the ordered positions are written back in one pass.
                const { data, error } = await supabase.from('rated_plus_extra_entries')
                    .update({ after_main_position: main.length + 10000, sort_order: temporaryOrder })
                    .eq('id', existing.id)
                    .select('id, level_id, after_main_position, sort_order')
                    .single();
                if (error) throw error;
                savedExtra = data;
            } else {
                const { data, error } = await supabase.from('rated_plus_extra_entries')
                    .insert({ level_id: levelId, after_main_position: anchor, sort_order: temporaryOrder })
                    .select('id, level_id, after_main_position, sort_order')
                    .single();
                if (error) throw error;
                savedExtra = data;
            }

            const orderedExtras = [];
            let mainBefore = 0;
            for (const item of sequence) {
                if (item.kind === 'main') {
                    mainBefore++;
                } else if (item.kind === 'extra') {
                    orderedExtras.push({ ...item.entry, after_main_position: mainBefore });
                } else {
                    orderedExtras.push({ ...savedExtra, after_main_position: mainBefore });
                }
            }
            await this.persistRatedPlusOrder(orderedExtras);
        },

        async saveLevelEditor() {
            if (!this.isAdmin || !this.store.user || !this.levelEditorDraft) return;
            if (this.levelEditorSaving || this.levelEditorRecordsLoading) return;

            const draft = this.levelEditorDraft;
            const name = String(draft.name || '').trim();
            const listKeys = [...new Set(draft.listKeys || [])];

            if (!name) {
                this.levelEditorError = 'A level name is required.';
                return;
            }

            const isLegacy = !!String(draft.legacy_path || '').trim();
            if (!isLegacy && (!Number.isInteger(Number(draft.ratedPlusPosition)) || Number(draft.ratedPlusPosition) < 1)) {
                this.levelEditorError = 'A valid Rated+ position is required for every non-legacy level.';
                return;
            }
            if (listKeys.includes('main') && (!Number.isInteger(Number(draft.listPositions?.main)) || Number(draft.listPositions.main) < 1)) {
                this.levelEditorError = 'A valid Main List position is required when Main List is enabled.';
                return;
            }

            const records = this.levelEditorRecords.map(record => ({
                id: record.id || null,
                player_name: String(record.player_name || '').trim(),
                percentage: Number(record.percentage),
                video_url: String(record.video_url || '').trim() || null,
                is_first_victor: !!record.is_first_victor,
                achieved_at: record.achieved_at
                    ? new Date(record.achieved_at).toISOString()
                    : null,
                source: record.source === 'legacy_import' ? 'legacy_import' : 'submission',
            }));

            if (records.some(record => !record.player_name || !Number.isFinite(record.percentage) || record.percentage <= 0 || record.percentage > 100)) {
                this.levelEditorError = 'Every record needs a player name and a percentage greater than 0 and no higher than 100.';
                return;
            }

            if (records.filter(record => record.is_first_victor).length > 1) {
                this.levelEditorError = 'A level can only have one first victor.';
                return;
            }

            const firstVictor = records.find(record => record.is_first_victor);
            const listPositions = {};

            for (const key of listKeys) {
                const existingCount = this.adminListEntries.filter(
                    entry => entry.list_key === key && entry.level_id !== draft.id
                ).length;
                const requested = Number(draft.listPositions?.[key]);
                listPositions[key] = Number.isInteger(requested) && requested >= 1
                    ? requested
                    : existingCount + 1;
            }

            this.levelEditorSaving = true;
            this.levelEditorError = '';
            this.levelEditorMessage = '';

            try {
                const { data: savedLevelId, error: saveError } = await supabase.rpc(
                    'admin_save_complete_level',
                    {
                        p_level_id: draft.id || null,
                        p_name: name,
                        p_author: String(draft.author || '').trim() || null,
                        p_creators: Array.isArray(draft.creators) ? draft.creators : [],
                        p_verifier: String(draft.verifier || '').trim() || null,
                        p_game_id: String(draft.game_id || '').trim() || null,
                        p_legacy_path: String(draft.legacy_path || '').trim() || null,
                        p_verification_url: String(draft.verification_url || '').trim() || null,
                        p_showcase_url: String(draft.showcase_url || '').trim() || null,
                        p_percent_to_qualify: Number(draft.percent_to_qualify || 100),
                        p_password: null,
                        p_first_victor_name: firstVictor?.player_name || null,
                        p_difficulty: String(draft.difficulty || '').trim() || null,
                        p_enjoyment: String(draft.enjoyment || '').trim() || null,
                        p_points_reward: Number(draft.points_reward || 0),
                        p_list_keys: listKeys,
                        p_list_positions: listPositions,
                        p_records: records,
                    }
                );

                if (saveError) throw saveError;
                if (!savedLevelId) throw new Error('The database did not return the saved level ID.');

                await this.loadAdminData();
                await this.syncRatedPlusPlacement(
                    savedLevelId,
                    isLegacy || !listKeys.includes('main') ? Number(draft.ratedPlusPosition) : null,
                    isLegacy || listKeys.includes('main')
                );
                await this.loadAdminData();
                this.levelEditorOpen = false;
                this.levelEditorDraft = null;
                this.levelEditorRecords = [];
                this.showImportMessage(
                    `${name} was ${draft.id ? 'updated' : 'created'} successfully.`,
                    'success'
                );
            } catch (error) {
                console.error('Level save failed:', error);
                this.levelEditorError = error.message || 'Could not save this level.';
            } finally {
                this.levelEditorSaving = false;
            }
        },

        async deleteLevel(level) {
            if (!this.isAdmin || !level?.id || this.levelDeleting || this.levelEditorSaving) return;
            if (!window.confirm(`Delete "${level.name}" and all of its records and list placements? This cannot be undone.`)) return;

            this.levelDeleting = true;
            this.levelEditorError = '';

            try {
                const { error } = await supabase.rpc('admin_delete_level', {
                    p_level_id: level.id,
                });
                if (error) throw error;

                // Confirm the database row is actually gone before refreshing the UI.
                const { data: remainingLevel, error: verifyError } = await supabase
                    .from('levels')
                    .select('id')
                    .eq('id', level.id)
                    .maybeSingle();

                if (verifyError) throw verifyError;
                if (remainingLevel) {
                    throw new Error('The database did not confirm that this level was deleted. Refresh and try again.');
                }

                await this.loadAdminData();
                this.levelDeleting = false;
                this.closeLevelEditor();
                this.showImportMessage(`${level.name} was deleted and the affected lists were refreshed.`, 'success');
            } catch (error) {
                console.error('Level deletion failed:', error);
                this.levelEditorError = error.message || 'Could not delete this level.';
            } finally {
                this.levelDeleting = false;
            }
        },

        async addRatedPlusEntry() {
            if (!this.isAdmin || !this.store.user || this.ratedPlusSaving || !this.ratedPlusAddLevelId) return;
            const level = this.adminLevels.find(item => item.id === this.ratedPlusAddLevelId);
            if (!level) return;
            const mainCount = this.adminListEntries.filter(entry => entry.list_key === 'main').length;
            const anchor = Math.max(0, Math.min(mainCount, Number(this.ratedPlusAddAnchor) || 0));
            const sortOrder = this.ratedPlusExtras
                .filter(entry => Number(entry.after_main_position) === anchor)
                .reduce((max, entry) => Math.max(max, Number(entry.sort_order) || 0), 0) + 1;

            this.ratedPlusSaving = true;
            this.importMessage = '';
            this.importMessageType = '';
            try {
                const { error } = await supabase.from('rated_plus_extra_entries').insert({
                    level_id: level.id,
                    after_main_position: anchor,
                    sort_order: sortOrder,
                });
                if (error) throw error;
                this.ratedPlusAddLevelId = '';
                await this.loadAdminData();
                this.showImportMessage(`${level.name} added to Rated+.`, 'success');
            } catch (error) {
                console.error('Could not add Rated+ entry:', error);
                this.showImportMessage(error.message || 'Could not add this level to Rated+.', 'error');
            } finally {
                this.ratedPlusSaving = false;
            }
        },

        async persistRatedPlusOrder(orderedEntries) {
            const maxOrder = Math.max(0, ...orderedEntries.map(entry => Number(entry.sort_order) || 0));
            let temporaryOrder = maxOrder + 10000;
            for (const entry of orderedEntries) {
                const { error } = await supabase.from('rated_plus_extra_entries').update({ sort_order: temporaryOrder++ }).eq('id', entry.id);
                if (error) throw error;
            }
            const groups = new Map();
            for (const entry of orderedEntries) {
                const anchor = Number(entry.after_main_position) || 0;
                if (!groups.has(anchor)) groups.set(anchor, []);
                groups.get(anchor).push(entry);
            }
            for (const [anchor, entries] of groups) {
                for (let index = 0; index < entries.length; index++) {
                    const { error } = await supabase.from('rated_plus_extra_entries').update({ after_main_position: anchor, sort_order: index + 1 }).eq('id', entries[index].id);
                    if (error) throw error;
                }
            }
        },

        async moveRatedPlusEntry(extra, direction) {
            if (!this.isAdmin || !this.store.user || this.ratedPlusSaving || !extra?.id) return;
            const ordered = [...this.ratedPlusExtras].sort((a, b) => Number(a.after_main_position) - Number(b.after_main_position) || Number(a.sort_order) - Number(b.sort_order));
            const index = ordered.findIndex(entry => entry.id === extra.id);
            const targetIndex = index + Number(direction);
            if (index < 0 || targetIndex < 0 || targetIndex >= ordered.length) return;
            const target = ordered[targetIndex];
            const [moving] = ordered.splice(index, 1);
            moving.after_main_position = Number(target.after_main_position) || 0;
            const insertionIndex = direction < 0 ? targetIndex : targetIndex;
            ordered.splice(insertionIndex, 0, moving);
            this.ratedPlusSaving = true;
            try {
                await this.persistRatedPlusOrder(ordered);
                await this.loadAdminData();
                const level = this.adminLevels.find(item => item.id === extra.level_id);
                this.showImportMessage((level?.name || 'Entry') + ' reordered in Rated+.', 'success');
            } catch (error) {
                console.error('Could not reorder Rated+ entry:', error);
                this.showImportMessage(error.message || 'Could not reorder this Rated+ entry.', 'error');
                await this.loadAdminData();
            } finally { this.ratedPlusSaving = false; }
        },
        async moveRatedPlusEntryToAnchor(extra, anchorValue) {
            if (!this.isAdmin || !this.store.user || this.ratedPlusSaving || !extra?.id) return;
            const mainCount = this.adminListEntries.filter(entry => entry.list_key === 'main').length;
            const anchor = Math.max(0, Math.min(mainCount, Number(anchorValue) || 0));
            const ordered = [...this.ratedPlusExtras].sort((a, b) => Number(a.after_main_position) - Number(b.after_main_position) || Number(a.sort_order) - Number(b.sort_order)).filter(entry => entry.id !== extra.id);
            const destination = ordered.filter(entry => Number(entry.after_main_position) === anchor);
            const last = destination[destination.length - 1];
            const insertAt = last ? ordered.findIndex(entry => entry.id === last.id) + 1 : ordered.findIndex(entry => Number(entry.after_main_position) > anchor);
            ordered.splice(insertAt < 0 ? ordered.length : insertAt, 0, { ...extra, after_main_position: anchor });
            this.ratedPlusSaving = true;
            try {
                await this.persistRatedPlusOrder(ordered);
                await this.loadAdminData();
                this.showImportMessage('Rated+ placement updated.', 'success');
            } catch (error) {
                console.error('Could not reposition Rated+ entry:', error);
                this.showImportMessage(error.message || 'Could not reposition this Rated+ entry.', 'error');
                await this.loadAdminData();
            } finally { this.ratedPlusSaving = false; }
        },
        async removeRatedPlusEntry(extra) {
            if (!this.isAdmin || !this.store.user || this.ratedPlusSaving || !extra?.id) return;
            const level = this.adminLevels.find(item => item.id === extra.level_id);
            this.ratedPlusSaving = true;
            this.importMessage = '';
            this.importMessageType = '';
            try {
                const { error } = await supabase
                    .from('rated_plus_extra_entries')
                    .delete()
                    .eq('id', extra.id);
                if (error) throw error;
                await this.loadAdminData();
                this.showImportMessage(`${level?.name || 'Entry'} removed from Rated+. The level itself was not deleted.`, 'success');
            } catch (error) {
                console.error('Could not remove Rated+ entry:', error);
                this.showImportMessage(error.message || 'Could not remove this Rated+ entry.', 'error');
            } finally {
                this.ratedPlusSaving = false;
            }
        },

        async saveLevelPosition(level) {
            if (!this.isAdmin || !this.store.user || !level?.id) return;
            if (this.savingLevelPosition) return;

            const targetPosition = Number(this.levelPositionDrafts[level.id]);
            const mainListCount = this.adminListEntries.filter(
                entry => entry.list_key === 'main'
            ).length;

            if (!Number.isInteger(targetPosition) || targetPosition < 1 || targetPosition > mainListCount) {
                this.showImportMessage(
                    `Enter a valid Main List position between 1 and ${mainListCount}.`,
                    'error'
                );
                return;
            }

            this.savingLevelPosition = level.id;
            this.importMessage = '';
            this.importMessageType = '';

            try {
                const { error } = await supabase.rpc(
                    'admin_set_level_list_position',
                    {
                        p_level_id: level.id,
                        p_list_key: 'main',
                        p_position: targetPosition,
                    }
                );

                if (error) throw error;

                await this.loadAdminData();
                this.showImportMessage(
                    `${level.name} moved to Main List position #${targetPosition}.`,
                    'success'
                );
            } catch (error) {
                console.error('Level position update failed:', error);
                this.showImportMessage(
                    error.message || 'Could not update the level position.',
                    'error'
                );
                await this.loadAdminData();
            } finally {
                this.savingLevelPosition = null;
            }
        },

        async importMainList() {
            if (!this.isAdmin || !this.store.user) {
                this.showImportMessage(
                    'You must be logged in as an administrator to import levels.',
                    'error'
                );
                return;
            }

            if (this.importingLevels) return;

            this.importingLevels = true;
            this.importProgress = 0;
            this.importMessage = '';
            this.importMessageType = '';

            try {
                this.showImportMessage(
                    'Reading the Main List...',
                    'info'
                );

                const listResponse = await fetch('./data/_list.json', {
                    cache: 'no-store',
                });

                if (!listResponse.ok) {
                    throw new Error(
                        `Could not load data/_list.json. HTTP ${listResponse.status}.`
                    );
                }

                const paths = await listResponse.json();

                if (!Array.isArray(paths)) {
                    throw new Error('The Main List index is not a valid array.');
                }

                if (paths.length !== 150) {
                    throw new Error(
                        `Expected 150 Main List levels, but found ${paths.length}. No data was imported.`
                    );
                }

                this.showImportMessage(
                    'Loading all 150 level files...',
                    'info'
                );

                const levelRows = [];
                const leaderboardNames = new Map();
                const legacyRecordDrafts = [];

                for (let i = 0; i < paths.length; i += 1) {
                    const path = paths[i];

                    if (
                        typeof path !== 'string' ||
                        !/^[a-zA-Z0-9_-]+$/.test(path)
                    ) {
                        throw new Error(
                            `Invalid level path at Main List position ${i + 1}.`
                        );
                    }

                    const response = await fetch(`./data/${path}.json`, {
                        cache: 'no-store',
                    });

                    if (!response.ok) {
                        throw new Error(
                            `Could not load ${path}.json. HTTP ${response.status}. No data was imported.`
                        );
                    }

                    let level;

                    try {
                        level = await response.json();
                    } catch {
                        throw new Error(
                            `The file ${path}.json does not contain valid JSON. No data was imported.`
                        );
                    }

                    if (!level || typeof level !== 'object' || !level.name) {
                        throw new Error(
                            `The file ${path}.json is missing required level information. No data was imported.`
                        );
                    }

                    const percentToQualify =
                        level.percentToQualify == null
                            ? 100
                            : Number(level.percentToQualify);

                    if (
                        !Number.isFinite(percentToQualify) ||
                        percentToQualify <= 0 ||
                        percentToQualify > 100
                    ) {
                        throw new Error(
                            `${level.name} has an invalid qualification percentage. No data was imported.`
                        );
                    }

                    const pointsReward =
                        level.pointsReward == null
                            ? null
                            : Number(level.pointsReward);

                    if (
                        pointsReward !== null &&
                        (!Number.isFinite(pointsReward) || pointsReward < 0)
                    ) {
                        throw new Error(
                            `${level.name} has an invalid points reward. No data was imported.`
                        );
                    }

                    levelRows.push({
                        legacy_path: path,
                        game_id:
                            level.id == null
                                ? null
                                : String(level.id),
                        name: String(level.name),
                        author: level.author || null,
                        creators: Array.isArray(level.creators)
                            ? level.creators
                            : [],
                        verifier: level.verifier || null,
                        verification_url: level.verification || null,
                        showcase_url: level.showcase || null,
                        percent_to_qualify: percentToQualify,
                        first_victor_name: level.firstVictor || null,

                        // The position in _list.json is the canonical rank.
                        spreadsheet_rank: i + 1,

                        difficulty: level.difficulty || null,
                        enjoyment: level.enjoyment || null,
                        points_reward: pointsReward,
                    });

                    const addLeaderboardName = name => {
                        if (typeof name !== 'string') return;

                        const cleanName = name.trim();

                        if (!cleanName) return;

                        const key = cleanName.toLowerCase();

                        if (!leaderboardNames.has(key)) {
                            leaderboardNames.set(key, cleanName);
                        }
                    };

                    addLeaderboardName(level.verifier);
                    addLeaderboardName(level.firstVictor);

                    if (Array.isArray(level.records)) {
                        level.records.forEach(record => {
                            const playerName = typeof record === 'string'
                                ? record.trim()
                                : String(record?.user || '').trim();
                            const percentage = typeof record === 'string'
                                ? 100
                                : Number(record?.percent);

                            if (!playerName) return;
                            addLeaderboardName(playerName);

                            if (Number.isFinite(percentage) && percentage > 0 && percentage <= 100) {
                                legacyRecordDrafts.push({
                                    legacy_path: path,
                                    player_name: playerName,
                                    percentage,
                                    video_url: typeof record === 'object' ? (record.link || null) : null,
                                });
                            }
                        });
                    }

                    this.importProgress = Math.round(
                        ((i + 1) / paths.length) * 30
                    );
                }

                this.showImportMessage(
                    'All 150 files loaded. Checking existing database entries...',
                    'info'
                );

                const { data: existingLevels, error: existingLevelsError } =
                    await supabase
                        .from('levels')
                        .select('id, legacy_path');

                if (existingLevelsError) {
                    throw new Error(
                        `Could not check existing levels: ${existingLevelsError.message}`
                    );
                }

                const existingLevelMap = new Map(
                    (existingLevels || [])
                        .filter(level => level.legacy_path)
                        .map(level => [level.legacy_path, level])
                );

                const levelsToInsert = [];
                const levelsToUpdate = [];

                for (const row of levelRows) {
                    const existing = existingLevelMap.get(row.legacy_path);

                    if (existing) {
                        levelsToUpdate.push({
                            id: existing.id,
                            values: row,
                        });
                    } else {
                        levelsToInsert.push(row);
                    }
                }

                let insertedLevels = 0;
                let updatedLevels = 0;

                if (levelsToInsert.length) {
                    const { data, error } = await supabase
                        .from('levels')
                        .insert(levelsToInsert)
                        .select('id');

                    if (error) {
                        throw new Error(
                            `Could not insert new levels: ${error.message}`
                        );
                    }

                    insertedLevels = data?.length || levelsToInsert.length;
                }

                for (
                    let i = 0;
                    i < levelsToUpdate.length;
                    i += 10
                ) {
                    const batch = levelsToUpdate.slice(i, i + 10);

                    const results = await Promise.all(
                        batch.map(item =>
                            supabase
                                .from('levels')
                                .update(item.values)
                                .eq('id', item.id)
                        )
                    );

                    const failedUpdate = results.find(result => result.error);

                    if (failedUpdate) {
                        throw new Error(
                            `Could not update an existing level: ${failedUpdate.error.message}`
                        );
                    }

                    updatedLevels += batch.length;

                    this.importProgress = 30 + Math.round(
                        (updatedLevels / Math.max(levelsToUpdate.length, 1)) * 35
                    );
                }

                const { data: resolvedLevels, error: resolvedLevelsError } = await supabase
                    .from('levels')
                    .select('id, legacy_path')
                    .in('legacy_path', paths);

                if (resolvedLevelsError) {
                    throw new Error('Levels were imported, but legacy records could not be mapped: ' + resolvedLevelsError.message);
                }

                const levelIdByPath = new Map((resolvedLevels || []).map(level => [level.legacy_path, level.id]));
                const { data: existingRecords, error: existingRecordsError } = await supabase
                    .from('player_records')
                    .select('level_id, player_name, percentage');

                if (existingRecordsError) {
                    throw new Error('Levels were imported, but existing records could not be checked: ' + existingRecordsError.message);
                }

                const existingRecordKeys = new Set((existingRecords || []).map(record =>
                    String(record.level_id) + '|' + record.player_name.trim().toLowerCase() + '|' + Number(record.percentage)
                ));

                const legacyRecordsToInsert = [];
                for (const record of legacyRecordDrafts) {
                    const levelId = levelIdByPath.get(record.legacy_path);
                    if (!levelId) continue;

                    const key = String(levelId) + '|' + record.player_name.toLowerCase() + '|' + record.percentage;
                    if (existingRecordKeys.has(key)) continue;
                    existingRecordKeys.add(key);

                    legacyRecordsToInsert.push({
                        level_id: levelId,
                        player_id: null,
                        player_name: record.player_name,
                        percentage: record.percentage,
                        video_url: record.video_url,
                        is_first_victor: false,
                        source: 'legacy_import',
                    });
                }

                let insertedLegacyRecords = 0;
                for (let i = 0; i < legacyRecordsToInsert.length; i += 100) {
                    const batch = legacyRecordsToInsert.slice(i, i + 100);
                    const { data, error } = await supabase
                        .from('player_records')
                        .insert(batch)
                        .select('id');
                    if (error) {
                        throw new Error('Leaderboard identities were prepared, but legacy records could not be imported: ' + error.message);
                    }
                    insertedLegacyRecords += data?.length || batch.length;
                }

                this.showImportMessage(
                    'Levels imported. Checking leaderboard player identities...',
                    'info'
                );

                const { data: existingPlayers, error: existingPlayersError } =
                    await supabase
                        .from('leaderboard_players')
                        .select('username');

                if (existingPlayersError) {
                    throw new Error(
                        `Levels were imported, but existing leaderboard identities could not be checked: ${existingPlayersError.message}`
                    );
                }

                const existingNames = new Set(
                    (existingPlayers || []).map(player =>
                        String(player.username).toLowerCase()
                    )
                );

                const namesToInsert = [];

                for (const [key, username] of leaderboardNames.entries()) {
                    if (!existingNames.has(key)) {
                        namesToInsert.push({ username });
                    }
                }

                let insertedPlayers = 0;

                for (let i = 0; i < namesToInsert.length; i += 100) {
                    const batch = namesToInsert.slice(i, i + 100);

                    const { data, error } = await supabase
                        .from('leaderboard_players')
                        .insert(batch)
                        .select('id');

                    if (error) {
                        throw new Error(
                            `Levels were imported, but leaderboard identities could not be created: ${error.message}`
                        );
                    }

                    insertedPlayers += data?.length || batch.length;
                }

                this.importProgress = 100;

                await this.loadAdminData();

                this.showImportMessage(
                    `Import complete! ${insertedLevels} levels added, ${updatedLevels} levels updated, ${insertedPlayers} new leaderboard identities created, and ${insertedLegacyRecords} historical records imported. Existing identities were preserved.`,
                    'success'
                );
            } catch (error) {
                console.error('Main List import failed:', error);

                this.showImportMessage(
                    error.message || 'The Main List import failed.',
                    'error'
                );

                await this.loadAdminData();
            } finally {
                this.importingLevels = false;
            }
        },

        showImportMessage(message, type) {
            this.importMessage = message;
            this.importMessageType = type;
        },

        formatDate(date) {
            if (!date) return 'Not available';

            return new Date(date).toLocaleDateString('en-AU', {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
            });
        },

        formatDateTime(date) {
            if (!date) return 'Not available';

            return new Date(date).toLocaleString('en-AU', {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
            });
        },

        shortId(id) {
            if (!id) return 'Unknown';

            return `${id.slice(0, 8)}...`;
        },

        localize,
        levelPositionLabel(position) {
            return this.selectedProfileList === 'main' && position > 150
                ? 'Legacy'
                : `#${position}`;
        },

        levelUrl(item) {
            const routes = {
                main: '/list',
                created: '/created',
                challenge: '/challenge',
                platformer: '/platformer',
            };
            const route = routes[this.selectedProfileList] || '/';
            return `#${route}?level=${encodeURIComponent(item.path)}`;
        },

        async changeProfileList() {
            this.store.setActiveList(this.selectedProfileList);
            this.updateProfileLeaderboardEntry();
        },

        updateProfileLeaderboardEntry() {
            const leaderboard = this.profileLists[this.selectedProfileList] || [];
            this.profileEntry = leaderboard.find(item =>
                item.user.toLowerCase() === this.profileLeaderboardUsername.toLowerCase()
            ) || null;
            const entry = this.profileEntry;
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
        },

        async loadPlayerStats(userId) {
            this.statsLoading = true;
            this.profileEntry = null;
            try {
                const { data: account, error: accountError } = await supabase
                    .from('profiles')
                    .select('username')
                    .eq('id', userId)
                    .maybeSingle();
                if (accountError) throw accountError;

                if (!account?.username) {
                    this.profileLeaderboardUsername = '';
                    this.profileLists = {};
                    this.updateProfileLeaderboardEntry();
                    return;
                }

                const { data: linkedIdentity, error: identityError } = await supabase
                    .from('leaderboard_players')
                    .select('username')
                    .eq('account_id', userId)
                    .maybeSingle();
                if (identityError) throw identityError;

                // Keep the original leaderboard identity when an account display name changes.
                this.profileLeaderboardUsername = linkedIdentity?.username || account.username;

                const results = await Promise.all(PROFILE_LISTS.map(async list => {
                    const [leaderboard] = await fetchLeaderboard(list.file);
                    return { key: list.key, leaderboard };
                }));
                this.profileLists = Object.fromEntries(results.map(result => [result.key, result.leaderboard]));

                const availableLists = this.profileListOptions;
                if (availableLists.length && !availableLists.some(list => list.key === this.selectedProfileList)) {
                    this.selectedProfileList = availableLists[0].key;
                }
                this.updateProfileLeaderboardEntry();
            } catch (error) {
                console.error('Failed to load player statistics:', error);
                this.profileEntry = null;
                this.stats = { records: 0, verifications: 0, firstVictories: 0, hardest: null };
            } finally {
                this.statsLoading = false;
            }
        },

        async loadSubmissions(userId) {
            this.submissionsLoading = true;

            const [recordsResult, levelsResult] = await Promise.all([
                supabase
                    .from('record_submissions')
                    .select('id, level_id, percentage, status, moderator_note, submitted_at, reviewed_at, levels(name)')
                    .eq('submitted_by', userId)
                    .order('submitted_at', { ascending: false }),
                supabase
                    .from('level_submissions')
                    .select('id, name, creators, verifier, recommended_difficulty, recommended_enjoyment, suggested_position, status, moderator_note, approved_level_id, submitted_at, reviewed_at')
                    .eq('submitted_by', userId)
                    .order('submitted_at', { ascending: false }),
            ]);

            if (recordsResult.error) {
                console.error('Failed to load record submissions:', recordsResult.error);
                this.submissions = [];
            } else {
                this.submissions = recordsResult.data || [];
            }

            if (levelsResult.error) {
                console.error('Failed to load level proposals:', levelsResult.error);
                this.levelSubmissions = [];
            } else {
                this.levelSubmissions = levelsResult.data || [];
            }

            this.submissionsLoading = false;
        },

        getSubmissionInteractionDate(submission) {
            return submission?.reviewed_at || submission?.updated_at || submission?.submitted_at || null;
        },

        async reviewRecordSubmission(submission, decision) {
            if (!this.isAdmin || submission.status !== 'pending') return;
            const action = decision === 'approved' ? 'approve' : 'reject';
            if (!window.confirm(`Are you sure you want to ${action} this ${submission.percentage}% record submission?`)) return;

            this.adminError = '';
            const { error } = await supabase.rpc('admin_review_record_submission', {
                p_submission_id: submission.id,
                p_decision: decision,
                p_moderator_note: submission.reviewNote || null,
            });

            if (error) {
                this.adminError = error.message || 'The record submission could not be reviewed.';
                return;
            }

            this.adminActionMessage = decision === 'approved'
                ? 'Record approved and added to the player records.'
                : 'Record submission rejected.';
            this.adminActionMessageType = 'success';
            await this.loadAdminData();
        },

        async moderateAccount(player, action) {
            if (!this.isAdmin || !player || player.role === 'owner') return;
            if (player.role === 'admin' && !this.isOwner) return;

            const labels = { suspend: 'temporarily suspend', ban: 'permanently ban', lift: 'lift the restriction on' };
            if (!window.confirm(`Are you sure you want to ${labels[action]} ${player.username}?`)) return;

            this.adminError = '';
            this.adminActionMessage = '';
            const { error } = await supabase.rpc('admin_set_account_restriction', {
                p_user_id: player.id,
                p_action: action,
                p_reason: action === 'lift' ? null : player.moderationReason,
                p_duration_days: action === 'suspend' ? Number(player.suspensionDays) : null,
            });

            if (error) {
                this.adminError = error.message || 'The account action could not be completed.';
                return;
            }

            this.adminActionMessage = `${player.username}'s account restriction was updated.`;
            this.adminActionMessageType = 'success';
            await this.loadAdminData();
        },

        async changeAccountRole(player) {
            if (!this.isOwner || !player || player.role === 'owner') return;
            if (!['player', 'admin'].includes(player.roleDraft)) return;
            if (!window.confirm(`Change ${player.username}'s role to ${player.roleDraft}?`)) return;

            const { error } = await supabase.rpc('admin_set_account_role', {
                p_user_id: player.id,
                p_role: player.roleDraft,
            });
            if (error) {
                this.adminError = error.message || 'The account role could not be changed.';
                return;
            }

            this.adminActionMessage = `${player.username}'s role is now ${player.roleDraft}.`;
            this.adminActionMessageType = 'success';
            await this.loadAdminData();
        },

        async saveUsername() {
            const username = String(this.editUsername || '').trim();
            if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
                this.showMessage('Usernames must be 3–20 characters and can only contain letters, numbers and underscores.', 'error');
                return;
            }
            if (username === this.profile.username) {
                this.showMessage('Your username has not changed.', 'error');
                return;
            }
            if (!this.canChangeUsername) {
                this.showMessage(this.usernameCooldownText, 'error');
                return;
            }
            this.loading = true;
            const { data, error } = await supabase.from('profiles')
                .update({ username })
                .eq('id', this.store.user.id)
                .select()
                .single();
            this.loading = false;
            if (error) {
                if (error.code === '23505' || error.message.toLowerCase().includes('unique')) {
                    this.showMessage('That username is already taken.', 'error');
                } else {
                    this.showMessage(error.message || 'Your username could not be changed.', 'error');
                }
                return;
            }
            this.store.profile = data;
            this.showMessage('Your username has been changed successfully.', 'success');
        },

        async changePassword() {
            const current = this.passwordChange.current;
            const next = this.passwordChange.next;
            const confirm = this.passwordChange.confirm;

            if (!current || !next || !confirm) {
                this.showMessage('Complete all password fields.', 'error');
                return;
            }
            if (next.length < 8) {
                this.showMessage('Your new password must be at least 8 characters long.', 'error');
                return;
            }
            if (next !== confirm) {
                this.showMessage('The new passwords do not match.', 'error');
                return;
            }
            if (current === next) {
                this.showMessage('Your new password must be different from your current password.', 'error');
                return;
            }

            this.passwordSaving = true;
            this.message = '';
            const { error: verifyError } = await supabase.auth.signInWithPassword({
                email: this.store.user.email,
                password: current,
            });
            if (verifyError) {
                this.passwordSaving = false;
                this.showMessage('Your current password is incorrect.', 'error');
                return;
            }

            const { error } = await supabase.auth.updateUser({ password: next });
            this.passwordSaving = false;
            if (error) {
                this.showMessage(error.message || 'Your password could not be changed.', 'error');
                return;
            }

            this.passwordChange = { current: '', next: '', confirm: '' };
            this.showMessage('Your password has been changed successfully.', 'success');
        },

        async reviewLevelSubmission(submission, decision) {
            if (!this.isAdmin || submission.status !== 'pending') return;
            const action = decision === 'approved' ? 'approve' : 'reject';
            if (!window.confirm(`Are you sure you want to ${action} "${submission.name}"?`)) return;

            const { error } = await supabase.rpc('admin_review_level_submission', {
                p_submission_id: submission.id,
                p_decision: decision,
                p_moderator_note: null,
                p_final_position: decision === 'approved' ? Number(submission.reviewPosition) : null,
                p_final_difficulty: decision === 'approved' ? normalizeDifficulty(submission.reviewDifficulty) : null,
                p_final_enjoyment: decision === 'approved' ? submission.reviewEnjoyment : null,
            });

            if (error) {
                this.adminError = error.message || 'The level proposal could not be reviewed.';
                return;
            }

            await this.loadAdminData();
        },

        switchTab(tab) {
            this.activeTab = tab;
            this.message = '';
            this.messageType = '';
            this.password = '';
        },

        async register() {
            this.message = '';
            this.messageType = '';

            const username = this.username.trim();
            const email = this.email.trim();

            if (!username || !email || !this.password) {
                this.showMessage('Please fill in every field.', 'error');
                return;
            }

            if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
                this.showMessage(
                    'Usernames must be 3–20 characters and can only contain letters, numbers and underscores.',
                    'error'
                );
                return;
            }

            if (this.password.length < 8) {
                this.showMessage(
                    'Your password must be at least 8 characters long.',
                    'error'
                );
                return;
            }

            this.loading = true;

            const { data, error } = await supabase.auth.signUp({
                email,
                password: this.password,
                options: {
                    data: {
                        username,
                    },
                },
            });

            this.loading = false;

            if (error) {
                this.showMessage(error.message, 'error');
                return;
            }

            this.password = '';

            if (data.session) {
                this.showMessage(
                    'Your account has been created successfully!',
                    'success'
                );
            } else {
                this.showMessage(
                    'Registration successful! Please check your email for a verification link before logging in.',
                    'success'
                );

                this.activeTab = 'login';
            }
        },

        async login() {
            this.message = '';
            this.messageType = '';

            if (!this.email.trim() || !this.password) {
                this.showMessage(
                    'Please enter your email and password.',
                    'error'
                );
                return;
            }

            this.loading = true;

            const { error } = await supabase.auth.signInWithPassword({
                email: this.email.trim(),
                password: this.password,
            });

            this.loading = false;

            if (error) {
                this.showMessage(error.message, 'error');
                return;
            }

            this.password = '';

            this.showMessage('Successfully logged in!', 'success');
        },

        async logout() {
            this.loading = true;

            const { error } = await supabase.auth.signOut();

            this.loading = false;

            if (error) {
                this.showMessage(error.message, 'error');
                return;
            }

            this.editingProfile = false;
            this.showMessage('You have been logged out.', 'success');
        },

        startEditingProfile() {
            this.editUsername = this.profile?.username || '';
            this.editBio = this.profile?.bio || '';
            this.editCountryCode = this.profile?.country_code || '';
            this.editingProfile = true;

            this.message = '';
            this.messageType = '';
        },

        cancelEditingProfile() {
            this.editUsername = this.profile?.username || '';
            this.editBio = this.profile?.bio || '';
            this.editCountryCode = this.profile?.country_code || '';
            this.editingProfile = false;
        },

        async saveCountryFlag() {
            const countryCode = this.editCountryCode || null;
            if (countryCode === (this.profile?.country_code || null)) {
                this.showMessage('Your country flag is already up to date.', 'success');
                return;
            }

            this.loading = true;
            this.message = '';
            this.messageType = '';

            const { data, error } = await supabase
                .from('profiles')
                .update({ country_code: countryCode })
                .eq('id', this.store.user.id)
                .select()
                .single();

            this.loading = false;

            if (error) {
                this.editCountryCode = this.profile?.country_code || '';
                this.showMessage(error.message, 'error');
                return;
            }

            this.profile = { ...this.profile, ...data };
            this.store.profile = data;
            this.editCountryCode = data.country_code || '';
            this.showMessage('Your country flag has been updated!', 'success');
        },

        async saveProfile() {
            this.message = '';
            this.messageType = '';

            const username = this.editUsername.trim();
            const bio = this.editBio.trim();

            if (!username) {
                this.showMessage('Please enter a username.', 'error');
                return;
            }

            if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
                this.showMessage(
                    'Usernames must be 3–20 characters and can only contain letters, numbers and underscores.',
                    'error'
                );
                return;
            }

            if (bio.length > 160) {
                this.showMessage(
                    'Your biography cannot exceed 160 characters.',
                    'error'
                );
                return;
            }

            const usernameChanged = username !== this.profile.username;
            const bioChanged = bio !== (this.profile.bio || '');
            const countryCode = this.editCountryCode || null;
            const countryChanged = countryCode !== (this.profile.country_code || null);

            if (!usernameChanged && !bioChanged && !countryChanged) {
                this.editingProfile = false;
                this.showMessage('No changes to save.', 'success');
                return;
            }

            if (usernameChanged && !this.canChangeUsername) {
                this.showMessage(this.usernameCooldownText, 'error');
                return;
            }

            const updates = {
                bio: bio || null,
                country_code: countryCode,
            };

            if (usernameChanged) {
                updates.username = username;
            }

            this.loading = true;

            const { data, error } = await supabase
                .from('profiles')
                .update(updates)
                .eq('id', this.store.user.id)
                .select()
                .single();

            this.loading = false;

            if (error) {
                if (error.message.includes('7 days')) {
                    this.showMessage(
                        'You can only change your username once every 7 days.',
                        'error'
                    );
                } else if (
                    error.code === '23505' ||
                    error.message.toLowerCase().includes('unique')
                ) {
                    this.showMessage(
                        'That username is already taken.',
                        'error'
                    );
                } else {
                    this.showMessage(error.message, 'error');
                }

                return;
            }

            this.store.profile = data;
            this.editingProfile = false;

            this.showMessage('Your profile has been updated!', 'success');
        },

        async uploadAvatar(event) {
            const file = event.target.files?.[0];

            if (!file) return;

            event.target.value = '';

            if (!file.type.startsWith('image/')) {
                this.showMessage(
                    'Please select a valid image file.',
                    'error'
                );
                return;
            }

            if (file.size > 2 * 1024 * 1024) {
                this.showMessage(
                    'Your avatar must be smaller than 2 MB.',
                    'error'
                );
                return;
            }

            this.uploadingAvatar = true;
            this.message = '';

            const filePath = `${this.store.user.id}/avatar`;

            const { error: uploadError } = await supabase.storage
                .from('avatars')
                .upload(filePath, file, {
                    upsert: true,
                    contentType: file.type,
                    cacheControl: '3600',
                });

            if (uploadError) {
                this.uploadingAvatar = false;
                this.showMessage(uploadError.message, 'error');
                return;
            }

            const { data: publicData } = supabase.storage
                .from('avatars')
                .getPublicUrl(filePath);

            const avatarUrl = `${publicData.publicUrl}?v=${Date.now()}`;

            const { data, error: updateError } = await supabase
                .from('profiles')
                .update({
                    avatar_url: avatarUrl,
                })
                .eq('id', this.store.user.id)
                .select()
                .single();

            this.uploadingAvatar = false;

            if (updateError) {
                this.showMessage(updateError.message, 'error');
                return;
            }

            this.store.profile = data;

            this.showMessage('Your avatar has been updated!', 'success');
        },

        async uploadBanner(event) {
            const file = event.target.files?.[0];

            if (!file) return;

            event.target.value = '';

            if (!file.type.startsWith('image/')) {
                this.showMessage(
                    'Please select a valid image file.',
                    'error'
                );
                return;
            }

            if (file.size > 5 * 1024 * 1024) {
                this.showMessage(
                    'Your banner must be smaller than 5 MB.',
                    'error'
                );
                return;
            }

            if (this.bannerPreview) {
                URL.revokeObjectURL(this.bannerPreview);
            }

            this.bannerPreview = URL.createObjectURL(file);
            this.uploadingBanner = true;
            this.message = '';

            const filePath = `${this.store.user.id}/banner`;

            const { error: uploadError } = await supabase.storage
                .from('avatars')
                .upload(filePath, file, {
                    upsert: true,
                    contentType: file.type,
                    cacheControl: '3600',
                });

            if (uploadError) {
                this.uploadingBanner = false;

                if (this.bannerPreview) {
                    URL.revokeObjectURL(this.bannerPreview);
                    this.bannerPreview = '';
                }

                this.showMessage(uploadError.message, 'error');
                return;
            }

            const { data: publicData } = supabase.storage
                .from('avatars')
                .getPublicUrl(filePath);

            const bannerUrl = `${publicData.publicUrl}?v=${Date.now()}`;

            const { data, error: updateError } = await supabase
                .from('profiles')
                .update({
                    banner_url: bannerUrl,
                })
                .eq('id', this.store.user.id)
                .select()
                .single();

            this.uploadingBanner = false;

            if (updateError) {
                if (this.bannerPreview) {
                    URL.revokeObjectURL(this.bannerPreview);
                    this.bannerPreview = '';
                }

                this.showMessage(updateError.message, 'error');
                return;
            }

            this.store.profile = data;

            if (this.bannerPreview) {
                URL.revokeObjectURL(this.bannerPreview);
                this.bannerPreview = '';
            }

            this.showMessage('Your profile banner has been updated!', 'success');
        },

        showMessage(message, type) {
            this.message = message;
            this.messageType = type;
        },
    },

    template: `
        <main class="page-account">
            <div class="account-dashboard">

                <template v-if="!store.authReady">
                    <div class="account-card">
                        <Spinner message="Loading account..." />
                    </div>
                </template>

                <template v-else-if="loggedIn">

                    <template v-if="!profile">
                        <div class="account-card">
                            <Spinner message="Loading your profile..." />
                        </div>
                    </template>

                    <template v-else>

                        <aside class="account-sidebar">
                            <div class="account-sidebar-heading">
                                <h1>My Account</h1>
                                <p>Manage your GVDL account.</p>
                            </div>

                            <nav class="account-navigation">

                                <button
                                    type="button"
                                    :class="{ active: activeSection === 'profile' }"
                                    @click="setSection('profile')"
                                >
                                    <span class="account-nav-icon">
                                        <svg viewBox="0 0 24 24">
                                            <circle cx="12" cy="8" r="3.5"></circle>
                                            <path d="M5 20c.5-3.7 3.2-5.5 7-5.5s6.5 1.8 7 5.5"></path>
                                        </svg>
                                    </span>
                                    <span class="account-nav-text">
                                        <strong>Player Profile</strong>
                                        <small>Your public profile</small>
                                    </span>
                                </button>

                                <button
                                    type="button"
                                    :class="{ active: activeSection === 'settings' }"
                                    @click="setSection('settings')"
                                >
                                    <span class="account-nav-icon">
                                        <svg viewBox="0 0 24 24">
                                            <circle cx="12" cy="12" r="3"></circle>
                                            <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-1.7 2.9-.2-.1a1.7 1.7 0 0 0-1.8.1l-.2.1h-3.4l-.1-.2a1.7 1.7 0 0 0-1.7-.9l-.2.1-2.9-1.7.1-.2a1.7 1.7 0 0 0-.1-1.8l-.1-.2v-3.4l.2-.1a1.7 1.7 0 0 0 .9-1.7l-.1-.2 1.7-2.9.2.1a1.7 1.7 0 0 0 1.8-.1l.2-.1h3.4l.1.2a1.7 1.7 0 0 0 1.7.9l.2-.1 2.9 1.7-.1.2a1.7 1.7 0 0 0 .1 1.8l.1.2z"></path>
                                        </svg>
                                    </span>
                                    <span class="account-nav-text">
                                        <strong>Account Settings</strong>
                                        <small>Personal information</small>
                                    </span>
                                </button>

                                <button
                                    type="button"
                                    :class="{ active: activeSection === 'submissions' }"
                                    @click="setSection('submissions')"
                                >
                                    <span class="account-nav-icon">
                                        <svg viewBox="0 0 24 24">
                                            <path d="M8 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-3"></path>
                                            <rect x="8" y="2" width="8" height="5" rx="1"></rect>
                                            <path d="m8 13 2.5 2.5L16 10"></path>
                                        </svg>
                                    </span>
                                    <span class="account-nav-text">
                                        <strong>Record Submissions</strong>
                                        <small>Track your submissions</small>
                                    </span>
                                </button>

                                <button
                                    type="button"
                                    :class="{ active: activeSection === 'following' }"
                                    @click="setSection('following')"
                                >
                                    <span class="account-nav-icon">
                                        <svg viewBox="0 0 24 24">
                                            <circle cx="9" cy="8" r="3"></circle>
                                            <circle cx="17" cy="9" r="2.3"></circle>
                                            <path d="M3.5 20c.4-3.5 2.3-5.3 5.5-5.3s5.1 1.8 5.5 5.3"></path>
                                            <path d="M15 14.5c3.2-.3 5.1 1.4 5.5 4.5"></path>
                                        </svg>
                                    </span>
                                    <span class="account-nav-text">
                                        <strong>Following</strong>
                                        <small>Players you follow</small>
                                    </span>
                                    <span v-if="followingPlayers.length" class="following-nav-count">{{ followingPlayers.length }}</span>
                                </button>

                                <button
                                    v-if="isAdmin"
                                    type="button"
                                    class="account-admin-nav"
                                    :class="{ active: activeSection === 'admin' }"
                                    @click="setSection('admin')"
                                >
                                    <span class="account-nav-icon">
                                        <svg viewBox="0 0 24 24">
                                            <path d="M12 3 4 6v5c0 5 3.4 8.5 8 10 4.6-1.5 8-5 8-10V6l-8-3Z"></path>
                                            <path d="m9 12 2 2 4-4"></path>
                                        </svg>
                                    </span>
                                    <span class="account-nav-text">
                                        <strong>Admin Panel</strong>
                                        <small>Manage GVDL</small>
                                    </span>
                                    <span class="admin-nav-role">
                                        {{ isOwner ? 'OWNER' : 'ADMIN' }}
                                    </span>
                                </button>

                            </nav>

                            <div class="account-sidebar-footer">
                                <div class="sidebar-user">
                                    <div class="sidebar-user-avatar">
                                        <img
                                            v-if="avatarUrl"
                                            :src="avatarUrl"
                                            alt=""
                                        />
                                        <span v-else>
                                            {{ profile.username.charAt(0).toUpperCase() }}
                                        </span>
                                    </div>
                                    <div>
                                        <strong>{{ profile.username }}</strong>
                                        <small>{{ profile.role || 'Player' }}</small>
                                    </div>
                                </div>

                                <button
                                    class="account-logout"
                                    type="button"
                                    :disabled="loading || uploadingAvatar || uploadingBanner"
                                    @click="logout"
                                >
                                    Log Out
                                </button>
                            </div>
                        </aside>

                        <section class="account-content">

                            <div v-if="store.accountRestriction" class="account-restriction-banner" role="alert">
                                <strong>Account {{ store.accountRestriction.status }}</strong>
                                <p v-if="store.accountRestriction.status === 'suspended' && store.accountRestriction.expires_at">Access is restricted until {{ formatDateTime(store.accountRestriction.expires_at) }}.</p>
                                <p v-else>Access to account actions is restricted.</p>
                                <p v-if="store.accountRestriction.reason">Reason: {{ store.accountRestriction.reason }}</p>
                            </div>

                            <!-- PLAYER PROFILE -->
                            <template v-if="activeSection === 'profile'">

                                <div class="content-heading">
                                    <div>
                                        <h1>Player Profile</h1>
                                        <p>Your public identity and GVDL statistics.</p>
                                    </div>
                                    <span class="content-tag">PLAYER PROFILE</span>
                                </div>

                                <div class="page-leaderboard">
                                    <section class="player-container">
                                        <div class="player">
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
                                            <img
                                                v-if="avatarUrl"
                                                :src="avatarUrl"
                                                alt="Player avatar"
                                            />
                                            <span v-else>
                                                {{ previewUsername.charAt(0).toUpperCase() }}
                                            </span>
                                        </div>

                                        <div class="player-profile-identity">
                                            <div class="player-profile-name">
                                                <h2>{{ previewUsername }}</h2>
                                                <span v-if="editingProfile ? editCountryCode : countryFlag" class="player-country-flag" :title="countryDisplayName(editingProfile ? editCountryCode : profile.country_code)">{{ countryFlagEmoji(editingProfile ? editCountryCode : profile.country_code) }}</span>
                                                <span class="player-role">
                                                    {{ profile.role || 'Player' }}
                                                </span>
                                            </div>

                                            <p class="player-joined">
                                                Member since {{ registrationDate }}
                                            </p>
                                        </div>

                                        <div class="player-profile-bio">
                                            <h3>ABOUT</h3>

                                            <p v-if="previewBio">
                                                {{ previewBio }}
                                            </p>

                                            <p v-else class="player-no-bio">
                                                This player hasn't written a biography yet.
                                            </p>
                                        </div>

                                        <div class="player-profile-divider"></div>

                                        <div class="player-stats-heading leaderboard-profile-stats-heading">
                                            <div>
                                                <h3>PLAYER STATISTICS</h3>
                                                <span>GVDL RECORDS</span>
                                            </div>
                                            <label v-if="profileListOptions.length >= 2" class="profile-list-picker">
                                                <span>LIST</span>
                                                <select v-model="selectedProfileList" @change="changeProfileList">
                                                    <option v-for="list in profileListOptions" :key="list.key" :value="list.key">{{ list.label }}</option>
                                                </select>
                                            </label>
                                        </div>

                                        <div v-if="statsLoading" class="player-stats-loading">
                                            <Spinner message="Loading statistics..." />
                                        </div>

                                        <div v-else class="player-stats-grid">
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

                                
                                                                                <template v-if="!statsLoading && profileEntry">
                                                                                    <section v-if="profileEntry.completed.length" class="leaderboard-record-section">
                                                                                        <h2>Completions <span>({{ profileEntry.completed.length }})</span></h2>
                                                                                        <table class="table records-table"><tbody>
                                                                                            <tr v-for="(item, index) in profileEntry.completed" :key="item.rank + '-' + item.type + '-' + index" class="record-row" :class="{ 'verification-record': item.type === 'verifier', 'first-victor-record': item.type === 'first-victor', 'completion-record': item.type !== 'verifier' && item.type !== 'first-victor' }">
                                                                                                <td class="rank"><p>{{ levelPositionLabel(item.rank) }}</p></td>
                                                                                                <td class="level"><div class="level-name-group">
                                                                                                    <a v-if="item.path" class="type-label-lg" :href="levelUrl(item)">{{ item.level }}</a>
                                                                                                    <span v-else class="type-label-lg">{{ item.level }}</span>
                                                                                                    <span v-if="item.type === 'verifier'" class="achievement-label verifier-label">Verifier</span>
                                                                                                    <span v-if="item.type === 'first-victor'" class="achievement-label first-victor-label">First Victor</span>
                                                                                                </div></td>
                                                                                                <td class="score"><p>+{{ localize(item.score) }}</p></td>
                                                                                            </tr>
                                                                                        </tbody></table>
                                                                                    </section>
                                                                                    <section v-if="profileEntry.progressed.length" class="leaderboard-record-section">
                                                                                        <h2>Progress <span>({{ profileEntry.progressed.length }})</span></h2>
                                                                                        <table class="table records-table"><tbody>
                                                                                            <tr v-for="item in profileEntry.progressed" :key="item.rank + '-' + item.percent" class="record-row progress-record">
                                                                                                <td class="rank"><p>{{ levelPositionLabel(item.rank) }}</p></td>
                                                                                                <td class="level">
                                                                                                    <a v-if="item.path" class="type-label-lg" :href="levelUrl(item)">{{ item.percent }}% {{ item.level }}</a>
                                                                                                    <span v-else class="type-label-lg">{{ item.percent }}% {{ item.level }}</span>
                                                                                                </td>
                                                                                                <td class="score"><p>+{{ localize(item.score) }}</p></td>
                                                                                            </tr>
                                                                                        </tbody></table>
                                                                                    </section>
                                                                                    <section v-if="profileEntry.legacy.length" class="leaderboard-record-section leaderboard-legacy-section">
                                                                                        <h2>Legacy <span>({{ profileEntry.legacy.length }})</span></h2>
                                                                                        <table class="table records-table"><tbody>
                                                                                            <tr v-for="(item, index) in profileEntry.legacy" :key="'legacy-' + item.rank + '-' + item.type + '-' + index" class="record-row" :class="{ 'verification-record': item.type === 'verifier', 'first-victor-record': item.type === 'first-victor', 'progress-record': item.percent != null, 'completion-record': item.percent == null && item.type !== 'verifier' && item.type !== 'first-victor' }">
                                                                                                <td class="rank legacy-rank"><p>Legacy</p></td>
                                                                                                <td class="level"><div class="level-name-group">
                                                                                                    <a v-if="item.path" class="type-label-lg" :href="levelUrl(item)">{{ item.percent != null ? item.percent + '% ' : '' }}{{ item.level }}</a>
                                                                                                    <span v-else class="type-label-lg">{{ item.percent != null ? item.percent + '% ' : '' }}{{ item.level }}</span>
                                                                                                    <span v-if="item.type === 'verifier'" class="achievement-label verifier-label">Verifier</span>
                                                                                                    <span v-if="item.type === 'first-victor'" class="achievement-label first-victor-label">First Victor</span>
                                                                                                </div></td>
                                                                                                <td class="score"><p>+{{ localize(item.score) }}</p></td>
                                                                                            </tr>
                                                                                        </tbody></table>
                                                                                    </section>
                                                                                    <div v-if="!profileEntry.completed.length && !profileEntry.progressed.length && !profileEntry.legacy.length" class="leaderboard-no-records">
                                                                                        <p>This player currently has no listed records.</p>
                                                                                    </div>
                                                                                </template>
                                        
                                                                                </div>
                                    </section>
                                </div>

                            </template>

                            <!-- ACCOUNT SETTINGS -->
                            <template v-else-if="activeSection === 'settings'">

                                <div class="content-heading">
                                    <div>
                                        <h1>Account Settings</h1>
                                        <p>Manage your personal information and account security.</p>
                                    </div>
                                </div>

                                <div class="account-content-section">
                                    <div class="content-section-heading">
                                        <h2>Profile Information</h2>
                                        <p>Update your avatar, banner and personal details.</p>
                                    </div>

                                    <div class="account-avatar-editor">
                                        <div class="account-avatar">
                                            <img v-if="avatarUrl" :src="avatarUrl" alt="Profile avatar" />
                                            <span v-else>
                                                {{ profile.username.charAt(0).toUpperCase() }}
                                            </span>
                                        </div>

                                        <div>
                                            <label class="account-avatar-button" for="account-avatar-input">
                                                {{ uploadingAvatar ? 'Uploading...' : 'Change Avatar' }}
                                            </label>

                                            <input
                                                id="account-avatar-input"
                                                class="account-file-input"
                                                type="file"
                                                accept="image/*"
                                                :disabled="uploadingAvatar"
                                                @change="uploadAvatar"
                                            />

                                            <p class="account-hint">Maximum size: 2 MB</p>
                                        </div>
                                    </div>

                                    <div class="account-banner-editor">
                                        <div class="account-banner-editor-heading">
                                            <strong>Profile Banner</strong>
                                            <span>Maximum size: 5 MB</span>
                                        </div>

                                        <label class="account-banner-button" for="account-banner-input">
                                            {{ uploadingBanner ? 'Uploading...' : 'Change Banner' }}
                                        </label>

                                        <input
                                            id="account-banner-input"
                                            class="account-file-input"
                                            type="file"
                                            accept="image/*"
                                            :disabled="uploadingBanner"
                                            @change="uploadBanner"
                                        />

                                        <p class="account-hint">
                                            Choose an image to personalise your player profile.
                                        </p>
                                    </div>

                                    <template v-if="editingProfile">
                                        <form class="account-form account-edit-form" @submit.prevent="saveProfile">
                                            <label for="edit-username">Username</label>

                                            <input
                                                id="edit-username"
                                                v-model="editUsername"
                                                type="text"
                                                minlength="3"
                                                maxlength="20"
                                                autocomplete="username"
                                                required
                                            />

                                            <p class="account-hint">{{ usernameCooldownText }}</p>

                                            <label for="edit-bio">Biography</label>

                                            <textarea
                                                id="edit-bio"
                                                v-model="editBio"
                                                maxlength="160"
                                                rows="4"
                                                placeholder="Tell the GVDL community about yourself..."
                                            ></textarea>

                                            <p class="account-hint account-character-count">
                                                {{ editBio.length }}/160 characters
                                            </p>

                                            <button class="account-submit" type="submit" :disabled="loading">
                                                {{ loading ? 'Saving...' : 'Save Changes' }}
                                            </button>

                                            <button
                                                class="account-secondary"
                                                type="button"
                                                :disabled="loading"
                                                @click="cancelEditingProfile"
                                            >
                                                Cancel
                                            </button>
                                        </form>
                                    </template>

                                    <button
                                        v-else
                                        class="account-submit account-edit-button"
                                        type="button"
                                        @click="startEditingProfile"
                                    >
                                        Edit Profile Information
                                    </button>
                                </div>

                                <div class="account-content-section">
                                    <div class="content-section-heading">
                                        <h2>Country Flag</h2>
                                        <p>Choose the flag displayed beside your username across GVDL.</p>
                                    </div>
                                    <form class="account-form account-edit-form" @submit.prevent="saveCountryFlag">
                                        <label for="settings-country">Country</label>
                                        <select id="settings-country" v-model="editCountryCode">
                                            <option value="">No flag</option>
                                            <option v-for="country in countryOptions" :key="country.code" :value="country.code">{{ country.flag }} {{ country.name }}</option>
                                        </select>
                                        <p class="account-hint">This is optional. You can remove your flag at any time.</p>
                                        <button class="account-submit" type="submit" :disabled="loading || (editCountryCode || '') === (profile.country_code || '')">
                                            {{ loading ? 'Saving...' : 'Save Country Flag' }}
                                        </button>
                                    </form>
                                </div>

                                <div class="account-content-section">
                                    <div class="content-section-heading">
                                        <h2>Completed Level Highlight</h2>
                                        <p>Choose how your completed levels are marked in the Main List.</p>
                                    </div>
                                    <form class="account-form account-edit-form account-highlight-settings" @submit.prevent="saveCompletedHighlightSettings">
                                        <label class="account-highlight-toggle">
                                            <input v-model="completedHighlightEnabled" type="checkbox" />
                                            <span>Show completed level highlight</span>
                                        </label>
                                        <label for="completed-highlight-color">Highlight colour</label>
                                        <div class="account-highlight-color-row">
                                            <input id="completed-highlight-color" v-model="completedHighlightColor" class="account-highlight-color-input" type="color" :disabled="!completedHighlightEnabled" />
                                            <span>{{ completedHighlightColor.toUpperCase() }}</span>
                                        </div>
                                        <p class="account-hint">This preference is saved in this browser.</p>
                                        <button class="account-submit" type="submit">Save Highlight Settings</button>
                                    </form>
                                </div>

                                <div class="account-content-section">
                                    <div class="content-section-heading">
                                        <h2>Account Information</h2>
                                        <p>Your login and registration details.</p>
                                    </div>

                                    <div class="settings-info">
                                        <span>Email address</span>
                                        <strong>{{ store.user.email }}</strong>
                                    </div>

                                    <div class="settings-info">
                                        <span>Member since</span>
                                        <strong>{{ registrationDate }}</strong>
                                    </div>
                                </div>

                                <div class="account-content-section">
                                    <div class="content-section-heading">
                                        <h2>Username</h2>
                                        <p>Change the name shown on your GVDL profile and records.</p>
                                    </div>
                                    <form class="account-form account-edit-form" @submit.prevent="saveUsername">
                                        <label for="settings-username">New username</label>
                                        <input id="settings-username" v-model="editUsername" type="text" minlength="3" maxlength="20" autocomplete="username" required />
                                        <p class="account-hint">{{ usernameCooldownText }} Usernames must be 3–20 characters and use letters, numbers or underscores.</p>
                                        <button class="account-submit" type="submit" :disabled="loading || !canChangeUsername || editUsername.trim() === profile.username">Save Username</button>
                                    </form>
                                </div>

                                <div class="account-content-section">
                                    <div class="content-section-heading">
                                        <h2>Security</h2>
                                        <p>Password and account protection.</p>
                                    </div>

                                    <form class="account-form account-edit-form" @submit.prevent="changePassword">
                                        <label for="current-password">Current password</label>
                                        <input id="current-password" v-model="passwordChange.current" type="password" autocomplete="current-password" required />
                                        <label for="new-password">New password</label>
                                        <input id="new-password" v-model="passwordChange.next" type="password" autocomplete="new-password" minlength="8" required />
                                        <label for="confirm-password">Confirm new password</label>
                                        <input id="confirm-password" v-model="passwordChange.confirm" type="password" autocomplete="new-password" minlength="8" required />
                                        <p class="account-hint">Use at least 8 characters. Your current password is checked before the change is saved.</p>
                                        <button class="account-submit" type="submit" :disabled="passwordSaving">
                                            {{ passwordSaving ? 'Changing password...' : 'Change Password' }}
                                        </button>
                                    </form>
                                </div>

                                <p v-if="message" class="account-message" :class="messageType">
                                    {{ message }}
                                </p>

                            </template>

                            <!-- RECORDS AND LEVEL PROPOSALS -->
                            <template v-else-if="activeSection === 'submissions'">

                                <div class="content-heading submissions-page-heading">
                                    <div>
                                        <h1>My Submissions</h1>
                                        <p>Track your record submissions and level proposals.</p>
                                    </div>
                                    <div class="submission-heading-actions">
                                        <select v-model="submissionView" aria-label="Submission type">
                                            <option value="records">Record Submissions</option>
                                            <option value="proposals">Level Proposals</option>
                                        </select>
                                        <router-link v-if="submissionView === 'records'" class="account-submit" to="/submit-record">Submit Record</router-link>
                                        <router-link v-else class="account-submit" to="/submit-level">Propose a Level</router-link>
                                    </div>
                                </div>

                                <template v-if="submissionView === 'records'">
                                    <div class="submission-summary">
                                        <div><strong>{{ submissions.length }}</strong><span>Total Submissions</span></div>
                                        <div><strong>{{ submissions.filter(item => item.status === 'pending').length }}</strong><span>Pending</span></div>
                                        <div><strong>{{ submissions.filter(item => item.status === 'approved').length }}</strong><span>Approved</span></div>
                                        <div><strong>{{ submissions.filter(item => item.status === 'rejected').length }}</strong><span>Rejected</span></div>
                                    </div>

                                    <div class="submission-filters" role="group" aria-label="Filter record submissions">
                                        <button type="button" :class="{ active: submissionFilter === 'all' }" @click="submissionFilter = 'all'">All</button>
                                        <button type="button" :class="{ active: submissionFilter === 'pending' }" @click="submissionFilter = 'pending'">Pending</button>
                                        <button type="button" :class="{ active: submissionFilter === 'approved' }" @click="submissionFilter = 'approved'">Accepted</button>
                                        <button type="button" :class="{ active: submissionFilter === 'rejected' }" @click="submissionFilter = 'rejected'">Denied</button>
                                    </div>

                                    <div v-if="submissionsLoading" class="empty-state"><Spinner message="Loading your submissions..." /></div>
                                    <div v-else-if="filteredSubmissions.length" class="submission-list">
                                        <article v-for="submission in filteredSubmissions" :key="submission.id" class="submission-card">
                                            <div class="submission-card-heading">
                                                <div>
                                                    <h2>{{ submission.levels?.name || 'Level submission' }}</h2>
                                                    <p>Submitted {{ formatDate(submission.submitted_at) }}</p>
                                                </div>
                                                <span class="submission-status" :class="submission.status">{{ submission.status }}</span>
                                            </div>
                                            <div class="submission-details">
                                                <span>Progress</span><strong>{{ submission.percentage }}%</strong>
                                            </div>
                                            <div v-if="submission.moderator_note" class="moderator-feedback">
                                                <strong>Moderator feedback</strong><p>{{ submission.moderator_note }}</p>
                                            </div>
                                        </article>
                                    </div>
                                    <div v-else class="empty-state">
                                        <h2>{{ submissions.length ? 'No matching submissions' : 'No submissions yet' }}</h2>
                                        <p>{{ submissions.length ? 'There are no records in this status.' : 'Your record submissions will appear here once you submit one.' }}</p>
                                        <router-link v-if="!submissions.length" class="account-submit" to="/submit-record">Submit Record</router-link>
                                    </div>
                                </template>

                                <template v-else>
                                    <div v-if="levelSubmissions.length" class="submission-list">
                                        <article v-for="proposal in levelSubmissions" :key="proposal.id" class="submission-card">
                                            <div class="submission-card-heading">
                                                <div><h2>{{ proposal.name }}</h2><p>Submitted {{ formatDate(proposal.submitted_at) }}</p></div>
                                                <span class="submission-status" :class="proposal.status">{{ proposal.status }}</span>
                                            </div>
                                            <div class="submission-details">
                                                <span>Verifier</span><strong>{{ proposal.verifier }}</strong>
                                                <span>Suggested placement</span><strong>#{{ proposal.suggested_position }}</strong>
                                                <span>Enjoyment</span><strong>{{ proposal.recommended_enjoyment }}</strong>
                                            </div>
                                            <div v-if="proposal.approved_level_id" class="submission-details"><span>Added level</span><strong>{{ shortId(proposal.approved_level_id) }}</strong></div>
                                            <div v-if="proposal.moderator_note" class="moderator-feedback"><strong>Moderator feedback</strong><p>{{ proposal.moderator_note }}</p></div>
                                        </article>
                                    </div>
                                    <div v-else class="empty-state">
                                        <h2>No level proposals yet</h2>
                                        <p>Propose a level when you have its verifier and details ready.</p>
                                        <router-link class="account-submit" to="/submit-level">Propose a Level</router-link>
                                    </div>
                                </template>

                            </template>

                            <!-- FOLLOWING -->
                            <template v-else-if="activeSection === 'following'">
                                <div class="content-heading">
                                    <div>
                                        <h1>Following</h1>
                                        <p>Keep up with the players whose progress you want to see.</p>
                                    </div>
                                    <button class="following-refresh-button" type="button" :disabled="followingLoading" @click="loadFollowingPlayers">{{ followingLoading ? 'Refreshing...' : 'Refresh' }}</button>
                                </div>
                                <div v-if="followingError" class="following-error" role="alert">{{ followingError }}</div>
                                <div v-if="followingLoading" class="empty-state"><Spinner message="Loading followed players..." /></div>
                                <div v-else-if="!followingPlayers.length" class="empty-state">
                                    <h2>You aren’t following anyone yet</h2>
                                    <p>Visit a player’s profile and follow them to see their new PBs, completions and verifications.</p>
                                    <router-link class="account-submit" to="/leaderboard">Explore the Leaderboard</router-link>
                                </div>
                                <div v-else class="following-player-list">
                                    <article v-for="player in followingPlayers" :key="player.playerId" class="following-player-row">
                                        <router-link class="following-player-identity" :to="player.route">
                                            <span class="following-player-avatar"><img v-if="player.avatarUrl" :src="player.avatarUrl" alt="" /><span v-else>{{ player.username.charAt(0).toUpperCase() }}</span></span>
                                            <span><strong>{{ player.username }}</strong><small>{{ player.leaderboardUsername ? 'GVDL player' : 'Account profile' }}</small></span>
                                        </router-link>
                                        <button type="button" class="following-unfollow-button" @click="unfollowPlayer(player)">Unfollow</button>
                                    </article>
                                </div>
                            </template>

                            <!-- ADMIN PANEL -->
                            <template v-else-if="activeSection === 'admin' && isAdmin">

                                <div class="content-heading admin-heading">
                                    <div>
                                        <h1>Admin Panel</h1>
                                        <p>Manage the GVDL community and its competitive records.</p>
                                    </div>

                                    <div class="admin-heading-actions">
                                        <span class="admin-role-tag">
                                            {{ isOwner ? 'OWNER ACCESS' : 'ADMIN ACCESS' }}
                                        </span>

                                        <button
                                            type="button"
                                            class="admin-refresh-button"
                                            :disabled="adminLoading"
                                            @click="loadAdminData"
                                        >
                                            {{ adminLoading ? 'Refreshing...' : 'Refresh' }}
                                        </button>
                                    </div>
                                </div>

                                <div v-if="adminError" class="admin-error">
                                    {{ adminError }}
                                </div>

                                <div class="admin-tabs">
                                    <button
                                        v-for="tab in [
                                            { id: 'overview', label: 'Overview' },
                                            { id: 'submissions', label: 'Submissions' },
                                            { id: 'level-submissions', label: 'Level Proposals' },
                                            { id: 'levels', label: 'Levels' },
                                            { id: 'bulk-update', label: 'Bulk Update' },
                                            { id: 'players', label: 'Players' },
                                            ...(isOwner ? [{ id: 'admins', label: 'Admins' }] : []),
                                            { id: 'logs', label: 'Activity Logs' },
                                            { id: 'notifications', label: 'Notifications' },
                                        ]"
                                        :key="tab.id"
                                        type="button"
                                        :class="{ active: activeAdminTab === tab.id }"
                                        @click="setAdminTab(tab.id)"
                                    >
                                        {{ tab.label }}
                                        <span v-if="tab.id === 'submissions' && adminStats.pending">
                                            {{ adminStats.pending }}
                                        </span>
                                        <span v-if="tab.id === 'level-submissions' && adminStats.pendingLevelSubmissions">
                                            {{ adminStats.pendingLevelSubmissions }}
                                        </span>
                                        <span v-if="tab.id === 'bulk-update' && adminMissingDataTotal">
                                            {{ adminMissingDataTotal }}
                                        </span>
                                    </button>
                                </div>

                                <div v-if="adminLoading" class="admin-loading">
                                    <Spinner message="Loading administration data..." />
                                </div>

                                <template v-else>

                                    <!-- ADMIN OVERVIEW -->
                                    <template v-if="activeAdminTab === 'overview'">

                                        <div class="admin-welcome">
                                            <div>
                                                <span class="admin-eyebrow">GVDL ADMINISTRATION</span>
                                                <h2>Welcome back, {{ profile.username }}.</h2>
                                                <p>
                                                    You have {{ isOwner ? 'full owner' : 'administrator' }}
                                                    access to the GVDL management system.
                                                </p>
                                            </div>
                                            <div class="admin-welcome-icon">
                                                <svg viewBox="0 0 24 24">
                                                    <path d="M12 3 4 6v5c0 5 3.4 8.5 8 10 4.6-1.5 8-5 8-10V6l-8-3Z"></path>
                                                    <path d="m9 12 2 2 4-4"></path>
                                                </svg>
                                            </div>
                                        </div>

                                        <div class="admin-stat-grid">
                                            <div class="admin-stat-card">
                                                <span>Total Players</span>
                                                <strong>{{ adminStats.players }}</strong>
                                                <small>Registered accounts</small>
                                            </div>

                                            <div class="admin-stat-card">
                                                <span>Total Levels</span>
                                                <strong>{{ adminStats.levels }}</strong>
                                                <small>Levels in database</small>
                                            </div>

                                            <div class="admin-stat-card">
                                                <span>Pending Submissions</span>
                                                <strong>{{ adminStats.pending }}</strong>
                                                <small>Awaiting review</small>
                                            </div>

                                            <div class="admin-stat-card">
                                                <span>Player Records</span>
                                                <strong>{{ adminStats.records }}</strong>
                                                <small>Stored records</small>
                                            </div>
                                        </div>

                                        <div v-if="adminMissingDataNotifications.length" class="admin-missing-data-notice" role="status">
                                            <div class="admin-missing-data-heading">
                                                <div>
                                                    <h2>Level Data Alerts</h2>
                                                    <p>{{ adminMissingDataTotal }} entries need attention across {{ adminMissingDataNotifications.length }} alert{{ adminMissingDataNotifications.length === 1 ? '' : 's' }}.</p>
                                                </div>
                                                <span>{{ adminMissingDataNotifications.length }} alerts</span>
                                            </div>
                                            <div class="admin-missing-data-list">
                                                <div v-for="item in adminMissingDataNotifications" :key="item.type" class="admin-missing-data-row">
                                                    <div>
                                                        <strong>{{ item.label }}</strong>
                                                        <small>{{ item.count }} level{{ item.count === 1 ? '' : 's' }} {{ item.description || 'missing data' }}</small>
                                                    </div>
                                                    <button type="button" @click="setBulkUpdateType(item.bulkUpdateType || item.type); setAdminTab('bulk-update')">Review</button>
                                                </div>
                                            </div>
                                        </div>
                                        <div v-else-if="adminLevels.length" class="admin-missing-data-notice is-complete" role="status">
                                            <div>
                                                <h2>All Level Data Complete</h2>
                                                <p>All six Bulk Update data types have values for every level.</p>
                                            </div>
                                        </div>

                                        <div class="admin-overview-grid">
                                            <div class="admin-overview-card">
                                                <div class="admin-card-heading">
                                                    <div>
                                                        <h2>Submission Overview</h2>
                                                        <p>Current record submission statuses.</p>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        @click="setAdminTab('submissions')"
                                                    >
                                                        View all
                                                    </button>
                                                </div>

                                                <div class="admin-status-row">
                                                    <span>Pending</span>
                                                    <strong>{{ adminStats.pending }}</strong>
                                                </div>
                                                <div class="admin-status-row">
                                                    <span>Approved</span>
                                                    <strong>{{ adminStats.approved }}</strong>
                                                </div>
                                                <div class="admin-status-row">
                                                    <span>Rejected</span>
                                                    <strong>{{ adminStats.rejected }}</strong>
                                                </div>
                                            </div>

                                            <div class="admin-overview-card">
                                                <div class="admin-card-heading">
                                                    <div>
                                                        <h2>Administration</h2>
                                                        <p>Your current access level.</p>
                                                    </div>
                                                </div>

                                                <div class="admin-access-detail">
                                                    <span>Signed in as</span>
                                                    <strong>{{ profile.username }}</strong>
                                                </div>

                                                <div class="admin-access-detail">
                                                    <span>Permission level</span>
                                                    <strong class="admin-access-role">
                                                        {{ profile.role }}
                                                    </strong>
                                                </div>

                                                <div class="admin-access-detail">
                                                    <span>Admin accounts</span>
                                                    <strong>
                                                        {{ adminPlayers.filter(player => ['admin', 'owner'].includes(player.role?.toLowerCase())).length }}
                                                    </strong>
                                                </div>
                                            </div>
                                        </div>

                                        <div class="admin-overview-card admin-recent-activity">
                                            <div class="admin-card-heading">
                                                <div>
                                                    <h2>Recent Activity</h2>
                                                    <p>Latest recorded moderation actions.</p>
                                                </div>
                                                <button
                                                    type="button"
                                                    @click="setAdminTab('logs')"
                                                >
                                                    View logs
                                                </button>
                                            </div>

                                            <div v-if="adminLogs.length" class="admin-log-list">
                                                <div
                                                    v-for="(log, index) in adminLogs.slice(0, 5)"
                                                    :key="log.created_at + '-' + index"
                                                    class="admin-log-row"
                                                >
                                                    <div>
                                                        <strong>{{ log.action }}</strong>
                                                        <small>
                                                            {{ log.target_type || 'System' }}
                                                            <template v-if="log.target_id">
                                                                · {{ shortId(log.target_id) }}
                                                            </template>
                                                        </small>
                                                    </div>
                                                    <time>{{ formatDateTime(log.created_at) }}</time>
                                                </div>
                                            </div>

                                            <div v-else class="admin-empty-inline">
                                                No moderation activity has been recorded yet.
                                            </div>
                                        </div>

                                    </template>

                                    <!-- ADMIN SUBMISSIONS -->
                                    <template v-else-if="activeAdminTab === 'submissions'">

                                        <div class="admin-section-intro">
                                            <h2>Record Submissions</h2>
                                            <p>Review the records submitted by GVDL players.</p>
                                        </div>

                                        <div class="admin-list-context-switch" role="group" aria-label="Choose list context">
                                            <button type="button" :class="{ active: adminListContext === 'main' }" @click="adminListContext = 'main'">Main</button>
                                            <button type="button" :class="{ active: adminListContext === 'rated_plus' }" @click="adminListContext = 'rated_plus'">+</button>
                                        </div>


                                        <div v-if="adminError" class="admin-error" role="alert">{{ adminError }}</div>
                                        <p v-if="adminActionMessage" class="admin-import-message" :class="adminActionMessageType">{{ adminActionMessage }}</p>

                                        <div class="admin-review-toolbar">
                                            <div class="submission-filters admin-review-filters" role="group" aria-label="Filter record submissions by status">
                                                <button type="button" :class="{ active: adminSubmissionFilter === 'all' }" @click="adminSubmissionFilter = 'all'">All</button>
                                                <button type="button" :class="{ active: adminSubmissionFilter === 'pending' }" @click="adminSubmissionFilter = 'pending'">Pending</button>
                                                <button type="button" :class="{ active: adminSubmissionFilter === 'approved' }" @click="adminSubmissionFilter = 'approved'">Accepted</button>
                                                <button type="button" :class="{ active: adminSubmissionFilter === 'rejected' }" @click="adminSubmissionFilter = 'rejected'">Denied</button>
                                            </div>
                                            <label class="admin-review-sort">
                                                <span>Sort by</span>
                                                <select v-model="adminSubmissionSort" aria-label="Sort record submissions">
                                                    <option value="newest">Most recently interacted</option>
                                                    <option value="oldest">Least recently interacted</option>
                                                </select>
                                            </label>
                                        </div>

                                        <div v-if="filteredAdminSubmissions.length" class="admin-table-list">
                                            <article
                                                v-for="submission in filteredAdminSubmissions"
                                                :key="submission.id"
                                                class="admin-submission-card"
                                            >
                                                <div class="admin-submission-top">
                                                    <div>
                                                        <strong>{{ shortId(submission.id) }}</strong>
                                                        <small>Last interacted {{ formatDateTime(getSubmissionInteractionDate(submission)) }}</small>
                                                    </div>

                                                    <span
                                                        class="submission-status"
                                                        :class="submission.status"
                                                    >
                                                        {{ submission.status }}
                                                    </span>
                                                </div>

                                                <div class="admin-submission-details">
                                                    <div>
                                                        <span>Player</span>
                                                        <strong>{{ adminPlayers.find(player => player.id === submission.submitted_by)?.username || shortId(submission.submitted_by) }}</strong>
                                                    </div>
                                                    <div>
                                                        <span>Level ID</span>
                                                        <strong>{{ adminLevels.find(level => level.id === submission.level_id)?.name || shortId(submission.level_id) }}<span v-if="adminListContext === 'rated_plus' && !hasMainListPlacement(adminLevels.find(level => level.id === submission.level_id))" class="rated-plus-marker" title="Rated+ level" aria-label="Rated+ level">+</span></strong>
                                                    </div>
                                                    <div>
                                                        <span>Progress</span>
                                                        <strong>{{ submission.percentage }}%</strong>
                                                    </div>
                                                </div>

                                                <div class="admin-submission-actions">
                                                    <a
                                                        v-if="submission.video_url"
                                                        :href="submission.video_url"
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                    >
                                                        View Evidence
                                                    </a>
                                                    <span v-else>No evidence link</span>

                                                    <template v-if="submission.status === 'pending'">
                                                        <label class="admin-review-note">Moderator note
                                                            <textarea v-model="submission.reviewNote" rows="2" maxlength="500" placeholder="Optional feedback for the player..."></textarea>
                                                        </label>
                                                        <button type="button" class="account-submit" @click="reviewRecordSubmission(submission, 'approved')">Approve Record</button>
                                                        <button type="button" class="admin-refresh-button" @click="reviewRecordSubmission(submission, 'rejected')">Reject</button>
                                                    </template>
                                                    <p v-if="submission.moderator_note">Moderator note: {{ submission.moderator_note }}</p>
                                                </div>
                                            </article>
                                        </div>

                                        <div v-else class="empty-state">
                                            <h2>No submissions found</h2>
                                            <p>Player record submissions will appear here.</p>
                                        </div>

                                    </template>

                                    <!-- ADMIN LEVEL PROPOSALS -->
                                    <template v-else-if="activeAdminTab === 'level-submissions'">
                                        <div class="admin-section-intro">
                                            <h2>Level Proposals</h2>
                                            <p>Review proposed levels, verifier details, enjoyment ratings and suggested placements.</p>
                                        </div>

                                        <div class="admin-list-context-switch" role="group" aria-label="Choose list context">
                                            <button type="button" :class="{ active: adminListContext === 'main' }" @click="adminListContext = 'main'">Main</button>
                                            <button type="button" :class="{ active: adminListContext === 'rated_plus' }" @click="adminListContext = 'rated_plus'">+</button>
                                        </div>


                                        <div v-if="adminError" class="admin-error" role="alert">{{ adminError }}</div>
                                        <div class="admin-review-toolbar">
                                            <div class="submission-filters admin-review-filters" role="group" aria-label="Filter level proposals by status">
                                                <button type="button" :class="{ active: adminLevelSubmissionFilter === 'all' }" @click="adminLevelSubmissionFilter = 'all'">All</button>
                                                <button type="button" :class="{ active: adminLevelSubmissionFilter === 'pending' }" @click="adminLevelSubmissionFilter = 'pending'">Pending</button>
                                                <button type="button" :class="{ active: adminLevelSubmissionFilter === 'approved' }" @click="adminLevelSubmissionFilter = 'approved'">Accepted</button>
                                                <button type="button" :class="{ active: adminLevelSubmissionFilter === 'rejected' }" @click="adminLevelSubmissionFilter = 'rejected'">Denied</button>
                                            </div>
                                            <label class="admin-review-sort">
                                                <span>Sort by</span>
                                                <select v-model="adminLevelSubmissionSort" aria-label="Sort level proposals">
                                                    <option value="newest">Most recently interacted</option>
                                                    <option value="oldest">Least recently interacted</option>
                                                </select>
                                            </label>
                                        </div>

                                        <div v-if="filteredAdminLevelSubmissions.length" class="admin-table-list">
                                            <article v-for="submission in filteredAdminLevelSubmissions" :key="submission.id" class="admin-submission-card">
                                                <div class="admin-submission-top">
                                                    <div>
                                                        <strong>{{ submission.name }}</strong>
                                                        <small>Last interacted {{ formatDateTime(getSubmissionInteractionDate(submission)) }}</small>
                                                    </div>
                                                    <span class="submission-status" :class="submission.status">{{ submission.status }}</span>
                                                </div>

                                                <div class="admin-submission-details">
                                                    <div><span>Publisher(s)</span><strong>{{ (submission.creators || []).join(', ') }}</strong></div>
                                                    <div><span>Verifier</span><strong>{{ submission.verifier }}</strong></div>
                                                    <div><span>Recommended difficulty</span><strong>{{ normalizeDifficulty(submission.recommended_difficulty) }}</strong></div>
                                                    <div><span>Recommended enjoyment</span><strong>{{ submission.recommended_enjoyment }}</strong></div>
                                                    <div><span>Suggested rank</span><strong>#{{ submission.suggested_position }}</strong></div>
                                                </div>

                                                <div v-if="submission.status === 'pending'" class="admin-level-review-controls">
                                                    <label>
                                                        Final placement
                                                        <input v-model.number="submission.reviewPosition" type="number" min="1" step="1" />
                                                    </label>
                                                    <label>
                                                        Final difficulty
                                                        <select v-model="submission.reviewDifficulty">
                                                            <option v-for="difficulty in ['Insane Demon', 'Extreme Demon', 'Hard Demon', 'Medium Demon', 'Easy Demon', 'Non-demon']" :key="difficulty" :value="difficulty">{{ difficulty }}</option>
                                                        </select>
                                                    </label>
                                                    <label>
                                                        Final enjoyment
                                                        <select v-model="submission.reviewEnjoyment">
                                                            <option v-for="grade in ['S+', 'S', 'A+', 'A', 'B+', 'B', 'C+', 'C', 'D', 'F', 'F-']" :key="grade" :value="grade">{{ grade }}</option>
                                                        </select>
                                                    </label>
                                                </div>

                                                <div class="admin-submission-actions">
                                                    <a v-if="submission.verification_url" :href="submission.verification_url" target="_blank" rel="noopener noreferrer">View Verification</a>
                                                    <span v-else>No verification video link</span>
                                                    <template v-if="submission.status === 'pending'">
                                                        <button type="button" class="account-submit" @click="reviewLevelSubmission(submission, 'approved')">Approve & Add</button>
                                                        <button type="button" class="admin-refresh-button" @click="reviewLevelSubmission(submission, 'rejected')">Reject</button>
                                                    </template>
                                                    <p v-if="submission.moderator_note">{{ submission.moderator_note }}</p>
                                                </div>
                                            </article>
                                        </div>
                                        <div v-else class="empty-state">
                                            <h2>No level proposals</h2>
                                            <p>New level proposals will appear here for review.</p>
                                        </div>
                                    </template>

                                    <!-- ADMIN BULK UPDATE -->
                                    <template v-else-if="activeAdminTab === 'bulk-update'">
                                        <div class="admin-section-intro">
                                            <h2>Bulk Update</h2>
                                            <p>Choose a data type, edit any number of levels, then save all changes together.</p>
                                        </div>

                                        <div class="admin-list-context-switch" role="group" aria-label="Choose list context">
                                            <button type="button" :class="{ active: adminListContext === 'main' }" @click="adminListContext = 'main'">Main</button>
                                            <button type="button" :class="{ active: adminListContext === 'rated_plus' }" @click="adminListContext = 'rated_plus'">+</button>
                                        </div>


                                        <div class="admin-bulk-toolbar">
                                            <label for="bulk-update-type">Data type</label>
                                            <select id="bulk-update-type" :value="bulkUpdateType" @change="setBulkUpdateType($event.target.value)">
                                                <option value="difficulty">Difficulty</option>
                                                <option value="enjoyment">Enjoyment</option>
                                                <option value="id">ID</option>
                                                <option value="video">Video submission</option>
                                                <option value="publisher">Publisher</option>
                                                <option value="minimum-percent">Minimum percent</option>
                                            </select>
                                            <span>{{ bulkUpdateType === 'minimum-percent' ? 'Top 75' : adminContextLevels.length + ' levels' }}</span>
                                            <label class="admin-bulk-search">
                                                <span>Search</span>
                                                <input v-model.trim="bulkUpdateSearch" type="search" placeholder="Find a level..." aria-label="Search bulk update levels" />
                                            </label>
                                            <label class="admin-bulk-sort">
                                                <span>Sort</span>
                                                <select v-model="bulkUpdateSort" aria-label="Sort bulk update levels">
                                                    <option value="default">Default order</option>
                                                    <option value="missing-first">No Data First</option>
                                                </select>
                                            </label>
                                            <button type="button" class="account-submit admin-import-button" :disabled="bulkUpdateSaving || !isAdmin" @click="saveBulkUpdate">
                                                {{ bulkUpdateSaving ? 'Saving...' : 'Save Changes' }}
                                            </button>
                                        </div>
                                        <p v-if="bulkUpdateMessage" class="admin-import-message success">{{ bulkUpdateMessage }}</p>
                                        <p v-if="bulkUpdateError" class="admin-error">{{ bulkUpdateError }}</p>

                                        <div v-if="adminContextLevels.length" class="admin-bulk-list">
                                            <div
                                                v-for="level in filteredBulkUpdateLevels"
                                                :key="level.id"
                                                class="admin-bulk-row"
                                                :class="{
                                                    'is-missing': isBulkUpdateMissing(level),
                                                    'is-dirty': !isBulkUpdateMissing(level) && isBulkUpdateDirty(level),
                                                    'is-saved': isBulkUpdateSaved(level)
                                                }"
                                            >
                                                <div class="admin-bulk-level-heading">
                                                    <strong>{{ level.name || 'Unnamed level' }}</strong>
                                                    <span class="admin-bulk-publisher">Publisher: {{ level.author?.trim() || 'missing' }}</span>
                                                </div>
                                                <input
                                                    v-if="bulkUpdateType === 'difficulty'"
                                                    :value="bulkUpdateValue(level)"
                                                    @input="bulkUpdateDrafts[level.id] = $event.target.value"
                                                    list="bulk-difficulty-options"
                                                    placeholder="Missing"
                                                    :disabled="bulkUpdateSaving"
                                                />
                                                <div v-else class="admin-bulk-input-wrap">
                                                    <input
                                                        :value="bulkUpdateValue(level)"
                                                        @input="bulkUpdateDrafts[level.id] = $event.target.value"
                                                        :type="bulkUpdateType === 'video' ? 'url' : (bulkUpdateType === 'minimum-percent' ? 'number' : 'text')"
                                                        :min="bulkUpdateType === 'minimum-percent' ? 0 : null"
                                                        :max="bulkUpdateType === 'minimum-percent' ? 100 : null"
                                                        :step="bulkUpdateType === 'minimum-percent' ? 1 : null"
                                                        :placeholder="bulkUpdateType === 'video' ? 'No video submission' : (bulkUpdateType === 'minimum-percent' ? 'Enter percent (0–100)' : 'Missing')"
                                                        :disabled="bulkUpdateSaving"
                                                    />
                                                    <button
                                                        v-if="bulkUpdateType === 'minimum-percent' && Number(bulkUpdateValue(level)) === 100"
                                                        type="button"
                                                        class="admin-refresh-button"
                                                        :disabled="bulkUpdateSaving"
                                                        @click="toggleBulkUpdate100Override(level)"
                                                    >{{ bulkUpdate100Overrides[level.id] ? 'Remove 100% override' : 'Allow 100%' }}</button>
                                                </div>
                                            </div>
                                            <p v-if="!filteredBulkUpdateLevels.length" class="account-hint">No levels match your search in this section.</p>
                                            <datalist id="bulk-difficulty-options">
                                                <option value="Extreme Demon"></option>
                                                <option value="Insane Demon"></option>
                                                <option value="Hard Demon"></option>
                                                <option value="Medium Demon"></option>
                                                <option value="Easy Demon"></option>
                                                <option value="Non-demon"></option>
                                            </datalist>
                                        </div>
                                        <div v-else class="empty-state">
                                            <h2>No levels found</h2>
                                            <p>No levels are currently assigned to this list.</p>
                                        </div>
                                    </template>

                                    <!-- ADMIN LEVEL MANAGEMENT -->
                                    <template v-else-if="activeAdminTab === 'levels'">

                                        <div class="admin-section-intro">
                                            <h2>Level Management</h2>
                                            <p>Create, edit, position and remove levels across every GVDL list.</p>
                                        </div>

                                        <div class="admin-list-context-switch" role="group" aria-label="Choose list context">
                                            <button type="button" :class="{ active: adminListContext === 'main' }" @click="adminListContext = 'main'">Main</button>
                                            <button type="button" :class="{ active: adminListContext === 'rated_plus' }" @click="adminListContext = 'rated_plus'">+</button>
                                        </div>


                                        <button
                                            type="button"
                                            class="account-submit admin-import-button"
                                            style="margin-bottom: 18px;"
                                            :disabled="!isAdmin || levelEditorSaving"
                                            @click="openLevelEditor()"
                                        >
                                            Add New Level
                                        </button>

                                        <template v-if="adminListContext === 'rated_plus'">
                                        <div class="admin-section-intro">
                                            <h2>Rated+ Management</h2>
                                            <p>Add and position extra Rated+ entries. Main List levels are included automatically and keep their exact relative order.</p>
                                        </div>

                                        <div v-if="adminError" class="admin-error" role="alert">{{ adminError }}</div>
                                        <p v-if="importMessage" class="admin-import-message" :class="importMessageType">{{ importMessage }}</p>

                                        <div class="admin-import-card">
                                            <div class="admin-import-card-heading">
                                                <div>
                                                    <h3>Main List levels included automatically</h3>
                                                    <p>Every Main List level is also part of Rated+ and keeps its Main List relative order.</p>
                                                </div>
                                            </div>
                                            <div class="rated-plus-extra-list">
                                                <article v-for="level in adminContextLevels.filter(item => hasMainListPlacement(item))" :key="level.id" class="rated-plus-extra-row">
                                                    <div class="rated-plus-extra-main">
                                                        <strong>{{ level.name }}</strong>
                                                        <span>Main List #{{ getMainListPosition(level) }} · Included automatically</span>
                                                    </div>
                                                </article>
                                            </div>
                                        </div>

                                        <div class="admin-import-card">
                                            <div class="admin-import-card-heading">
                                                <div>
                                                    <h3>Add an existing level</h3>
                                                    <p>Only levels outside the Main List can be added as extra Rated+ entries.</p>
                                                </div>
                                            </div>
                                            <div class="admin-bulk-toolbar">
                                                <label class="admin-bulk-search">
                                                    <span>Find level</span>
                                                    <input v-model.trim="ratedPlusSearch" type="search" placeholder="Search levels..." />
                                                </label>
                                                <label>
                                                    <span>Level</span>
                                                    <select v-model="ratedPlusAddLevelId">
                                                        <option value="">Choose a level...</option>
                                                        <option
                                                            v-for="level in adminLevels.filter(level => !adminListEntries.some(entry => entry.list_key === 'main' && entry.level_id === level.id) && !ratedPlusExtras.some(entry => entry.level_id === level.id) && [level.name, level.author].some(value => String(value || '').toLowerCase().includes(ratedPlusSearch.toLowerCase())))"
                                                            :key="level.id"
                                                            :value="level.id"
                                                        >{{ level.name }}</option>
                                                    </select>
                                                </label>
                                                <label>
                                                    <span>Insert after Main List position</span>
                                                    <select v-model.number="ratedPlusAddAnchor">
                                                        <option :value="0">Before #1</option>
                                                        <option v-for="position in adminListEntries.filter(entry => entry.list_key === 'main').length" :key="position" :value="position">After #{{ position }}</option>
                                                    </select>
                                                </label>
                                                <button type="button" class="account-submit admin-import-button" :disabled="ratedPlusSaving || !ratedPlusAddLevelId || !isAdmin" @click="addRatedPlusEntry">
                                                    {{ ratedPlusSaving ? 'Adding...' : 'Add to Rated+' }}
                                                </button>
                                            </div>
                                        </div>

                                        <div class="admin-import-card">
                                            <div class="admin-import-card-heading">
                                                <div>
                                                    <h3>Extra Rated+ entries</h3>
                                                    <p>{{ ratedPlusExtras.length }} additional entries. Their positions are calculated around the fixed Main List sequence.</p>
                                                </div>
                                            </div>
                                            <div v-if="ratedPlusExtras.length" class="rated-plus-extra-list">
                                                <article v-for="(extra, extraIndex) in ratedPlusExtras" :key="extra.id" class="rated-plus-extra-row">
                                                    <div class="rated-plus-extra-main">
                                                        <strong>{{ adminLevels.find(level => level.id === extra.level_id)?.name || 'Unknown level' }}<span class="rated-plus-marker" title="Rated+ level" aria-label="Rated+ level">+</span></strong>
                                                        <span>{{ extra.after_main_position === 0 ? 'Before Main List #1' : 'After Main List #' + extra.after_main_position }} · Extra order {{ extra.sort_order }}</span>
                                                        <div class="rated-plus-reorder-controls" aria-label="Reorder extra Rated+ level">
                                                            <button type="button" class="admin-refresh-button" :disabled="ratedPlusSaving || !isAdmin || extraIndex === 0" aria-label="Move up in Rated+" title="Move up" @click="moveRatedPlusEntry(extra, -1)">↑</button>
                                                            <button type="button" class="admin-refresh-button" :disabled="ratedPlusSaving || !isAdmin || extraIndex === ratedPlusExtras.length - 1" aria-label="Move down in Rated+" title="Move down" @click="moveRatedPlusEntry(extra, 1)">↓</button>
                                                        </div>
                                                        <label class="rated-plus-position-control">
                                                            <span>Placement</span>
                                                            <select :value="extra.after_main_position" :disabled="ratedPlusSaving || !isAdmin" @change="moveRatedPlusEntryToAnchor(extra, Number($event.target.value))">
                                                                <option :value="0">Before #1</option>
                                                                <option v-for="position in adminListEntries.filter(entry => entry.list_key === 'main').length" :key="position" :value="position">After #{{ position }}</option>
                                                            </select>
                                                        </label>
                                                    </div>
                                                    <button type="button" class="admin-refresh-button" :disabled="ratedPlusSaving || !isAdmin" @click="removeRatedPlusEntry(extra)">Remove</button>
                                                </article>
                                            </div>
                                            <div v-else class="admin-empty-inline">No extra entries yet. Rated+ currently mirrors the Main List.</div>
                                        </div>

                                        </template>
                                        <template v-else>
                                        

                                        <div class="admin-import-card">
                                            <div class="admin-import-card-heading">
                                                <div>
                                                    <h3>Main List Database Import</h3>
                                                </div>
                                            </div>

                                            <button
                                                type="button"
                                                class="account-submit admin-import-button"
                                                :disabled="importingLevels || !isAdmin"
                                                @click="importMainList"
                                            >
                                                {{
                                                    importingLevels
                                                        ? 'Importing Main List...'
                                                        : 'Import 150 Main List Levels'
                                                }}
                                            </button>

                                            <div
                                                v-if="importingLevels"
                                                class="admin-import-progress"
                                            >
                                                <div class="admin-import-progress-track">
                                                    <div
                                                        class="admin-import-progress-fill"
                                                        :style="{ width: importProgress + '%' }"
                                                    ></div>
                                                </div>
                                                <span>{{ importProgress }}%</span>
                                            </div>

                                            <p
                                                v-if="importMessage"
                                                class="admin-import-message"
                                                :class="importMessageType"
                                            >
                                                {{ importMessage }}
                                            </p>
                                        </div>

                                        <div v-if="adminContextLevels.length" class="admin-data-list">
                                            <article
                                                v-for="level in adminContextLevels"
                                                :key="level.id"
                                                class="admin-data-row"
                                            >
                                                <div class="admin-data-main">
                                                    <strong>{{ level.name || 'Unnamed level' }}<span v-if="adminListContext === 'rated_plus' && !hasMainListPlacement(level)" class="rated-plus-marker" title="Rated+ level" aria-label="Rated+ level">+</span></strong>
                                                    <small>
                                                        Publisher: {{ level.author || 'Unknown' }}
                                                        <template v-if="level.verifier">
                                                            · Verifier: {{ level.verifier }}
                                                        </template>
                                                        <template v-if="level.difficulty">
                                                            · {{ normalizeDifficulty(level.difficulty) }}
                                                        </template>
                                                    </small>
                                                    
                                                </div>

                                                <div
                                                    v-if="hasMainListPlacement(level)"
                                                    class="admin-level-position"
                                                >
                                                    <label :for="'level-position-' + level.id">
                                                        Position
                                                    </label>

                                                    <input
                                                        :id="'level-position-' + level.id"
                                                        v-model.number="levelPositionDrafts[level.id]"
                                                        type="number"
                                                        min="1"
                                                        max="150"
                                                        step="1"
                                                        :disabled="!!savingLevelPosition || importingLevels"
                                                    />

                                                    <button
                                                        type="button"
                                                        class="admin-refresh-button"
                                                        :disabled="
                                                            !!savingLevelPosition ||
                                                            importingLevels ||
                                                            Number(levelPositionDrafts[level.id]) === Number(getMainListPosition(level))
                                                        "
                                                        @click="saveLevelPosition(level)"
                                                    >
                                                        {{
                                                            savingLevelPosition === level.id
                                                                ? 'Saving...'
                                                                : 'Save'
                                                        }}
                                                    </button>
                                                </div>

                                                <div v-else class="admin-data-meta">
                                                    <span>{{ level.game_id || 'No game ID' }}</span>
                                                    <small>{{ formatDate(level.created_at) }}</small>
                                                </div>
                                            </article>
                                        </div>

                                        <div v-else class="empty-state">
                                            <h2>No levels found</h2>
                                            <p>Use Add New Level to create a level, or import the Main List.</p>
                                        </div>

                                        

                                        </template>

                                        <div class="admin-import-card">
                                            <div class="admin-import-card-heading">
                                                <div>
                                                    <h3>All database levels</h3>
                                                    <p>Search and edit any level in the database, whether or not it belongs to Main List or Rated+.</p>
                                                </div>
                                                <span class="account-hint">{{ filteredAdminDatabaseLevels.length }} of {{ adminLevels.length }}</span>
                                            </div>
                                            <label class="admin-bulk-search">
                                                <span>Search all levels</span>
                                                <input v-model.trim="levelManagementSearch" type="search" placeholder="Name, publisher, verifier or ID..." />
                                            </label>
                                            <div v-if="filteredAdminDatabaseLevels.length" class="admin-data-list" style="margin-top: 14px;">
                                                <article v-for="level in filteredAdminDatabaseLevels" :key="level.id" class="admin-data-row">
                                                    <div class="admin-data-main">
                                                        <strong>{{ level.name || 'Unnamed level' }}</strong>
                                                        <small>
                                                            {{ level.author || 'Unknown publisher' }}
                                                            <template v-if="level.verifier"> · Verifier: {{ level.verifier }}</template>
                                                            <template v-if="hasMainListPlacement(level)"> · Main #{{ getMainListPosition(level) }}</template>
                                                            <template v-else-if="ratedPlusExtras.some(entry => entry.level_id === level.id)"> · Rated+ only</template>
                                                            <template v-if="level.game_id"> · ID: {{ level.game_id }}</template>
                                                        </small>
                                                    </div>
                                                    <button type="button" class="admin-refresh-button" :disabled="!isAdmin || levelEditorSaving" @click="openLevelEditor(level)">Edit Level</button>
                                                </article>
                                            </div>
                                            <div v-else class="admin-empty-inline">No matching levels found.</div>
                                        </div>

<div
                                            v-if="levelEditorOpen && levelEditorDraft"
                                            class="admin-level-editor-overlay"
                                        >
                                            <form
                                                class="account-content-section admin-level-editor-form"
                                                @submit.prevent="saveLevelEditor"
                                            >
                                                <div class="content-section-heading admin-level-editor-heading">
                                                    <div>
                                                        <h2>{{ levelEditorDraft.id ? 'Edit Level' : 'Create Level' }}</h2>
                                                        <p>Update level details, list membership, positions and player records.</p>
                                                    </div>
                                                    <button type="button" class="admin-refresh-button" :disabled="levelEditorSaving" @click="closeLevelEditor">Close</button>
                                                </div>

                                                <div v-if="levelEditorError" class="admin-error">{{ levelEditorError }}</div>

                                                <div class="admin-level-fields-grid">
                                                    <label>Level Name
                                                        <input v-model="levelEditorDraft.name" required maxlength="200" />
                                                    </label>
                                                    <label>Publisher
                                                        <input v-model="levelEditorDraft.author" />
                                                    </label>
                                                    <label>Verifier
                                                        <input v-model="levelEditorDraft.verifier" />
                                                    </label>
                                                    <label>Game ID
                                                        <input v-model="levelEditorDraft.game_id" />
                                                    </label>
                                                    <label>Legacy Path
                                                        <input v-model="levelEditorDraft.legacy_path" />
                                                    </label>
                                                    <label>Verification URL
                                                        <input v-model="levelEditorDraft.verification_url" type="url" />
                                                    </label>
                                                    <label>Showcase URL
                                                        <input v-model="levelEditorDraft.showcase_url" type="url" />
                                                    </label>
                                                    <label>Points Reward
                                                        <input v-model.number="levelEditorDraft.points_reward" type="number" min="0" step="0.01" />
                                                    </label>
                                                    <label>Percent to Qualify
                                                        <input v-model.number="levelEditorDraft.percent_to_qualify" type="number" min="0.01" max="100" step="0.01" required />
                                                    </label>
                                                    <label>Difficulty
                                                        <select v-model="levelEditorDraft.difficulty">
                                                            <option value="Insane Demon">Insane Demon</option>
                                                            <option value="Extreme Demon">Extreme Demon</option>
                                                            <option value="Hard Demon">Hard Demon</option>
                                                            <option value="Medium Demon">Medium Demon</option>
                                                            <option value="Easy Demon">Easy Demon</option>
                                                            <option value="Non-demon">Non-demon</option>
                                                        </select>
                                                    </label>
                                                    <label>Enjoyment
                                                        <input v-model="levelEditorDraft.enjoyment" />
                                                    </label>
                                                </div>

                                                <div class="admin-level-editor-section">
                                                    <div class="admin-level-editor-section-heading">
                                                        <h3>List Placement</h3>
                                                        <p class="account-hint">Every non-legacy level must have a Rated+ position. Main List placement is optional.</p>
                                                    </div>
                                                    <div class="admin-level-list-row">
                                                        <label>Rated+ Position</label>
                                                        <input
                                                            v-if="!levelEditorDraft.legacy_path && levelEditorDraft.listKeys.includes('main')"
                                                            :value="getRatedPlusPositionForMainPosition(levelEditorDraft.listPositions.main)"
                                                            type="number"
                                                            disabled
                                                            aria-label="Rated+ position"
                                                        />
                                                        <input
                                                            v-else-if="!levelEditorDraft.legacy_path"
                                                            v-model.number="levelEditorDraft.ratedPlusPosition"
                                                            type="number"
                                                            min="1"
                                                            step="1"
                                                            required
                                                            aria-label="Rated+ position"
                                                        />
                                                        <span v-else class="account-hint">Legacy levels are not placed in Rated+.</span>
                                                    </div>
                                                    <div class="admin-level-list-row">
                                                        <label style="display:flex; align-items:center; gap:9px;">
                                                            <input
                                                                type="checkbox"
                                                                :checked="levelEditorDraft.listKeys.includes('main')"
                                                                @change="levelEditorDraft.listKeys = $event.target.checked ? ['main'] : []"
                                                            />
                                                            Main List
                                                        </label>
                                                        <input
                                                            v-if="levelEditorDraft.listKeys.includes('main')"
                                                            v-model.number="levelEditorDraft.listPositions.main"
                                                            type="number"
                                                            min="1"
                                                            step="1"
                                                            required
                                                            aria-label="Main List position"
                                                        />
                                                        <span v-else class="account-hint">Not included</span>
                                                    </div>
                                                </div>

                                                <div class="admin-level-editor-section admin-records-section">
                                                    <div class="admin-level-editor-section-heading admin-records-heading">
                                                        <div>
                                                            <h3>Player Records and Victors</h3>
                                                            <p class="account-hint">Add completions or progress records. Use 100% for a completion and any lower percentage for progress. First Victor is optional.</p>
                                                        </div>
                                                        <button type="button" class="admin-refresh-button" :disabled="levelEditorRecordsLoading || levelEditorSaving" @click="addLevelEditorRecord">Add Record</button>
                                                    </div>

                                                    <div v-if="levelEditorRecordsLoading" class="account-hint" style="margin-top:14px;"><Spinner message="Loading this level’s player records..." /></div>
                                                    <div v-else-if="levelEditorRecords.length" class="admin-level-record-list">
                                                        <article v-for="(record, index) in levelEditorRecords" :key="record.id || 'new-' + index" class="admin-level-record-card">
                                                            <div class="admin-level-record-fields">
                                                                <label>Player Name
                                                                    <input v-model="record.player_name" required />
                                                                </label>
                                                                <label>Percentage
                                                                    <input v-model.number="record.percentage" type="number" min="0.01" max="100" step="0.01" required />
                                                                </label>
                                                            </div>
                                                            <div class="admin-level-record-actions">
                                                                <label class="admin-first-victor-toggle">
                                                                    <input type="checkbox" :checked="record.is_first_victor" @change="setFirstVictorRecord(index, $event.target.checked)" />
                                                                    <span>First Victor</span>
                                                                </label>
                                                                <button type="button" class="admin-refresh-button admin-remove-record" @click="removeLevelEditorRecord(index)">Remove Record</button>
                                                            </div>
                                                        </article>
                                                    </div>
                                                    <p v-else class="account-hint" style="margin-top:14px;">No player records have been added to this level yet.</p>
                                                </div>

                                                <div class="admin-level-editor-footer">
                                                    <button
                                                        v-if="levelEditorDraft.id"
                                                        type="button"
                                                        class="admin-refresh-button"
                                                        :disabled="levelEditorSaving || levelDeleting"
                                                        @click="deleteLevel(adminLevels.find(item => item.id === levelEditorDraft.id))"
                                                    >{{ levelDeleting ? 'Deleting...' : 'Delete Level' }}</button>
                                                    <div style="display:flex; gap:10px; margin-left:auto;">
                                                        <button type="button" class="admin-refresh-button" :disabled="levelEditorSaving" @click="closeLevelEditor">Cancel</button>
                                                        <button type="submit" class="account-submit" :disabled="levelEditorSaving">
                                                            {{ levelEditorSaving ? 'Saving...' : 'Save Level' }}
                                                        </button>
                                                    </div>
                                                </div>
                                            </form>
                                        </div>

                                    </template>

                                    <!-- ADMIN PLAYER MANAGEMENT -->
                                    <template v-else-if="activeAdminTab === 'players'">

                                        <div class="admin-section-intro">
                                            <h2>Player Management</h2>
                                            <p>View registered GVDL accounts and their current roles.</p>
                                        </div>

                                        <div v-if="adminError" class="admin-error" role="alert">{{ adminError }}</div>
                                        <p v-if="adminActionMessage" class="admin-import-message" :class="adminActionMessageType">{{ adminActionMessage }}</p>
                                        <p class="account-hint">Temporary suspensions expire automatically. Permanent bans block future sign-ins. Only the Owner can moderate administrator accounts.</p>

                                        <div v-if="adminPlayers.length" class="admin-data-list">
                                            <article
                                                v-for="player in adminPlayers"
                                                :key="player.id"
                                                class="admin-data-row"
                                            >
                                                <div class="admin-data-main">
                                                    <strong>{{ player.username || 'Unknown player' }}</strong>
                                                    <small>{{ shortId(player.id) }}</small>
                                                </div>
                                                <div class="admin-data-meta">
                                                    <span class="admin-player-role" :class="player.role">{{ player.role || 'player' }}</span>
                                                    <span v-if="player.restriction" class="submission-status rejected">{{ player.restriction.status }}</span>
                                                    <small>Joined {{ formatDate(player.created_at) }}</small>
                                                    <small v-if="player.restriction?.expires_at">Until {{ formatDateTime(player.restriction.expires_at) }}</small>
                                                    <small v-if="player.restriction?.reason">Reason: {{ player.restriction.reason }}</small>
                                                </div>
                                                <div v-if="player.role !== 'owner' && (player.role !== 'admin' || isOwner)" class="admin-account-actions">
                                                    <label>Reason
                                                        <input v-model="player.moderationReason" maxlength="500" placeholder="Reason for action" />
                                                    </label>
                                                    <label v-if="!player.restriction || player.restriction.status !== 'banned'">Suspension
                                                        <select v-model.number="player.suspensionDays">
                                                            <option :value="1">1 day</option>
                                                            <option :value="7">7 days</option>
                                                            <option :value="30">30 days</option>
                                                            <option :value="90">90 days</option>
                                                        </select>
                                                    </label>
                                                    <button v-if="!player.restriction" type="button" class="admin-refresh-button" @click="moderateAccount(player, 'suspend')">Suspend</button>
                                                    <button v-if="!player.restriction" type="button" class="admin-refresh-button admin-remove-record" @click="moderateAccount(player, 'ban')">Permanent Ban</button>
                                                    <button v-if="player.restriction" type="button" class="account-submit" @click="moderateAccount(player, 'lift')">Lift Restriction</button>
                                                </div>
                                            </article>
                                        </div>

                                        <div v-else class="empty-state">
                                            <h2>No players found</h2>
                                            <p>Registered accounts will appear here.</p>
                                        </div>

                                    </template>

                                    <!-- OWNER ADMIN MANAGEMENT -->
                                    <template v-else-if="activeAdminTab === 'admins' && isOwner">

                                        <div class="admin-section-intro">
                                            <h2>Admin Management</h2>
                                            <p>Manage account roles. Promote players to administrators or remove administrator access.</p>
                                        </div>

                                        <p v-if="adminError" class="admin-error" role="alert">{{ adminError }}</p>
                                        <p v-if="adminActionMessage" class="admin-import-message" :class="adminActionMessageType">{{ adminActionMessage }}</p>
                                        <p class="account-hint">Only the Owner can grant or remove administrator access. The Owner account cannot be changed.</p>

                                        <div class="admin-data-list">
                                            <article
                                                v-for="player in adminPlayers"
                                                :key="player.id"
                                                class="admin-data-row"
                                            >
                                                <div class="admin-data-main">
                                                    <strong>{{ player.username }}</strong>
                                                    <small>{{ shortId(player.id) }}</small>
                                                </div>
                                                <div class="admin-data-meta">
                                                    <span
                                                        class="admin-player-role"
                                                        :class="player.role"
                                                    >
                                                        {{ player.role }}
                                                    </span>
                                                    <small>Joined {{ formatDate(player.created_at) }}</small>
                                                    <template v-if="player.role !== 'owner'">
                                                        <select v-model="player.roleDraft" aria-label="Account role">
                                                            <option value="player">Player</option>
                                                            <option value="admin">Admin</option>
                                                        </select>
                                                        <button type="button" class="admin-refresh-button" :disabled="player.roleDraft === player.role" @click="changeAccountRole(player)">Save Role</button>
                                                    </template>
                                                </div>
                                            </article>

                                            <div
                                                v-if="!adminPlayers.length"
                                                class="admin-empty-inline"
                                            >
                                                No administrator accounts found.
                                            </div>
                                        </div>

                                    </template>

                                    <!-- GLOBAL NOTIFICATION COMPOSER -->
                                    <template v-else-if="activeAdminTab === 'notifications'">
                                        <div class="admin-section-intro">
                                            <h2>Global Notifications</h2>
                                            <p>Send an announcement to every registered GVDL player. You can optionally attach a level so the notification opens that level.</p>
                                        </div>

                                        <form class="admin-global-notification-form" @submit.prevent="sendAdminNotification">
                                            <label>
                                                <span>Notification title</span>
                                                <input v-model.trim="adminNotificationTitle" type="text" maxlength="120" placeholder="e.g. New update to the Main List" required />
                                            </label>
                                            <label>
                                                <span>Message</span>
                                                <textarea v-model.trim="adminNotificationMessage" rows="4" maxlength="1000" placeholder="Write your announcement..." required></textarea>
                                            </label>
                                            <label>
                                                <span>Attach a level (optional)</span>
                                                <select v-model="adminNotificationLevelId">
                                                    <option value="">No level attached</option>
                                                    <option v-for="level in adminLevels" :key="level.id" :value="level.id">{{ level.name }}</option>
                                                </select>
                                            </label>
                                            <p class="admin-notification-hint">The announcement will appear in the Global tab for all registered accounts.</p>
                                            <button class="account-submit" type="submit" :disabled="adminNotificationSending || !adminNotificationTitle || !adminNotificationMessage">
                                                {{ adminNotificationSending ? 'Sending...' : 'Send global notification' }}
                                            </button>
                                        </form>
                                        <p v-if="adminActionMessage" class="admin-import-message" :class="adminActionMessageType">{{ adminActionMessage }}</p>
                                    </template>

                                    <!-- MODERATION LOGS -->
                                    <template v-else-if="activeAdminTab === 'logs'">

                                        <div class="admin-section-intro">
                                            <h2>Moderation Activity Logs</h2>
                                            <p>Review the latest administrative actions recorded by GVDL.</p>
                                        </div>

                                        <div v-if="adminLogs.length" class="admin-log-list admin-full-log-list">
                                            <article
                                                v-for="(log, index) in adminLogs"
                                                :key="log.created_at + '-' + index"
                                                class="admin-log-row"
                                            >
                                                <div>
                                                    <strong>{{ log.action }}</strong>
                                                    <small>
                                                        {{ log.target_type || 'System' }}
                                                        <template v-if="log.target_id">
                                                            · {{ shortId(log.target_id) }}
                                                        </template>
                                                    </small>
                                                    <small v-if="log.details">
                                                        {{ JSON.stringify(log.details) }}
                                                    </small>
                                                </div>
                                                <time>{{ formatDateTime(log.created_at) }}</time>
                                            </article>
                                        </div>

                                        <div v-else class="empty-state">
                                            <h2>No activity recorded</h2>
                                            <p>Future moderation actions will appear here.</p>
                                        </div>

                                    </template>

                                </template>

                            </template>

                        </section>

                    </template>
                </template>

                <!-- LOGIN AND REGISTRATION -->
                <template v-else>
                    <div class="account-card account-login-card">

                        <div class="account-heading">
                            <h1>GVDL Account</h1>
                            <p>Access your GVDL player account.</p>
                        </div>

                        <div class="account-tabs">
                            <button
                                type="button"
                                :class="{ active: activeTab === 'login' }"
                                @click="switchTab('login')"
                            >
                                Login
                            </button>

                            <button
                                type="button"
                                :class="{ active: activeTab === 'register' }"
                                @click="switchTab('register')"
                            >
                                Register
                            </button>
                        </div>

                        <form
                            v-if="activeTab === 'login'"
                            class="account-form"
                            @submit.prevent="login"
                        >
                            <h2>Welcome back!</h2>

                            <label for="account-email">Email Address</label>
                            <input
                                id="account-email"
                                v-model="email"
                                type="email"
                                placeholder="Enter your email"
                                autocomplete="email"
                                required
                            />

                            <label for="account-password">Password</label>
                            <input
                                id="account-password"
                                v-model="password"
                                type="password"
                                placeholder="Enter your password"
                                autocomplete="current-password"
                                required
                            />

                            <button class="account-submit" type="submit" :disabled="loading">
                                {{ loading ? 'Logging in...' : 'Login' }}
                            </button>
                        </form>

                        <form
                            v-else
                            class="account-form"
                            @submit.prevent="register"
                        >
                            <h2>Create an account</h2>

                            <label for="account-username">Username</label>
                            <input
                                id="account-username"
                                v-model="username"
                                type="text"
                                placeholder="Choose a username"
                                autocomplete="username"
                                minlength="3"
                                maxlength="20"
                                required
                            />

                            <p class="account-hint">
                                3–20 characters. Letters, numbers and underscores only.
                            </p>

                            <p class="account-hint">
                                Already on the leaderboard? Enter your exact existing leaderboard username to connect your profile and records automatically.
                            </p>

                            <label for="register-email">Email Address</label>
                            <input
                                id="register-email"
                                v-model="email"
                                type="email"
                                placeholder="Enter your email"
                                autocomplete="email"
                                required
                            />

                            <label for="register-password">Password</label>
                            <input
                                id="register-password"
                                v-model="password"
                                type="password"
                                placeholder="Create a password"
                                autocomplete="new-password"
                                minlength="8"
                                required
                            />

                            <p class="account-hint">
                                Your password must be at least 8 characters long.
                            </p>

                            <button class="account-submit" type="submit" :disabled="loading">
                                {{ loading ? 'Creating account...' : 'Register' }}
                            </button>
                        </form>

                        <p v-if="message" class="account-message" :class="messageType">
                            {{ message }}
                        </p>

                        <p class="account-footer">GRAB VR Demon List</p>
                    </div>
                </template>

            </div>
        </main>
    `,
};
