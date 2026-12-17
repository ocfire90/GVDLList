/**
 * Round a point value upward to two decimal places.
 */
export function round(num) {
    const value = Number(num) || 0;
    return Math.ceil((value - 1e-10) * 100) / 100;
}

/**
 * Preserve the original fitted curve's shape while mapping its range
 * from [5, 200] to [15, 200]. This keeps the curve strictly decreasing,
 * with rank 1 at 200 and rank 150 at 15.
 */
function basePoints(rank) {
    const t = Math.max(0, Math.min(1, (rank - 1) / 149));
    return (
        ((((622.81385082 * t - 1809.37216364) * t +
            1935.30277483) * t - 933.74446201) * t + 200)
    );
}

/**
 * Calculate the points awarded for a list level or progress record.
 * The original continuous quartic curve is vertically rescaled so #1 stays
 * at 200 and #150 becomes 15, preserving its shape and strict decrease.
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
