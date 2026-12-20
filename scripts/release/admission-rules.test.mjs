import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { admittedBy } from './admission-rules.mjs';
import { main } from './admission.mjs';

const approval = (login, role, commit) => ({ login, role, commit });

describe('admittedBy', () => {
  it('admits by the admin who approved the head', () => {
    assert.equal(admittedBy([approval('ann', 'admin', 'c2')], 'c2', 'bot'), 'ann');
  });

  it('refuses the write role', () => {
    assert.equal(admittedBy([approval('bob', 'write', 'c2')], 'c2', 'bot'), undefined);
  });

  it('refuses an admin who approved an older commit', () => {
    assert.equal(admittedBy([approval('ann', 'admin', 'c1')], 'c2', 'bot'), undefined);
  });

  it('refuses the bot, and takes the next admin', () => {
    const list = [approval('bot', 'admin', 'c2'), approval('ann', 'admin', 'c2')];
    assert.equal(admittedBy(list.slice(0, 1), 'c2', 'bot'), undefined);
    assert.equal(admittedBy(list, 'c2', 'bot'), 'ann');
  });

  it('refuses an empty list', () => {
    assert.equal(admittedBy([], 'c2', 'bot'), undefined);
  });
});

describe('admission command', () => {
  const env = (approvals) => ({ HEAD: 'c2', BOT_NAME: 'bot', APPROVALS: JSON.stringify(approvals) });

  it('prints the login, or nothing', () => {
    assert.equal(main(env([approval('ann', 'admin', 'c2')])), 'ann');
    assert.equal(main(env([])), '');
  });

  it('refuses a missing variable and a list that is not approvals', () => {
    assert.throws(() => main({ BOT_NAME: 'bot', APPROVALS: '[]' }), /HEAD is not valid/u);
    assert.throws(() => main(env([{ login: 'ann' }])), /APPROVALS is not a list of approvals/u);
    assert.throws(() => main({ HEAD: 'c2', BOT_NAME: 'bot', APPROVALS: '{}' }), /APPROVALS is not a list/u);
  });
});
