export default [
    { path: '/', component: () => import('./pages/Home.js') },
    { path: '/list', component: () => import('./pages/List.js?v=20261219-list-recovery') },
    { path: '/rated-plus', component: () => import('./pages/List.js?v=20261228-rated-plus'), props: { indexFile: '_rated_plus.json' } },
    { path: '/leaderboard', component: () => import('./pages/Leaderboard.js') },
    { path: '/roulette', component: () => import('./pages/Roulette.js?v=20261224-roulette-module-fix') },
    { path: '/account', component: () => import('./pages/Account.js') },
    { path: '/notifications', component: () => import('./pages/Notifications.js') },
    { path: '/submit-record', component: () => import('./pages/SubmitRecord.js') },
    { path: '/submit-level', component: () => import('./pages/SubmitLevel.js') },
    { path: '/player/:username', component: () => import('./pages/Player.js') },
    {
        path: '/platformer',
        component: () => import('./pages/List.js?v=20261219-list-recovery'),
        props: { indexFile: '_platformer.json' },
    },
    {
        path: '/challenge',
        component: () => import('./pages/List.js?v=20261219-list-recovery'),
        props: { indexFile: '_challenge.json' },
    },
    {
        path: '/created',
        component: () => import('./pages/List.js?v=20261219-list-recovery'),
        props: { indexFile: '_created.json' },
    },
    {
        path: '/upcoming',
        component: () => import('./pages/List.js?v=20261219-list-recovery'),
        props: { indexFile: '_upcoming.json' },
    },
];
