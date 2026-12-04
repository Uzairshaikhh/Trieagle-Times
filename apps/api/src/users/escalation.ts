/**
 * Privilege-escalation guards, kept pure so they are unit-tested in isolation.
 * An actor may only grant permissions they hold, and may only manage users whose
 * permissions they fully hold (an Administrator cannot reset a Super Admin).
 */
export function missingFrom(actor: ReadonlySet<string>, wanted: Iterable<string>): string[] {
  return [...new Set(wanted)].filter((p) => !actor.has(p));
}

export function canGrant(actor: ReadonlySet<string>, rolePermissions: Iterable<string>): boolean {
  return missingFrom(actor, rolePermissions).length === 0;
}

export function dominates(actor: ReadonlySet<string>, target: Iterable<string>): boolean {
  return missingFrom(actor, target).length === 0;
}

/** Readable temporary password: 4 groups of 5 from an unambiguous alphabet (~99 bits). */
export function temporaryPassword(rand: (n: number) => number): string {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  return Array.from({ length: 4 }, () => Array.from({ length: 5 }, () => A[rand(A.length)]).join('')).join('-');
}
