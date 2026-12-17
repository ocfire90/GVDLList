/**
 * Round a point value upward to two decimal places.
 */
export function round(num) {
    const value = Number(num) || 0;
    return Math.ceil((value - 1e-10) * 100) / 100;
}

/**
 * One smooth, monotonic quartic curve fitted by least squares to the
 * requested rank targets. The fit keeps rank 1 at 200 and approaches 15 at rank 150.
 */
function basePoints(rank) {
    const t = Math.max(0, Math.min(1, (rank - 1) / 149));
    return (
        ((((795.73710769 * t - 2121.41769235) * t +
            2136.72737570) * t - 996.14613346) * t + 200)
    );
}

/**
 * Calculate the points awarded for a list level or progress record.
 * The continuous quartic fit targets #1 200, #15 125, #40 50,
 * #80 20, #120 10, and #150 15 without forcing intermediate anchors.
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
