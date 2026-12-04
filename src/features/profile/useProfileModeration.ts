import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MessagingService, ProfileService } from '../../services/interfaces';

type Options = {
  enabled: boolean;
  profileId: string;
  accountId: string | null;
  viewerProfileId: string | null;
  messaging: Pick<MessagingService, 'isProfileBlocked' | 'blockProfile' | 'unblockParticipant'>;
  profiles: Pick<ProfileService, 'reportProfile'>;
};
type Snapshot = {
  blocked: boolean | null;
  loadingBlock: boolean;
  loadError: string | null;
  pending: 'block' | 'report' | null;
  dialog: 'block' | 'report' | null;
  reason: string;
  error: string | null;
  success: string | null;
};
type Scope = {
  identity: readonly [boolean, string | null, string | null, string];
  enabled: boolean;
  active: boolean;
  generation: number;
  readPending: boolean;
  flight: Promise<boolean> | null;
  requestId: string | null;
  attemptedReason: string | null;
  snapshot: Snapshot;
};
const initial = (enabled: boolean): Snapshot => ({ blocked: null, loadingBlock: enabled, loadError: null, pending: null, dialog: null, reason: '', error: null, success: null });
const uuidUnavailable = 'Reporting is unavailable. Please try again.';
function requestId(): string | null {
  try { return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : null; }
  catch { return null; }
}
function submittedReceipt(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const receipt = value as { id?: unknown; createdAt?: unknown; status?: unknown };
  return typeof receipt.id === 'string' && receipt.id.trim().length > 0 && receipt.status === 'submitted'
    && typeof receipt.createdAt === 'string' && receipt.createdAt.trim().length > 0 && Number.isFinite(Date.parse(receipt.createdAt));
}

/** Account/target-scoped moderation; service acknowledgement owns every success. */
export function useProfileModeration({ enabled, profileId, accountId, viewerProfileId, messaging, profiles }: Options) {
  const allowed = enabled && Boolean(accountId?.trim() && viewerProfileId?.trim() && profileId.trim()) && viewerProfileId !== profileId;
  const scope = useMemo<Scope>(() => ({ identity: [enabled, accountId, viewerProfileId, profileId], enabled: allowed, active: false, generation: 0, readPending: false, flight: null, requestId: null, attemptedReason: null, snapshot: initial(allowed) }), [enabled, allowed, accountId, viewerProfileId, profileId]);
  const current = useRef(scope), services = useRef({ messaging, profiles });
  current.current = scope; services.current = { messaging, profiles };
  const [view, setView] = useState(() => ({ scope, snapshot: scope.snapshot }));
  const isCurrent = useCallback((owner: Scope, generation = owner.generation) => current.current === owner && owner.active && owner.generation === generation, []);
  const write = useCallback((owner: Scope, patch: Partial<Snapshot>, generation = owner.generation) => {
    if (!isCurrent(owner, generation)) return;
    owner.snapshot = { ...owner.snapshot, ...patch };
    setView({ scope: owner, snapshot: owner.snapshot });
  }, [isCurrent]);
  const readBlock = useCallback(() => {
    if (!scope.enabled || !isCurrent(scope) || scope.readPending || scope.snapshot.pending === 'block') return;
    const generation = scope.generation, service = services.current.messaging;
    scope.readPending = true;
    write(scope, { blocked: null, loadingBlock: true, loadError: null }, generation);
    void (async () => {
      try {
        const blocked = await service.isProfileBlocked(profileId);
        if (typeof blocked !== 'boolean') throw new Error('Invalid block acknowledgement');
        write(scope, { blocked, loadingBlock: false, loadError: null }, generation);
      } catch {
        write(scope, { blocked: null, loadingBlock: false, loadError: 'Block status could not be loaded. Please try again.' }, generation);
      } finally { if (isCurrent(scope, generation)) scope.readPending = false; }
    })();
  }, [scope, profileId, isCurrent, write]);
  useEffect(() => {
    scope.generation++; scope.active = true; scope.readPending = false; scope.flight = null;
    scope.requestId = null; scope.attemptedReason = null; scope.snapshot = initial(scope.enabled);
    write(scope, {}); readBlock();
    return () => { scope.active = false; scope.generation++; };
  }, [scope, readBlock, write]);

  const blockAvailable = useCallback(() => scope.enabled && isCurrent(scope), [scope, isCurrent]);
  const canBlockNow = useCallback(() => blockAvailable() && scope.snapshot.blocked !== null && !scope.snapshot.loadingBlock && !scope.snapshot.loadError && !scope.snapshot.pending && !scope.snapshot.success, [scope, blockAvailable]);
  const canReportNow = useCallback(() => scope.enabled && isCurrent(scope) && typeof services.current.profiles.reportProfile === 'function' && !scope.snapshot.pending && !scope.snapshot.success, [scope, isCurrent]);
  const openBlock = useCallback(() => {
    if (!blockAvailable() || scope.snapshot.pending || scope.snapshot.success || scope.snapshot.dialog === 'block') return;
    scope.requestId = null; scope.attemptedReason = null;
    write(scope, { dialog: 'block', reason: '', error: null, success: null });
  }, [scope, blockAvailable, write]);
  const openReport = useCallback(() => {
    if (!canReportNow() || scope.snapshot.dialog === 'report') return;
    scope.requestId = requestId(); scope.attemptedReason = null;
    write(scope, { dialog: 'report', reason: '', error: scope.requestId ? null : uuidUnavailable, success: null });
  }, [scope, canReportNow, write]);
  const close = useCallback(() => {
    if (!isCurrent(scope) || scope.snapshot.pending) return;
    scope.requestId = null; scope.attemptedReason = null;
    write(scope, { dialog: null, reason: '', error: null, success: null });
  }, [scope, isCurrent, write]);
  const setReason = useCallback((reason: string) => {
    if (!isCurrent(scope) || scope.snapshot.dialog !== 'report' || scope.snapshot.pending || scope.snapshot.success) return;
    if (scope.attemptedReason !== null && scope.attemptedReason !== reason.trim()) {
      scope.requestId = requestId(); scope.attemptedReason = null;
    }
    write(scope, { reason, error: scope.requestId ? null : uuidUnavailable, success: null });
  }, [scope, isCurrent, write]);
  const confirmBlock = useCallback((): Promise<boolean> => {
    if (!isCurrent(scope)) return Promise.resolve(false);
    if (scope.snapshot.pending === 'block' && scope.flight) return scope.flight;
    if (!canBlockNow() || scope.snapshot.dialog !== 'block') return Promise.resolve(false);
    const generation = scope.generation, blocked = !scope.snapshot.blocked, service = services.current.messaging;
    write(scope, { pending: 'block', error: null, success: null }, generation);
    const flight = (async () => {
      try {
        if (blocked) await service.blockProfile(profileId); else await service.unblockParticipant(profileId);
        if (!isCurrent(scope, generation)) return false;
        write(scope, { blocked, pending: null, dialog: 'block', reason: '', error: null, success: blocked ? 'Profile blocked.' : 'Profile unblocked.' }, generation);
        return true;
      } catch {
        write(scope, { pending: null, error: blocked ? 'This profile could not be blocked. Please try again.' : 'This profile could not be unblocked. Please try again.' }, generation);
        return false;
      } finally { if (isCurrent(scope, generation)) scope.flight = null; }
    })();
    scope.flight = flight; return flight;
  }, [scope, profileId, canBlockNow, isCurrent, write]);
  const submitReport = useCallback((): Promise<boolean> => {
    if (!isCurrent(scope)) return Promise.resolve(false);
    if (scope.snapshot.pending === 'report' && scope.flight) return scope.flight;
    const reportService = services.current.profiles, report = reportService.reportProfile;
    const expectedReporterProfileId = scope.identity[2];
    if (!canReportNow() || scope.snapshot.dialog !== 'report' || !report || !expectedReporterProfileId) return Promise.resolve(false);
    const reason = scope.snapshot.reason.trim();
    if (!reason || reason.length > 500) { write(scope, { error: 'Enter a reason between 1 and 500 characters.' }); return Promise.resolve(false); }
    if (!scope.requestId) { write(scope, { error: uuidUnavailable }); return Promise.resolve(false); }
    const generation = scope.generation, id = scope.requestId;
    scope.attemptedReason = reason;
    write(scope, { pending: 'report', error: null, success: null }, generation);
    const flight = (async () => {
      try {
        const receipt = await report.call(reportService, profileId, reason, id, expectedReporterProfileId);
        if (!submittedReceipt(receipt)) throw new Error('Invalid report acknowledgement');
        if (!isCurrent(scope, generation)) return false;
        scope.requestId = null; scope.attemptedReason = null;
        write(scope, { pending: null, dialog: 'report', reason: '', error: null, success: 'Report submitted.' }, generation);
        return true;
      } catch {
        write(scope, { pending: null, error: 'Your report could not be submitted. Please try again.' }, generation);
        return false;
      } finally { if (isCurrent(scope, generation)) scope.flight = null; }
    })();
    scope.flight = flight; return flight;
  }, [scope, profileId, canReportNow, isCurrent, write]);
  const snapshot = view.scope === scope ? view.snapshot : scope.snapshot;
  return { ...snapshot, canBlock: blockAvailable(), canReport: canReportNow(), openBlock, openReport, close, setReason, retryBlockState: readBlock, confirmBlock, submitReport };
}
