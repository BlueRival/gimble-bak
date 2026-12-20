// Who lets a pull request into the release queue. Only an admin of the repository does, and
// only by approving the commit that is the head of the pull request now. The write role is not
// enough, and the release bot never admits its own work.

/**
 * The login of the admin whose approval of `head` lets the pull request in, or undefined.
 * An approval is `{ login, role, commit }`: who gave it, their role in the repository (admin,
 * write, read or none), and the commit it was given on. `bot` is the login of the release bot.
 */
export function admittedBy(approvals, head, bot) {
  return approvals.find(
    (approval) => approval.role === 'admin' && approval.login !== bot && approval.commit === head,
  )?.login;
}
