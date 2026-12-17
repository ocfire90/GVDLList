import { supabase, store } from '../main.js';
import Spinner from '../components/Spinner.js';

export default {
    components: { Spinner },
    data: () => ({
        store,
        activeCategory: 'for_you',
        notifications: [],
        loading: true,
        saving: false,
        error: '',
    }),

    computed: {
        activeNotifications() {
            return this.notifications.filter(item => item.category === this.activeCategory);
        },
        forYouUnread() {
            return this.notifications.filter(item => item.category === 'for_you' && !item.read_at).length;
        },
        followingUnread() {
            return this.notifications.filter(item => item.category === 'following' && !item.read_at).length;
        },
        globalUnread() {
            return this.notifications.filter(item => item.category === 'global' && !item.read_at).length;
        },
        activeUnread() {
            if (this.activeCategory === 'for_you') return this.forYouUnread;
            if (this.activeCategory === 'following') return this.followingUnread;
            return this.globalUnread;
        },
    },

    watch: {
        'store.user': {
            immediate: true,
            handler(user) {
                if (user) this.loadNotifications();
                else {
                    this.notifications = [];
                    this.loading = false;
                }
            },
        },
    },

    methods: {
        async loadNotifications() {
            if (!this.store.user) return;
            this.loading = true;
            this.error = '';
            const { data, error } = await supabase
                .from('notifications')
                .select('id, recipient_id, category, event_type, title, message, actor_id, level_id, submission_id, link_path, metadata, created_at, read_at')
                .eq('recipient_id', this.store.user.id)
                .order('created_at', { ascending: false });

            if (error) {
                console.error('Failed to load notifications:', error);
                this.error = 'Notifications could not be loaded. Please try again.';
                this.notifications = [];
            } else {
                this.notifications = data || [];
            }
            await this.store.refreshNotificationCount();
            this.loading = false;
        },

        async markNotificationRead(notification) {
            if (notification.read_at || !this.store.user) return;
            const readAt = new Date().toISOString();
            const { error } = await supabase
                .from('notifications')
                .update({ read_at: readAt })
                .eq('id', notification.id)
                .eq('recipient_id', this.store.user.id);

            if (error) {
                console.error('Failed to mark notification as read:', error);
                this.error = 'That notification could not be marked as read.';
                return;
            }
            notification.read_at = readAt;
            await this.store.refreshNotificationCount();
        },

        async markAllRead() {
            if (!this.store.user || !this.activeUnread || this.saving) return;
            this.saving = true;
            this.error = '';
            const readAt = new Date().toISOString();
            const { error } = await supabase
                .from('notifications')
                .update({ read_at: readAt })
                .eq('recipient_id', this.store.user.id)
                .eq('category', this.activeCategory)
                .is('read_at', null);

            if (error) {
                console.error('Failed to mark notifications as read:', error);
                this.error = 'Notifications could not be marked as read.';
            } else {
                this.notifications.forEach(item => {
                    if (item.category === this.activeCategory && !item.read_at) item.read_at = readAt;
                });
                await this.store.refreshNotificationCount();
            }
            this.saving = false;
        },

        async openNotification(notification) {
            await this.markNotificationRead(notification);
            let destination = typeof notification.link_path === 'string' && notification.link_path.startsWith('/')
                ? notification.link_path
                : '/account';

            // A level ID is the source of truth for level-specific notifications.
            // Older notifications only linked to /list, which selected #1 by default.
            if (notification.level_id && !destination.includes('?level=')) {
                const { data, error } = await supabase
                    .from('levels')
                    .select('id, legacy_path')
                    .eq('id', notification.level_id)
                    .maybeSingle();
                if (!error && data) {
                    const levelPath = data.legacy_path || data.id;
                    destination = '/list?level=' + encodeURIComponent(levelPath);
                }
            } else if (!notification.level_id && destination === '/list') {
                destination = '/account';
            }

            if (this.$route.fullPath !== destination) this.$router.push(destination);
        },

        formatNotificationDate(value) {
            if (!value) return '';
            return new Date(value).toLocaleString('en-AU', {
                day: 'numeric',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
            });
        },
    },

    template: `
        <main class="page-notifications">
            <div class="notifications-content">
                <div class="content-heading notifications-heading">
                    <div>
                        <h1>Notifications</h1>
                        <p>Your GVDL activity and updates from players you follow.</p>
                    </div>
                    <button
                        v-if="activeUnread"
                        class="notifications-mark-all"
                        type="button"
                        :disabled="saving"
                        @click="markAllRead"
                    >{{ saving ? 'Marking...' : 'Mark all as read' }}</button>
                </div>

                <div class="notifications-tabs" role="tablist" aria-label="Notification categories">
                    <button type="button" role="tab" :aria-selected="activeCategory === 'for_you'" :class="{ active: activeCategory === 'for_you' }" @click="activeCategory = 'for_you'">
                        <span>For You</span>
                        <span v-if="forYouUnread" class="notifications-tab-count">{{ forYouUnread }}</span>
                    </button>
                    <button type="button" role="tab" :aria-selected="activeCategory === 'following'" :class="{ active: activeCategory === 'following' }" @click="activeCategory = 'following'">
                        <span>Following</span>
                        <span v-if="followingUnread" class="notifications-tab-count">{{ followingUnread }}</span>
                    </button>
                    <button type="button" role="tab" :aria-selected="activeCategory === 'global'" :class="{ active: activeCategory === 'global' }" @click="activeCategory = 'global'">
                        <span>Global</span>
                        <span v-if="globalUnread" class="notifications-tab-count">{{ globalUnread }}</span>
                    </button>
                </div>

                <div v-if="error" class="notifications-error" role="alert">{{ error }}</div>

                <div v-if="!store.user" class="notifications-empty">
                    <h2>Sign in to view notifications</h2>
                    <p>Your personal GVDL updates will appear here once you’re logged in.</p>
                    <router-link class="account-submit" to="/account">Go to Login</router-link>
                </div>

                <div v-else-if="loading" class="notifications-empty">
                    <Spinner message="Loading notifications..." />
                </div>

                <div v-else-if="!activeNotifications.length" class="notifications-empty">
                    <div class="notifications-empty-icon">♧</div>
                    <h2>{{ activeCategory === 'for_you' ? 'You’re all caught up' : activeCategory === 'following' ? 'No updates from followed players yet' : 'No global announcements yet' }}</h2>
                    <p>{{ activeCategory === 'for_you' ? 'Accepted submissions, level movements and future achievements will appear here.' : activeCategory === 'following' ? 'New personal bests, completions and verifications from players you follow will appear here.' : 'Top 20 placement updates and announcements from GVDL staff will appear here.' }}</p>
                </div>

                <div v-else class="notifications-list">
                    <button
                        v-for="item in activeNotifications"
                        :key="item.id"
                        type="button"
                        class="notification-item"
                        :class="{ unread: !item.read_at }"
                        @click="openNotification(item)"
                    >
                        <span class="notification-status-dot" :class="{ unread: !item.read_at }"></span>
                        <span class="notification-copy">
                            <strong>{{ item.title }}</strong>
                            <span>{{ item.message }}</span>
                            <small>{{ formatNotificationDate(item.created_at) }}</small>
                        </span>
                        <span class="notification-open">›</span>
                    </button>
                </div>
            </div>
        </main>
    `,
};
