import routes from './routes.js';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

// Supabase configuration
const SUPABASE_URL = 'https://ggmbzscnyypytjpdjidh.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_XY9DcRvz6iVnckqEMUgyPA_f9V-uxdi';

// Initialise Supabase
export const supabase = createClient(
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY
);

let notificationChannel = null;
function watchNotifications(userId) {
    if (notificationChannel) {
        supabase.removeChannel(notificationChannel);
        notificationChannel = null;
    }
    if (!userId) return;
    notificationChannel = supabase
        .channel('notifications:' + userId)
        .on('postgres_changes', {
            event: '*',
            schema: 'public',
            table: 'notifications',
            filter: 'recipient_id=eq.' + userId,
        }, () => store.refreshNotificationCount())
        .subscribe();
}

// Global website state
export const store = Vue.reactive({
    dark: true,
    activeList: ['main', 'platformer', 'challenge', 'created', 'upcoming'].includes(localStorage.getItem('activeList'))
        ? localStorage.getItem('activeList')
        : 'main',

    user: null,
    profile: null,
    accountRestriction: null,
    unreadNotificationCount: 0,
    notificationCountReady: false,
    authReady: false,

    // Current user's permission level
    get role() {
        return this.profile?.role || 'player';
    },

    // Permission checks
    get isAdmin() {
        return this.role === 'admin' || this.role === 'owner';
    },

    get isOwner() {
        return this.role === 'owner';
    },

    get canManageLists() {
        return this.isAdmin;
    },

    get canModerateUsers() {
        return this.isAdmin;
    },

    get canReviewSubmissions() {
        return this.isAdmin;
    },

    get canSubmitForOthers() {
        return this.isAdmin;
    },

    setActiveList(list) {
        this.activeList = list;
        localStorage.setItem('activeList', list);
    },

    async refreshNotificationCount() {
        if (!this.user) {
            this.unreadNotificationCount = 0;
            this.notificationCountReady = true;
            return;
        }
        const { count, error } = await supabase
            .from('notifications')
            .select('id', { count: 'exact', head: true })
            .eq('recipient_id', this.user.id)
            .is('read_at', null);
        if (error) {
            console.error('Failed to refresh notification count:', error);
            this.unreadNotificationCount = 0;
            this.notificationCountReady = true;
            return;
        }
        this.unreadNotificationCount = Number(count) > 0 ? Number(count) : 0;
        this.notificationCountReady = true;
    },

});

// Load a user's GVDL profile
async function loadProfile(userId) {
    const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

    if (error) {
        console.error('Failed to load player profile:', error);
        store.profile = null;
        store.unreadNotificationCount = 0;
        store.notificationCountReady = true;
        return;
    }

    store.profile = data;
    await store.refreshNotificationCount();

    const { data: restrictionRows, error: restrictionError } = await supabase.rpc('get_my_account_restriction');
    if (restrictionError) {
        console.error('Failed to check account restrictions:', restrictionError);
        store.accountRestriction = null;
    } else {
        const restriction = restrictionRows?.[0];
        store.accountRestriction = restriction && restriction.status !== 'active' ? restriction : null;
    }
}

// Restore an existing login session
async function restoreSession() {
    const { data, error } = await supabase.auth.getSession();

    if (error) {
        console.error('Failed to restore login session:', error);
    }

    store.user = data?.session?.user || null;
    store.accountRestriction = null;
    store.unreadNotificationCount = 0;
    store.notificationCountReady = false;
    watchNotifications(store.user?.id);

    if (store.user) {
        await loadProfile(store.user.id);
        watchNotifications(store.user.id);
    } else {
        watchNotifications(null);
    }

    store.authReady = true;
}

restoreSession();

// Listen for login, logout and session changes.
supabase.auth.onAuthStateChange((_event, session) => {
    const nextUser = session?.user || null;
    const currentUserId = store.user?.id || null;
    const nextUserId = nextUser?.id || null;

    // Token refreshes and other events for the same account are not new
    // logins. Keep the existing profile and page data mounted.
    if (currentUserId === nextUserId) {
        store.authReady = true;
        return;
    }

    store.user = nextUser;
    store.profile = null;
    store.accountRestriction = null;
    store.unreadNotificationCount = 0;
    store.notificationCountReady = !nextUserId;
    watchNotifications(nextUserId);

    if (nextUserId) {
        // Defer the profile request until the auth callback completes.
        Promise.resolve().then(() => loadProfile(nextUserId));
    }

    store.authReady = true;
});

// Create Vue application
const app = Vue.createApp({
    data: () => ({ store }),
});

const router = VueRouter.createRouter({
    history: VueRouter.createWebHashHistory(),
    routes,
});

app.use(router);

app.mount('#app');
