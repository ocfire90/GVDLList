// https://stackoverflow.com/questions/3452546/how-do-i-get-the-youtube-video-id-from-a-url
export function getYoutubeIdFromUrl(url) {
    return url.match(
        /.*(?:youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=)([^#\&\?]*).*/,
    )?.[1] ?? '';
}

export function embed(video) {
    return `https://www.youtube.com/embed/${getYoutubeIdFromUrl(video)}`;
}

export function localize(num) {
    return num.toLocaleString(undefined, { minimumFractionDigits: 3 });
}

export function getThumbnailFromId(id) {
    return `https://img.youtube.com/vi/${id}/mqdefault.jpg`;
}

// https://stackoverflow.com/questions/2450954/how-to-randomize-shuffle-a-javascript-array
export function shuffle(array) {
    let currentIndex = array.length, randomIndex;

    // While there remain elements to shuffle.
    while (currentIndex != 0) {
        // Pick a remaining element.
        randomIndex = Math.floor(Math.random() * currentIndex);
        currentIndex--;

        // And swap it with the current element.
        [array[currentIndex], array[randomIndex]] = [
            array[randomIndex],
            array[currentIndex],
        ];
    }

    return array;
}


const DIFFICULTY_MAP = [
    [/^extreme(?:\\s*[+-])?$/i, 'Extreme Demon'],
    [/^insane(?:\\s*[+-])?$/i, 'Insane Demon'],
    [/^hard(?:\\s*[+-])?$/i, 'Hard Demon'],
    [/^medium$/i, 'Medium Demon'],
    [/^easy$/i, 'Easy Demon'],
    [/^non[ -]?demon$/i, 'Non-demon'],
];

export function normalizeDifficulty(value) {
    const difficulty = String(value || '').trim();
    if (!difficulty) return '';
    return DIFFICULTY_MAP.find(([pattern]) => pattern.test(difficulty))?.[1] || difficulty;
}

export function getDifficultyFaceUrl(value) {
    const files = {
        'Extreme Demon': 'ExtremeDemon.png',
        'Insane Demon': 'InsaneDemon.png',
        'Hard Demon': 'Demon.png',
        'Medium Demon': 'MediumDemon.png',
        'Easy Demon': 'EasyDemon.png',
    };
    const file = files[normalizeDifficulty(value)];
    return file ? 'https://geometrydash.wiki.gg/wiki/Special:Redirect/file/' + file : '';
}
