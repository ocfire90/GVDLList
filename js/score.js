/**
 * Round a point value upward to two decimal places.
 */
export function round(num) {
    const value = Number(num) || 0;
    return Math.ceil((value - 1e-10) * 100) / 100;
}

/**
 * Calculate the points awarded for a list level or progress record.
 * Rank 1 is worth 200 points and rank 150 is worth 5 points.
 * The existing curve shape is preserved between those endpoints.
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

    const rankProgress = Math.pow((rank - 1) / 149, 0.4);
    let points = 200 - 195 * rankProgress;
    points *= (percent - (minPercent - 1)) / (100 - (minPercent - 1));
    points = Math.max(0, points);

    if (percent !== 100) {
        points -= points / 3;
    }

    return Math.max(round(points), 0);
}
