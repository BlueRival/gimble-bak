// The website refuses a page that softens a number or a date ("about 30%"), and one refused page stops the
// deploy of every project. This is the website's rule, so the site/ check and the change log check apply it
// before the text leaves this repository. Pure: the caller passes the text in.

// "Almost as good" is not about a number, so these words count only in front of one.
const HEDGE = /\b(?:approximately|approx|roughly|(?:nearly|almost|about|around) (?:\d|one|two|a year))/gi;
// A source's own words, in quotation marks, are quoted as the source wrote them.
const QUOTED = /"[^"<>]*"/g;

/** One fault per softened number or date in the text, outside quotation marks. */
export const softenedFaults = (text) =>
  (text.replace(QUOTED, '').match(HEDGE) ?? []).map((hedge) => `"${hedge}" softens a number or a date`);
