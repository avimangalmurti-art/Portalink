import { PROFILE_BLOCK_CHANGED_EVENT, type ProfileBlockChange } from '../../features/profile/profileBlockEvents';
import { ProfileServiceError } from '../../types/profile';
import { requireSupabase } from './client';

export { PROFILE_BLOCK_CHANGED_EVENT } from '../../features/profile/profileBlockEvents';

type VisibilityScope = {
  client: ReturnType<typeof requireSupabase>;
  accountId: string | null | undefined;
  viewerProfileId: string | undefined;
  generation: number;
  unsubscribe: () => void;
};
let currentScope: VisibilityScope | null = null;
let listeningForBlocks = false;
const reads = new WeakMap<ReadonlySet<string>, { scope: VisibilityScope; generation: number }>();

function changed(): never {
  throw new ProfileServiceError('network', 'Your account or block settings changed. Try again.');
}

function scopeFor(client: ReturnType<typeof requireSupabase>): VisibilityScope {
  if (currentScope?.client === client) return currentScope;
  if (currentScope) { currentScope.generation++; currentScope.unsubscribe(); }
  const scope: VisibilityScope = { client, accountId: undefined, viewerProfileId: undefined, generation: 0, unsubscribe: () => undefined };
  currentScope = scope;
  const { data } = client.auth.onAuthStateChange((event, session) => {
    if (currentScope !== scope) return;
    const accountId = session?.user.is_anonymous ? null : session?.user.id ?? null;
    // Restoring or refocusing a signed-in tab can re-emit SIGNED_IN for the
    // same account. Its pending visibility reads still belong to this scope.
    if ((scope.accountId !== undefined && scope.accountId !== accountId) || event === 'SIGNED_OUT') {
      scope.generation++;
      scope.viewerProfileId = undefined;
    }
    scope.accountId = accountId;
  });
  scope.unsubscribe = () => data.subscription.unsubscribe();
  if (!listeningForBlocks && typeof window !== 'undefined') {
    window.addEventListener(PROFILE_BLOCK_CHANGED_EVENT, event => {
      const detail = (event as CustomEvent<ProfileBlockChange>).detail;
      if (currentScope && (!detail?.viewerProfileId || !currentScope.viewerProfileId || detail.viewerProfileId === currentScope.viewerProfileId)) {
        currentScope.generation++;
      }
    });
    listeningForBlocks = true;
  }
  return scope;
}

/** Reject an older account/settings snapshot after any longer content read. */
export function assertProfileBlockReadCurrent(ids: ReadonlySet<string>): void {
  const read = reads.get(ids);
  if (!read || currentScope !== read.scope || read.scope.generation !== read.generation) changed();
}

/** Fresh, outgoing-only block edges. No result is cached across reads or accounts. */
export async function readBlockedProfileIds(): Promise<ReadonlySet<string>> {
  const client = requireSupabase();
  const scope = scopeFor(client);
  const started = scope.generation;
  const assertCurrent = () => { if (currentScope !== scope || scope.generation !== started) changed(); };
  try {
    const { data, error } = await client.auth.getSession();
    assertCurrent();
    if (error) throw error;
    const user = data.session?.user;
    const accountId = user?.is_anonymous ? null : user?.id ?? null;
    if (scope.accountId !== undefined && scope.accountId !== accountId) {
      scope.generation++;
      scope.accountId = accountId;
      scope.viewerProfileId = undefined;
      changed();
    }
    scope.accountId = accountId;
    const ids = new Set<string>();
    if (!accountId) {
      reads.set(ids, { scope, generation: started });
      return ids;
    }
    const profile = await client.from('profiles').select('id').eq('account_id', accountId).maybeSingle();
    assertCurrent();
    if (profile.error) throw profile.error;
    const viewerProfileId = profile.data?.id as string | undefined;
    scope.viewerProfileId = viewerProfileId;
    if (viewerProfileId) {
      const result = await client.from('direct_message_blocks').select('blocked_profile_id').eq('blocker_profile_id', viewerProfileId);
      assertCurrent();
      if (result.error) throw result.error;
      for (const row of result.data ?? []) if (typeof row.blocked_profile_id === 'string' && row.blocked_profile_id !== viewerProfileId) ids.add(row.blocked_profile_id);
    }
    reads.set(ids, { scope, generation: started });
    return ids;
  } catch (error) {
    if (error instanceof ProfileServiceError) throw error;
    throw new ProfileServiceError('network', 'Blocked creators could not be checked. Try again.');
  }
}
