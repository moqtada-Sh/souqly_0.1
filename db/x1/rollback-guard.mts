// X1: when `move-store --rollback` must refuse (final audit, 28 Dec 2026).
// The rollback deletes EVERY row of the store on the target and the target's fence row. That is right only when the
// target held no copy of the store before this move: then the rows there are this move's partial copy.
// If the target already held a copy (a move back, or a target fenced 'moved' by an earlier move), the delete would
// destroy that earlier copy. On shard 0 it would destroy the store's original rows. So the rollback refuses, with no write.
//
// What the target looks like after stage 1 of a move:
// - Fresh target: no fence row before, so stage 1 INSERTs it with version 1.
// - Target with an earlier copy: the fence row existed ('moved'), so stage 1 UPDATEs it to 'incoming' with
//   version + 1, which is >= 2.
// A fence still 'moved' or 'active' means stage 1 never ran on this target, and there is nothing of this move to remove.
// The mover's preflight also refuses to start when the target has rows of the store but no fence row (a leftover),
// so "version 1" really means "this move created the fence".
export interface FenceRow { state: string; version: number | string }

export function rollbackRefusal(to: number, targetFence: FenceRow | undefined): string | null {
  if (to === 0)
    return "the target is shard 0, every store's original home: it held the store's rows before this move";
  if (!targetFence) return null; // stage 1 never ran: nothing on the target, only the directory/source to undo
  if (targetFence.state === "moved" || targetFence.state === "active")
    return `the target fence is '${targetFence.state}': the target holds an earlier copy, and this move never marked it incoming`;
  if (Number(targetFence.version) > 1)
    return `the target fence existed before this move (version ${targetFence.version}): the target held an earlier copy`;
  return null;
}

export const REFUSAL_HELP = [
  "rollback REFUSED, nothing written (it would delete the target's earlier copy of the store).",
  "To unfreeze by hand (shown to the server admin first):",
  "  - source fence: UPDATE store_shard_state SET state = 'active', version = version + 1 WHERE store_id = ? AND state = 'migrating';",
  "  - directory:    UPDATE shard_map SET state = 'active', version = version + 1 WHERE store_id = ? AND state = 'migrating';",
  "  - target fence: UPDATE store_shard_state SET state = 'moved', moved_to = <source shard>, version = version + 1 WHERE store_id = ?;",
  "Example: ops/shard1/shard0-fence-201-moved.sql. No row of the store is deleted on either side.",
].join("\n");
