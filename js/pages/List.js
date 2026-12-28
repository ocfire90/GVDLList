import { store } from "../main.js";
import { embed, normalizeDifficulty, getDifficultyFaceUrl, localize } from "../util.js";
import { score } from "../score.js";
import { fetchList } from "../content.js";

import Spinner from "../components/Spinner.js";
import LevelAuthors from "../components/List/LevelAuthors.js";


export default {
    components: { Spinner, LevelAuthors },
    props: ['indexFile'],
    template: `
        <main v-if="loading">
            <Spinner></Spinner>
        </main>
        <main v-else class="page-list" :class="{ 'mobile-level-open': mobileLevelOpen }" :style="{ '--completed-highlight-color': completedHighlightColor, '--completed-highlight-background': completedHighlightBackground }">
            <div class="list-container">
                <div class="list-search">
                    <div class="list-search-controls">
                        <input
                            v-model.trim="searchQuery"
                            type="search"
                            placeholder="Search levels..."
                            aria-label="Search levels"
                        />
                        <div class="list-filter" ref="filterPopover">
                            <button
                                class="list-filter-toggle"
                                type="button"
                                :aria-expanded="filtersOpen ? 'true' : 'false'"
                                aria-haspopup="dialog"
                                @click.stop="filtersOpen = !filtersOpen"
                            >
                                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7 12h10m-7 6h4" /></svg>
                                <span>Filters</span>
                                <span v-if="activeFilterCount" class="list-filter-count">{{ activeFilterCount }}</span>
                            </button>
                            <div v-if="filtersOpen" class="list-filter-backdrop" aria-hidden="true" @click.stop="filtersOpen = false"></div>
                            <div v-if="filtersOpen" class="list-filter-popover" role="dialog" aria-modal="true" aria-label="Filter levels" @click.stop>
                                <div class="list-filter-heading">
                                    <strong>Filter levels</strong>
                                    <button type="button" class="list-filter-close" aria-label="Close filters" @click="filtersOpen = false">×</button>
                                </div>
                                <label class="list-filter-option">
                                    <input v-model="favouritesOnly" type="checkbox" />
                                    <span>Favourited levels</span>
                                </label>
                                <label class="list-filter-option" :class="{ 'is-disabled': !currentUsername }">
                                    <input v-model="beatenOnly" type="checkbox" :disabled="!currentUsername" />
                                    <span>Levels I've beaten</span>
                                </label>
                                <p v-if="!currentUsername" class="list-filter-hint">Sign in to filter your completions.</p>
                                <div class="list-filter-divider"></div>
                                <section class="list-filter-group">
                                    <strong>Difficulty</strong>
                                    <label v-for="difficulty in availableDifficulties" :key="difficulty" class="list-filter-option">
                                        <input type="checkbox" :checked="selectedDifficulties.includes(difficulty)" @change="toggleDifficulty(difficulty, $event.target.checked)" />
                                        <span>{{ difficulty }}</span>
                                    </label>
                                </section>
                                <div class="list-filter-divider"></div>
                                <section class="list-filter-group">
                                    <strong>Enjoyment</strong>
                                    <label v-for="enjoyment in availableEnjoyments" :key="enjoyment" class="list-filter-option">
                                        <input type="checkbox" :checked="selectedEnjoyments.includes(enjoyment)" @change="toggleEnjoyment(enjoyment, $event.target.checked)" />
                                        <span>{{ enjoyment }}</span>
                                    </label>
                                </section>
                                <div class="list-filter-footer">
                                    <button type="button" @click="clearFilters">Clear filters</button>
                                    <span>{{ filteredList.length }} results</span>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
                <table class="list" v-if="list">
                    <template v-for="entry in filteredList" :key="entry.index">
                        <tr v-if="isMainList && !searchQuery && (entry.index === 0 || entry.index === 75 || entry.index === 150)" class="list-section-divider">
                            <td colspan="2">
                                <div class="list-section-divider-content">
                                    <div class="list-section-divider-line"></div>
                                    <span>{{ entry.index === 0 ? 'Main List' : entry.index === 75 ? 'Extended List' : 'Legacy List' }}</span>
                                    <div class="list-section-divider-line"></div>
                                </div>
                            </td>
                        </tr>
                        <tr>
                            <td class="rank">
                                <p v-if="entry.index + 1 <= 150" class="type-label-lg">#{{ entry.index + 1 }}</p>
                                <p v-else class="type-label-lg">Legacy</p>
                            </td>
                            <td class="level" :class="{ 'active': selected === entry.index, 'completed': completedHighlightEnabled && isCompletedByCurrentUser(entry.level), 'error': !entry.level }">
                                <div
                                    class="list-level-row"
                                    @mouseenter="setHoveredFavourite(entry.level)"
                                    @mouseleave="clearHoveredFavourite"
                                    @focusin="setHoveredFavourite(entry.level)"
                                >
                                    <button class="list-level-open" @click="selectLevel(entry.index)">
                                        <span class="type-label-lg">{{ entry.level ? entry.level.name : ('Error (' + entry.err + '.json)') }}</span>
                                        <span v-if="isRatedPlus && entry.level && !mainListPaths.includes(String(entry.level.path))" class="rated-plus-marker" title="Rated+ level" aria-label="Rated+ level">+</span>
                                    </button>
                                    <transition name="favourite-star">
                                        <button
                                            v-if="isMainList && entry.level && (isFavourite(entry.level) || hoveredFavouritePath === String(entry.level.path))"
                                            class="level-favourite"
                                            type="button"
                                            :class="{ 'is-favourite': isFavourite(entry.level) }"
                                            :aria-pressed="isFavourite(entry.level) ? 'true' : 'false'"
                                            :aria-label="(isFavourite(entry.level) ? 'Remove ' : 'Add ') + entry.level.name + (isFavourite(entry.level) ? ' from' : ' to') + ' favourites'"
                                            :title="isFavourite(entry.level) ? 'Remove from favourites' : 'Add to favourites'"
                                            @click.stop="toggleFavourite(entry.level)"
                                        >
                                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                                <path d="M12 2.8 14.8 8.5 21.1 9.4 16.55 13.85 17.62 20.1 12 17.15 6.38 20.1 7.45 13.85 2.9 9.4 9.2 8.5Z"
                                                    :fill="isFavourite(entry.level) ? 'currentColor' : 'none'"
                                                    stroke="currentColor"
                                                    stroke-width="1.8"
                                                    stroke-linecap="round"
                                                    stroke-linejoin="round"
                                                />
                                            </svg>
                                        </button>
                                    </transition>
                                </div>
                            </td>
                        </tr>
                    </template>
                    <tr v-if="filteredList.length === 0">
                        <td colspan="2" class="list-search-empty">No levels found.</td>
                    </tr>
                </table>
            </div>

            <div class="level-container">
                <button
                    class="mobile-list-back"
                    type="button"
                    @click="backToList"
                    aria-label="Back to the full level list"
                >
                    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="m15 18-6-6 6-6"></path></svg>
                    <span>Back to list</span>
                </button>

                <div class="level" v-if="level">
                    <h1>{{ level.name }}</h1>

                    <LevelAuthors
                        :author="level.author"
                        :creators="level.creators"
                        :verifier="level.verifier"
                    ></LevelAuthors>

                    <iframe
                        class="video"
                        id="videoframe"
                        :src="video"
                        frameborder="0"
                    ></iframe>

                    <ul class="stats">
                        <li>
                            <div class="type-title-sm">Points</div>
                            <p>{{ localize(score(selected + 1, 100, level.percentToQualify)) }}</p>
                        </li>
                        <li>
                            <div class="type-title-sm">ID</div>
                            <p>{{ level.id }}</p>
                        </li>
                        <li v-if="level.difficulty">
                            <div class="type-title-sm">Difficulty</div>
                            <p class="stats-difficulty-value"><img v-if="difficultyFace" :src="difficultyFace" alt="Difficulty face" />{{ normalizeDifficulty(level.difficulty).replace(' Demon', '') }}</p>
                        </li>
                        <li v-if="level.enjoyment">
                            <div class="type-title-sm">Enjoyment</div>
                            <p>{{ level.enjoyment }}</p>
                        </li>
                    </ul>

                    <div class="records-heading">
                        <h2>Records</h2>

                        <p v-if="selected + 1 <= 75">
                            <strong>{{ level.percentToQualify }}%</strong> or better to qualify
                        </p>
                        <p v-else-if="selected + 1 <= 150">
                            <strong>100%</strong> or better to qualify
                        </p>
                        <p v-else>This level does not accept new records.</p>
                    </div>

                    <ul class="records">
                        <li v-if="level.firstVictor" class="record first-victor">
                            <div class="record-info">
                                <strong class="type-label-lg">First Victor</strong>
                                <a
                                    class="type-label-lg"
                                    :href="playerUrl(level.firstVictor)"
                                >{{ level.firstVictor }}</a>
                            </div>
                            <span class="record-percent type-label-lg">100%</span>
                        </li>

                        <li
                            v-for="(record, i) in level.records"
                            :key="i"
                            class="record"
                            :class="typeof record === 'string' ? 'completion' : 'progress'"
                        >
                            <div class="record-info">
                                <strong class="type-label-lg">
                                    {{ typeof record === 'string' ? 'Completion' : 'Progress' }}
                                </strong>
                                <a
                                    class="type-label-lg"
                                    :href="playerUrl(typeof record === 'string' ? record : record.user)"
                                >{{ typeof record === 'string' ? record : record.user }}</a>
                            </div>

                            <span class="record-percent type-label-lg">
                                {{ typeof record === 'string' ? '100%' : record.percent + '%' }}
                            </span>
                        </li>
                    </ul>

                    <section v-if="isMainList" class="placement-history" aria-labelledby="placement-history-title">
                        <div class="placement-history-heading">
                            <h2 id="placement-history-title">Placement History</h2>
                            <span v-if="placementHistory.length" class="type-label-md">
                                {{ placementHistory.length }} {{ placementHistory.length === 1 ? 'event' : 'events' }}
                            </span>
                        </div>

                        <p v-if="!level.databaseId" class="placement-history-empty">
                            Placement history is not available for this legacy entry.
                        </p>
                        <div v-else-if="placementHistoryLoading" class="placement-history-empty"><Spinner message="Loading placement history..." /></div>
                        <p v-else-if="placementHistoryError" class="placement-history-empty">
                            Could not load placement history. Please try again later.
                        </p>
                        <p v-else-if="placementHistory.length === 0" class="placement-history-empty">
                            No placement changes have been recorded for this level yet.
                        </p>

                        <ol v-else class="placement-history-list">
                            <li v-for="event in placementHistory" :key="event.id" class="placement-history-event">
                                <span class="placement-history-marker" :class="placementEventClass(event)"></span>
                                <div class="placement-history-event-content">
                                    <strong>{{ placementEventTitle(event) }}</strong>
                                    <span>{{ placementEventDescription(event) }}</span>
                                    <time :datetime="event.changed_at">{{ formatPlacementDate(event.changed_at) }}</time>
                                </div>
                            </li>
                        </ol>
                    </section>

                </div>

                <div
                    v-else
                    class="level"
                    style="height: 100%; justify-content: center; align-items: center;"
                >
                    <p>(ノಠ益ಠ)ノ彡┻━┻</p>
                </div>
            </div>

        </main>
    `,
    data: () => ({
        list: [],
        mainListPaths: [],
        loading: true,
        selected: 0,
        mobileLevelOpen: false,
        searchQuery: '',
        filtersOpen: false,
        favouritesOnly: false,
        beatenOnly: false,
        selectedDifficulties: [],
        selectedEnjoyments: [],
        favourites: [],
        hoveredFavouritePath: null,
        completedHighlightEnabled: true,
        completedHighlightColor: '#438FC5',
        errors: [],
        placementHistory: [],
        placementDisplacement: { extended: null, legacy: null },
        latestPlacementChangeAt: null,
        placementHistoryLoading: false,
        placementHistoryError: false,
        placementHistoryRequestId: 0,
        store
    }),
    computed: {
        isMainList() {
            return !this.indexFile || this.indexFile === '_list.json';
        },
        isRatedPlus() {
            return this.indexFile === '_rated_plus.json';
        },
        
        completedHighlightBackground() {
            const hex = /^#[0-9a-f]{6}$/i.test(this.completedHighlightColor) ? this.completedHighlightColor : '#438FC5';
            const value = hex.slice(1);
            const red = parseInt(value.slice(0, 2), 16);
            const green = parseInt(value.slice(2, 4), 16);
            const blue = parseInt(value.slice(4, 6), 16);
            return `rgba(${red}, ${green}, ${blue}, 0.27)`;
        },
        currentUsername() {
            return String(this.store.profile?.username || '').trim().toLocaleLowerCase();
        },
        availableDifficulties() {
            const order = ['Extreme Demon', 'Insane Demon', 'Hard Demon', 'Medium Demon', 'Easy Demon'];
            return [...new Set(this.list
                .map(([level]) => level?.difficulty ? normalizeDifficulty(level.difficulty) : '')
                .filter(Boolean))]
                .sort((a, b) => {
                    const ai = order.indexOf(a);
                    const bi = order.indexOf(b);
                    return (ai === -1 ? order.length : ai) - (bi === -1 ? order.length : bi) || a.localeCompare(b);
                });
        },
        availableEnjoyments() {
            const order = ['S+', 'S', 'A+', 'A', 'B+', 'B', 'C+', 'C', 'D', 'F', 'F-'];
            return [...new Set(this.list
                .map(([level]) => level?.enjoyment == null || level.enjoyment === '' ? '' : String(level.enjoyment))
                .filter(Boolean))]
                .sort((a, b) => {
                    const ai = order.indexOf(a);
                    const bi = order.indexOf(b);
                    return (ai === -1 ? order.length : ai) - (bi === -1 ? order.length : bi) || a.localeCompare(b);
                });
        },
        activeFilterCount() {
            return Number(this.favouritesOnly) + Number(this.beatenOnly)
                + this.selectedDifficulties.length + this.selectedEnjoyments.length;
        },
        filteredList() {
            const query = this.searchQuery.toLocaleLowerCase();
            return this.list
                .map(([level, err], index) => ({ level, err, index }))
                .filter(({ level }) => {
                    if (query && !level?.name?.toLocaleLowerCase().includes(query)) return false;
                    if (this.favouritesOnly && !this.isFavourite(level)) return false;
                    if (this.selectedDifficulties.length
                        && !this.selectedDifficulties.includes(normalizeDifficulty(level?.difficulty || ''))) return false;
                    if (this.selectedEnjoyments.length
                        && !this.selectedEnjoyments.includes(String(level?.enjoyment ?? ''))) return false;
                    if (this.beatenOnly && !this.isCompletedByCurrentUser(level)) return false;
                    return true;
                });
        },
        level() {
            return this.list[this.selected]?.[0] || null;
        },
        difficultyFace() {
            return getDifficultyFaceUrl(this.level?.difficulty);
        },
        video() {
            if (!this.level.showcase) {
                return embed(this.level.verification);
            }

            return embed(
                this.toggledShowcase
                    ? this.level.showcase
                    : this.level.verification
            );
        },
    },
    watch: {
        '$route.fullPath'() {
            if (!this.loading) {
                this.selectLevelFromRoute();
            }
        },
    },
    async mounted() {
        document.addEventListener('click', this.handleDocumentClick);
        this.loadCompletedHighlightSettings();
        window.addEventListener('gvdl-completed-highlight-change', this.handleCompletedHighlightSettingsChange);
        try {
            if (this.isMainList) {
                try {
                    const saved = JSON.parse(localStorage.getItem('gvdl-main-list-favourites') || '[]');
                    this.favourites = Array.isArray(saved) ? saved.filter(value => typeof value === 'string') : [];
                } catch {
                    this.favourites = [];
                }
            }
            this.list = await fetchList(this.indexFile || '_list.json');
            if (this.isRatedPlus) {
                const mainList = await fetchList('_list.json');
                this.mainListPaths = (mainList || []).map(([level]) => String(level?.path || '')).filter(Boolean);
            }

            if (!this.list) {
                this.errors = [
                    "Failed to load list. Retry in a few minutes or notify list staff.",
                ];
                this.list = [];
            } else {
                this.errors.push(
                    ...this.list
                        .filter(([_, err]) => err)
                        .map(([_, err]) => {
                            return `Failed to load level. (${err}.json)`;
                        })
                );

                this.selectLevelFromRoute();
                // Show the list as soon as its data is ready. Placement history
                // is secondary and can load independently in the detail panel.
                this.loadPlacementHistory();
            }
        } catch (error) {
            console.error('Main list failed to initialise:', error);
            this.list = [];
            this.errors = [
                "Failed to load list. Retry in a few minutes or notify list staff.",
            ];
        } finally {
            this.loading = false;
        }
    },
    beforeUnmount() {
        document.removeEventListener('click', this.handleDocumentClick);
        window.removeEventListener('gvdl-completed-highlight-change', this.handleCompletedHighlightSettingsChange);
    },
    methods: {
        embed,
        score,
        normalizeDifficulty,
        localize,

        playerUrl(player) {
            return `#/leaderboard?player=${encodeURIComponent(player)}`;
        },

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

        handleCompletedHighlightSettingsChange(event) {
            const settings = event.detail || {};
            this.completedHighlightEnabled = settings.enabled !== false;
            this.completedHighlightColor = /^#[0-9a-f]{6}$/i.test(settings.color || '') ? settings.color : '#438FC5';
        },

        isFavourite(level) {
            return !!level?.path && this.favourites.includes(String(level.path));
        },

        isCompletedByCurrentUser(level) {
            if (!this.currentUsername || !level) return false;
            const username = this.currentUsername;
            const matchesUser = player => String(player || '').trim().toLocaleLowerCase() === username;

            if (matchesUser(level.verifier) || matchesUser(level.firstVictor)) return true;

            return Array.isArray(level.records) && level.records.some(record => {
                if (typeof record === 'string') return matchesUser(record);
                return record && Number(record.percent) >= 100 && matchesUser(record.user);
            });
        },

        setHoveredFavourite(level) {
            this.hoveredFavouritePath = level?.path ? String(level.path) : null;
        },

        clearHoveredFavourite() {
            this.hoveredFavouritePath = null;
        },

        handleDocumentClick(event) {
            if (this.filtersOpen && !this.$refs.filterPopover?.contains(event.target)) {
                this.filtersOpen = false;
            }
        },

        toggleDifficulty(difficulty, checked) {
            this.selectedDifficulties = checked
                ? [...this.selectedDifficulties, difficulty]
                : this.selectedDifficulties.filter(value => value !== difficulty);
        },

        toggleEnjoyment(enjoyment, checked) {
            this.selectedEnjoyments = checked
                ? [...this.selectedEnjoyments, enjoyment]
                : this.selectedEnjoyments.filter(value => value !== enjoyment);
        },

        clearFilters() {
            this.favouritesOnly = false;
            this.beatenOnly = false;
            this.selectedDifficulties = [];
            this.selectedEnjoyments = [];
        },

        toggleFavourite(level) {
            const path = level?.path;
            if (!path || !this.isMainList) return;
            const key = String(path);
            if (this.isFavourite(level)) {
                this.favourites = this.favourites.filter(item => item !== key);
                // Remove the icon immediately, even while the pointer remains over the row.
                this.hoveredFavouritePath = null;
            } else {
                this.favourites = [...this.favourites, key];
            }
            try {
                localStorage.setItem('gvdl-main-list-favourites', JSON.stringify(this.favourites));
            } catch (error) {
                console.error('Could not save level favourites:', error);
            }
        },

        async selectLevel(index) {
            this.selected = index;
            this.mobileLevelOpen = true;
            await this.loadPlacementHistory();

            const path = this.list[index]?.[0]?.path;

            if (path) {
                this.$router.replace({
                    query: {
                        ...this.$route.query,
                        level: path,
                    },
                });
            }
        },

        backToList() {
            this.mobileLevelOpen = false;
            const query = { ...this.$route.query };
            delete query.level;
            this.$router.replace({ query });
        },

        async loadPlacementHistory() {
            const levelId = this.level?.databaseId;
            const requestId = ++this.placementHistoryRequestId;
            this.placementHistory = [];
            this.placementHistoryError = false;

            if (!this.isMainList || !levelId) {
                this.placementHistoryLoading = false;
                return;
            }

            this.placementHistoryLoading = true;

            try {
                const { supabase } = await import('../main.js');
                const { data, error } = await supabase
                    .from('level_placement_history')
                    .select('id, action, old_position, new_position, changed_at')
                    .eq('level_id', levelId)
                    .eq('list_key', 'main')
                    .order('changed_at', { ascending: false });

                if (error) throw error;

                const [{ data: latestChange, error: latestChangeError }, { data: boundaryLevels, error: boundaryError }] = await Promise.all([
                    supabase
                        .from('level_placement_history')
                        .select('changed_at')
                        .eq('list_key', 'main')
                        .order('changed_at', { ascending: false })
                        .limit(1)
                        .maybeSingle(),
                    supabase
                        .from('levels')
                        .select('name, spreadsheet_rank')
                        .in('spreadsheet_rank', [76, 151])
                ]);

                if (latestChangeError) throw latestChangeError;
                if (boundaryError) throw boundaryError;

                if (requestId === this.placementHistoryRequestId) {
                    this.placementHistory = data || [];
                    this.latestPlacementChangeAt = latestChange?.changed_at || null;
                    this.placementDisplacement = {
                        extended: boundaryLevels?.find(level => level.spreadsheet_rank === 76)?.name || null,
                        legacy: boundaryLevels?.find(level => level.spreadsheet_rank === 151)?.name || null
                    };
                }
            } catch (error) {
                console.error('Failed to load level placement history:', error);
                if (requestId === this.placementHistoryRequestId) {
                    this.placementHistoryError = true;
                }
            } finally {
                if (requestId === this.placementHistoryRequestId) {
                    this.placementHistoryLoading = false;
                }
            }
        },

        placementEventClass(event) {
            if (event.action === 'added') return 'added';
            if (event.action === 'removed') return 'removed';
            if (event.action === 'moved' && event.new_position < event.old_position) return 'up';
            if (event.action === 'moved' && event.new_position > event.old_position) return 'down';
            return 'neutral';
        },

        placementEventTitle(event) {
            if (event.action === 'added') return 'Added to the Main List';
            if (event.action === 'removed') return 'Removed from the Main List';
            if (event.action === 'moved' && event.new_position < event.old_position) return 'Moved up';
            if (event.action === 'moved' && event.new_position > event.old_position) return 'Moved down';
            return 'Placement updated';
        },

        placementPositionLabel(position) {
            return position > 150 ? 'Legacy' : `#${position}`;
        },

        placementEventDescription(event) {
            if (event.action === 'added') {
                if (event.new_position > 150) return 'Entered the Legacy List';
                if (!event.new_position) return 'Added to the list';

                const isLatestListUpdate = this.latestPlacementChangeAt
                    && new Date(event.changed_at).getTime() === new Date(this.latestPlacementChangeAt).getTime();

                if (isLatestListUpdate && event.new_position <= 75) {
                    const extended = this.placementDisplacement.extended;
                    const legacy = this.placementDisplacement.legacy;
                    if (extended && legacy) {
                        return `Entered at #${event.new_position}, pushing ${extended} into the Extended List and ${legacy} into Legacy`;
                    }
                }

                return `Entered at #${event.new_position}`;
            }
            if (event.action === 'removed') {
                return event.old_position > 150
                    ? 'Removed from the Legacy List'
                    : event.old_position ? `Removed from #${event.old_position}` : 'Removed from the list';
            }
            if (event.action === 'moved') {
                if (event.old_position > 150 && event.new_position > 150) return 'Moved within the Legacy List';
                return `${this.placementPositionLabel(event.old_position)} → ${this.placementPositionLabel(event.new_position)}`;
            }
            return 'The level placement was updated';
        },

        formatPlacementDate(value) {
            const date = new Date(value);
            if (Number.isNaN(date.getTime())) return 'Date unavailable';
            return new Intl.DateTimeFormat(undefined, {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
            }).format(date);
        },

        selectLevelFromRoute() {
            const path = this.$route.query.level;

            if (!path || !this.list?.length) {
                return;
            }

            const index = this.list.findIndex(
                ([level]) => level?.path === path,
            );

            if (index !== -1) {
                this.selected = index;
                this.mobileLevelOpen = true;
            }
        },
    },
};
