export default {
    props: {
        author: { type: String, required: true },
        creators: { type: Array, required: true },
        verifier: { type: String, required: true },
    },
    template: `
        <div class="level-authors">
            <div class="type-title-sm">Publisher</div>
            <p class="type-body"><span>{{ author || 'Unknown' }}</span></p>
            <div class="type-title-sm">Verifier</div>
            <p class="type-body"><a :href="playerUrl(verifier)">{{ verifier || 'Unknown' }}</a></p>
        </div>
    `,
    methods: {
        playerUrl(player) {
            return `#/leaderboard?player=${encodeURIComponent(player)}`;
        },
    },
};
