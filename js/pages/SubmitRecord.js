import { supabase, store } from '../main.js';

const DRAFT_KEY_PREFIX = 'gvdl-record-submission-draft:';

export default {
    data: () => ({
        store,
        levels: [],
        levelsLoading: true,
        levelsError: '',
        levelSearch: '',
        levelModalOpen: false,
        modalSelectedLevelId: '',
        levelPage: 1,
        levelsPerPage: 6,
        draft: {
            levelId: '',
            percentage: '',
            videoUrl: '',
        },
        submitting: false,
        errorMessage: '',
        successMessage: '',
        draftStorageAvailable: true,
    }),

    computed: {
        selectedLevel() {
            return this.levels.find(level => level.id === this.draft.levelId) || null;
        },

        filteredLevels() {
            const query = this.levelSearch.trim().toLocaleLowerCase();
            const matches = !query ? this.levels : this.levels.filter(level => String(level.position).includes(query) || level.name.toLocaleLowerCase().includes(query) || level.difficulty.toLocaleLowerCase().includes(query));
            return [...matches].sort((a, b) => a.position - b.position);
        },

        levelPageCount() {
            return Math.max(1, Math.ceil(this.filteredLevels.length / this.levelsPerPage));
        },

        paginatedLevels() {
            const start = (this.levelPage - 1) * this.levelsPerPage;
            return this.filteredLevels.slice(start, start + this.levelsPerPage);
        },

        modalSelectedLevel() {
            return this.levels.find(level => level.id === this.modalSelectedLevelId) || null;
        },

        qualifyingPercentage() {
            if (!this.selectedLevel) return 100;
            return this.selectedLevel.position <= 75
                ? Number(this.selectedLevel.percentToQualify || 100)
                : 100;
        },

        isCompletion() {
            const percentage = Number(this.draft.percentage);
            return Number.isFinite(percentage) && percentage === 100;
        },
    },

    watch: {
        draft: {
            deep: true,
            handler() {
                this.saveDraft();
                this.errorMessage = '';

                const hasDraft = this.draft.levelId ||
                    String(this.draft.percentage ?? '').trim() ||
                    this.draft.videoUrl.trim();

                if (hasDraft) this.successMessage = '';
            },
        },

        'store.user': {
            immediate: true,
            handler(user) {
                if (user) {
                    this.loadDraft();
                    this.loadLevels();
                } else {
                    this.levels = [];
                    this.levelsLoading = false;
                }
            },
        },
    },

    methods: {
        openLevelModal() {
            this.modalSelectedLevelId = this.draft.levelId || '';
            this.levelSearch = '';
            this.levelPage = 1;
            this.levelModalOpen = true;
        },

        closeLevelModal() {
            this.levelModalOpen = false;
        },

        toggleModalLevel(level) {
            this.modalSelectedLevelId = this.modalSelectedLevelId === level.id ? '' : level.id;
        },

        saveLevelSelection() {
            if (!this.modalSelectedLevelId) return;
            this.draft.levelId = this.modalSelectedLevelId;
            this.levelModalOpen = false;
        },

        changeLevelPage(page) {
            this.levelPage = Math.min(this.levelPageCount, Math.max(1, page));
        },

        draftStorageKey() {
            return this.store.user?.id
                ? `${DRAFT_KEY_PREFIX}${this.store.user.id}`
                : null;
        },

        loadDraft() {
            const key = this.draftStorageKey();
            if (!key) return;

            try {
                const saved = localStorage.getItem(key);
                if (!saved) return;

                const parsed = JSON.parse(saved);
                this.draft = {
                    levelId: typeof parsed.levelId === 'string' ? parsed.levelId : '',
                    percentage: parsed.percentage ?? '',
                    videoUrl: typeof parsed.videoUrl === 'string' ? parsed.videoUrl : '',
                };
            } catch (error) {
                console.warn('Could not restore the record submission draft:', error);
                this.draftStorageAvailable = false;
            }
        },

        saveDraft() {
            const key = this.draftStorageKey();
            if (!key) return;

            const hasDraft = this.draft.levelId ||
                String(this.draft.percentage ?? '').trim() ||
                this.draft.videoUrl.trim();

            try {
                if (!hasDraft) return;

                localStorage.setItem(key, JSON.stringify(this.draft));
                this.draftStorageAvailable = true;
            } catch (error) {
                console.warn('Could not save the record submission draft:', error);
                this.draftStorageAvailable = false;
            }
        },

        async loadLevels() {
            if (!this.store.user) return;

            this.levelsLoading = true;
            this.levelsError = '';

            try {
                const { data, error } = await supabase
                    .from('level_list_entries')
                    .select('position, levels!inner(id, name, percent_to_qualify, difficulty)')
                    .eq('list_key', 'main')
                    .lte('position', 150)
                    .order('position', { ascending: true });

                if (error) throw error;

                this.levels = (data || [])
                    .filter(entry => entry.levels)
                    .map(entry => ({
                        id: entry.levels.id,
                        name: entry.levels.name,
                        position: Number(entry.position),
                        percentToQualify: Number(entry.levels.percent_to_qualify || 100),
                        difficulty: entry.levels.difficulty || '',
                    }));
            } catch (error) {
                console.error('Failed to load levels for record submission:', error);
                this.levelsError = 'The Main List could not be loaded. Please refresh and try again.';
            } finally {
                this.levelsLoading = false;
            }
        },

        validateVideoUrl(value) {
            try {
                const url = new URL(value);
                return url.protocol === 'https:' || url.protocol === 'http:';
            } catch {
                return false;
            }
        },

        async submitRecord() {
            if (!this.store.user) {
                this.errorMessage = 'Please log in before submitting a record.';
                return;
            }

            if (this.submitting) return;

            const level = this.selectedLevel;
            const percentage = Number(this.draft.percentage);
            const videoUrl = this.draft.videoUrl.trim();

            if (!level) {
                this.errorMessage = 'Please select a level.';
                return;
            }

            if (!Number.isFinite(percentage) || percentage <= 0 || percentage > 100 ||
                percentage < (level.position > 75 ? 100 : level.percentToQualify)) {
                this.errorMessage = `This level requires at least ${level.position > 75 ? 100 : level.percentToQualify}% to qualify for a GVDL record.`;
                return;
            }

            if (videoUrl && !this.validateVideoUrl(videoUrl)) {
                this.errorMessage = 'Enter a valid video URL beginning with http:// or https://.';
                return;
            }

            this.submitting = true;
            this.errorMessage = '';
            this.successMessage = '';

            try {
                const { error } = await supabase
                    .from('record_submissions')
                    .insert({
                        submitted_by: this.store.user.id,
                        level_id: level.id,
                        percentage,
                        video_url: videoUrl || null,
                        status: 'pending',
                    });

                if (error) throw error;

                const key = this.draftStorageKey();
                if (key) {
                    try {
                        localStorage.removeItem(key);
                    } catch (storageError) {
                        console.warn('Could not clear the submitted record draft:', storageError);
                    }
                }

                this.draft = {
                    levelId: '',
                    percentage: '',
                    videoUrl: '',
                };

                this.successMessage = `Your ${percentage}% record on ${level.name} has been submitted for review.`;
            } catch (error) {
                console.error('Record submission failed:', error);
                this.errorMessage = error.message || 'Your record could not be submitted. Your draft has been kept.';
            } finally {
                this.submitting = false;
            }
        },
    },

    template: `
        <main class="page-submit-record" :class="{ dark: store.dark }">
            <div class="submit-record-container">
                <div class="submit-record-heading">
                    <div>
                        <span class="submit-record-eyebrow">PLAYER SUBMISSION</span>
                        <h1>Submit a Record</h1>
                        <p>Send a completion or progress record to the GVDL moderators for review.</p>
                    </div>
                    <div class="submit-record-heading-actions"><router-link class="submit-record-back" to="/submit-level">Propose a Level</router-link><router-link class="submit-record-back" to="/account">My Account</router-link></div>
                </div>

                <div v-if="!store.authReady" class="submit-record-card submit-record-state">
                    <div class="submit-record-loader"></div>
                    <p>Checking your account...</p>
                </div>

                <div v-else-if="!store.user" class="submit-record-card submit-record-state">
                    <h2>Login required</h2>
                    <p>You need to be logged in to submit a record. Your submission history will be available in My Account.</p>
                    <router-link class="submit-record-button" to="/account">Go to Login</router-link>
                </div>

                <div v-else class="submit-record-layout">
                    <form class="submit-record-card submit-record-form" @submit.prevent="submitRecord">
                        <div class="submit-record-card-heading">
                            <div>
                                <h2>Record details</h2>
                                <p>Submit a completion or qualifying progress record.</p>
                            </div>
                            <span class="submit-record-required">REQUIRED</span>
                        </div>

                        <div v-if="levelsLoading" class="submit-record-loading">
                            Loading eligible Main List levels...
                        </div>
                        <div v-else-if="levelsError" class="submit-record-alert error">
                            {{ levelsError }}
                        </div>
                        <template v-else>
                            <div class="submit-record-field submit-record-level-picker">
                                <label>Level</label>
                                <button type="button" class="submit-record-choose-level" @click="openLevelModal">
                                    <span>{{ selectedLevel ? '#' + selectedLevel.position + ' · ' + selectedLevel.name : 'Choose a level' }}</span>
                                    <span aria-hidden="true">⌄</span>
                                </button>
                                <small v-if="selectedLevel">Selected level: #{{ selectedLevel.position }} · {{ selectedLevel.name }}</small>
                                <small v-else>Choose the level your record was achieved on.</small>
                            </div>

                            <div v-if="levelModalOpen" class="submit-record-level-modal-backdrop" @click.self="closeLevelModal" @keydown.esc="closeLevelModal">
                                <section class="submit-record-level-modal" role="dialog" aria-modal="true" aria-labelledby="submit-record-level-modal-title">
                                    <header class="submit-record-level-modal-header">
                                        <h2 id="submit-record-level-modal-title">Select Level</h2>
                                        <button type="button" class="submit-record-level-modal-close" aria-label="Close" @click="closeLevelModal">×</button>
                                    </header>

                                    <div class="submit-record-level-modal-toolbar">
                                        <label class="submit-record-level-search">
                                            <span aria-hidden="true">⌕</span>
                                            <input v-model="levelSearch" type="search" placeholder="Search levels..." autocomplete="off" @input="levelPage = 1" />
                                            <button v-if="levelSearch" type="button" aria-label="Clear search" @click="levelSearch = ''; levelPage = 1">×</button>
                                        </label>
                                        <div class="submit-record-level-pagination">
                                            <button type="button" :disabled="levelPage <= 1" @click="changeLevelPage(levelPage - 1)">Previous</button>
                                            <span>{{ levelPage }}</span>
                                            <button type="button" :disabled="levelPage >= levelPageCount" @click="changeLevelPage(levelPage + 1)">Next</button>
                                        </div>
                                    </div>

                                    <div class="submit-record-level-table-wrap">
                                        <table class="submit-record-level-table">
                                            <thead><tr><th></th><th>Level</th></tr></thead>
                                            <tbody>
                                                <tr v-for="level in paginatedLevels" :key="level.id" :class="{ selected: modalSelectedLevelId === level.id }" @click="toggleModalLevel(level)">
                                                    <td><input type="checkbox" :checked="modalSelectedLevelId === level.id" :aria-label="'Select ' + level.name" @click.stop="toggleModalLevel(level)" /></td>
                                                    <td><span class="submit-record-level-table-rank">#{{ level.position }}</span><span>{{ level.name }}</span></td>
                                                </tr>
                                                <tr v-if="!paginatedLevels.length"><td colspan="2" class="submit-record-level-table-empty">No matching levels found.</td></tr>
                                            </tbody>
                                        </table>
                                    </div>

                                    <div class="submit-record-level-modal-selection">Selected level: <strong>{{ modalSelectedLevel ? '#' + modalSelectedLevel.position + ' · ' + modalSelectedLevel.name : 'None' }}</strong></div>
                                    <footer class="submit-record-level-modal-footer">
                                        <button type="button" class="submit-record-level-cancel" @click="closeLevelModal">Cancel</button>
                                        <button type="button" class="submit-record-level-save" :disabled="!modalSelectedLevel" @click="saveLevelSelection">Save</button>
                                    </footer>
                                </section>
                            </div>

                            <div class="submit-record-field">
                                <label for="record-percentage">Percentage</label>
                                <div class="submit-record-percentage-input">
                                    <input
                                        id="record-percentage"
                                        v-model="draft.percentage"
                                        type="number"
                                         :min="selectedLevel ? (selectedLevel.position > 75 ? 100 : qualifyingPercentage) : 0.01"
                                        max="100"
                                        step="0.01"
                                        placeholder="100"
                                        required
                                    />
                                    <span>%</span>
                                </div>
                                <small v-if="selectedLevel">
                                    {{ isCompletion ? '100% is recorded as a completion.' : 'At least ' + (selectedLevel.position > 75 ? 100 : qualifyingPercentage) + '% is required. Accepted results below 100% are recorded as progress.' }}
                                </small>
                                <small v-else>Enter the highest percentage you achieved.</small>
                            </div>

                            <label class="submit-record-field">
                                <span>Video URL</span>
                                <input
                                    v-model.trim="draft.videoUrl"
                                    type="url"
                                    placeholder="https://www.youtube.com/watch?v=..."
                                    autocomplete="url"
                                />
                                <small v-if="selectedLevel && ['Extreme', 'Extreme +', 'Insane -', 'Insane', 'Insane +'].includes(selectedLevel.difficulty)">Video proof is optional, but strongly recommended for Extreme difficulty and above.</small>
                                <small v-else>Video proof is optional. If provided, it should clearly demonstrate your submitted record.</small>
                            </label>

                            <div v-if="selectedLevel" class="submit-record-preview">
                                <div>
                                    <span>SELECTED LEVEL</span>
                                    <strong>#{{ selectedLevel.position }} · {{ selectedLevel.name }}</strong>
                                </div>
                                <div>
                                    <span>RECORD TYPE</span>
                                    <strong>{{ isCompletion ? 'Completion' : 'Progress' }}</strong>
                                </div>
                            </div>
                        </template>

                        <div v-if="errorMessage" class="submit-record-alert error" role="alert">
                            {{ errorMessage }}
                        </div>
                        <div v-if="successMessage" class="submit-record-alert success" role="status">
                            {{ successMessage }}
                        </div>

                        <div class="submit-record-footer">
                            <p v-if="draftStorageAvailable">Your draft is saved automatically on this device until you submit it.</p>
                            <p v-else>Your browser could not save this draft. Keep this page open to avoid losing your entries.</p>
                            <button
                                class="submit-record-button"
                                type="submit"
                                :disabled="submitting || levelsLoading || !!levelsError || !levels.length"
                            >
                                {{ submitting ? 'Submitting...' : 'Submit Record' }}
                            </button>
                        </div>
                    </form>

                    <aside class="submit-record-guidelines">
                        <h2>Submission requirements</h2>
                        <p>Video proof is optional. When supplied, it must clearly demonstrate the submitted record and follow the GVDL rules.</p>
                        <ul>
                            <li>No hacks. FPS bypass is allowed up to 360 FPS.</li>
                            <li>The run must be on the exact level listed on the site. Check the level ID before submitting.</li>
                            <li>When providing video proof, include source audio or clicks/taps. Edited audio alone is not accepted.</li>
                            <li>When providing video proof, show a previous attempt and its full death animation before the completion, unless it was completed on the first attempt. Everyplay recordings are exempt.</li>
                            <li>When providing video proof, show your character reaching the end wall.</li>
                            <li>Do not use secret routes, bug routes or easy modes.</li>
                        </ul>
                        <div class="submit-record-review-note">
                            <strong>What happens next?</strong>
                            <p>Your submission enters the moderation queue. You can track its status and any moderator feedback from the Record Submissions section in My Account.</p>
                        </div>
                    </aside>
                </div>
            </div>
        </main>
    `,
};
