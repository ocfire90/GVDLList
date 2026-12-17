/**
 * Round a point value upward to two decimal places.
 */
export function round(num) {
    const value = Number(num) || 0;
    return Math.ceil((value - 1e-10) * 100) / 100;
}

/**
 * Monotone cubic interpolation through the list's point-value anchors.
 * This preserves a smooth curve without overshooting between anchor ranks.
 */
function basePoints(rank) {
    const ranks = [1, 15, 40, 80, 120, 150];
    const values = [200, 125, 50, 20, 10, 5];
    const h = ranks.slice(0, -1).map((x, i) => ranks[i + 1] - x);
    const delta = values.slice(0, -1).map((y, i) => (values[i + 1] - y) / h[i]);
    const slopes = new Array(ranks.length);

    const endpointSlope = (h0, h1, d0, d1) => {
        let slope = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1);
        if (Math.sign(slope) !== Math.sign(d0)) {
            slope = 0;
        } else if (
            Math.sign(d0) !== Math.sign(d1) &&
            Math.abs(slope) > Math.abs(3 * d0)
        ) {
            slope = 3 * d0;
        }
        return slope;
    };

    slopes[0] = endpointSlope(h[0], h[1], delta[0], delta[1]);
    for (let i = 1; i < ranks.length - 1; i++) {
        if (delta[i - 1] === 0 || delta[i] === 0 ||
            Math.sign(delta[i - 1]) !== Math.sign(delta[i])) {
            slopes[i] = 0;
        } else {
            const w1 = 2 * h[i] + h[i - 1];
            const w2 = h[i] + 2 * h[i - 1];
            slopes[i] = (w1 + w2) /
                (w1 / delta[i - 1] + w2 / delta[i]);
        }
    }
    slopes[ranks.length - 1] = endpointSlope(
        h[h.length - 1],
        h[h.length - 2],
        delta[delta.length - 1],
        delta[delta.length - 2]
    );

    if (rank <= ranks[0]) return values[0];
    if (rank >= ranks[ranks.length - 1]) return values[values.length - 1];

    const i = h.findIndex((width, index) => rank <= ranks[index + 1]);
    const t = (rank - ranks[i]) / h[i];
    const t2 = t * t;
    const t3 = t2 * t;

    return (
        (2 * t3 - 3 * t2 + 1) * values[i] +
        (t3 - 2 * t2 + t) * h[i] * slopes[i] +
        (-2 * t3 + 3 * t2) * values[i + 1] +
        (t3 - t2) * h[i] * slopes[i + 1]
    );
}

/**
 * Calculate the points awarded for a list level or progress record.
 * Anchor values: #1 200, #15 125, #40 50, #80 20, #120 10, #150 5.
 * @param {Number} rank Position on the list
 * @param {Number} percent Percentage of completion
 * @param {Number} minPercent Minimum percentage required
 * @returns {Number}
 */
export function score(rank, percent, minPercent) {
    if (rank > 150) {
        return 0;
    }
    if (rank > 75 && percent < 100) {
        return 0;
    }

    let points = basePoints(rank);
    points *= (percent - (minPercent - 1)) / (100 - (minPercent - 1));
    points = Math.max(0, points);

    if (percent !== 100) {
        points -= points / 3;
    }

    return Math.max(round(points), 0);
}
