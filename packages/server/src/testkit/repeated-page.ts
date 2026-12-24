import type { Answer } from './fixture-network.js';
import type { FixtureResponse } from './fixtures.js';
import type { Sent } from './mock-fetch.js';

/** How many times a page is given again before the network fails, so that a walk that does not stop still ends. */
const rounds = 10;
const failure: FixtureResponse = { status: 500, body: '' };

const addressOf = ({ method, url }: Sent) => `${method} ${url.origin}${url.pathname}`;

/**
 * The answers of a CRM that gives the first page for every page. `sent` holds the requests of the first page and
 * `responses` what answered each. A request gets what the first page got from the same method and address, so a request
 * that only the first page needs is not mixed up with the page itself. An address the first page did not ask for gets
 * the response at its turn.
 */
export function repeatedPage(sent: readonly Sent[], responses: readonly FixtureResponse[]): Answer {
  const addresses = sent.map(addressOf);
  const asked: string[] = [];
  return (request) => {
    const address = addressOf(request);
    const own = responses.filter((_, index) => addresses[index] === address);
    const [given, turn] =
      own.length > 0 ? [own, asked.filter((each) => each === address).length] : [responses, asked.length];
    asked.push(address);
    const response = asked.length > responses.length * rounds ? undefined : given[turn % given.length];
    return response ?? failure;
  };
}
