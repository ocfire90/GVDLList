export default {
    props: {
        message: {
            type: String,
            default: 'Loading...',
        },
    },
    template: `
        <div class="gvd-loading" role="status" aria-live="polite">
            <span class="gvd-loading-wheel" aria-hidden="true"></span>
            <span class="gvd-loading-message">{{ message }}</span>
        </div>
    `,
};
