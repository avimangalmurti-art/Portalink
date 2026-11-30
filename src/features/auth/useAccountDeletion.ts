import { useCallback, useEffect, useRef, useState } from 'react';
import { useServices } from '../../contexts/ServicesContext';
import { useAsyncAction } from '../../hooks/useAsyncAction';
import { toAuthError } from '../../types/auth';
import type { AccountDeletionCapability, AuthError, DeleteAccountResult } from '../../types/auth';

/**
 * Account deletion, as the UI needs it.
 *
 * Two separate requests, because they answer two different questions and fail
 * independently: what deletion would remove and whether it is possible at all
 * (`capability`), and the deletion itself (`submit`). The capability is read
 * before any destructive control is shown, so the product can state plainly
 * that the operation cannot be performed rather than offering a button that
 * quietly does nothing.
 *
 * Everything backend-shaped stays behind `AuthService`; this hook holds only the
 * states a destructive flow must render — loading, error, retry, and an outcome
 * that is never assumed to be success.
 */
export function useAccountDeletion({
  accountEmail,
  accountId



}: {accountEmail: string | null;accountId: string | null;}) {
  const {
    auth
  } = useServices();
  const scopeRef = useRef({ accountId, accountEmail });
  // Synchronous, per-account protection against repeated destructive requests.
  const isDeletingRef = useRef(false);
  if (scopeRef.current.accountId !== accountId || scopeRef.current.accountEmail !== accountEmail) {
    scopeRef.current = { accountId, accountEmail };
    isDeletingRef.current = false;
  }
  const scope = scopeRef.current;
  const actionScopeRef = useRef(scope);
  const [capability, setCapability] = useState<AccountDeletionCapability | null>(null);
  const [ownedResult, setResult] = useState<{ scope: typeof scope; value: DeleteAccountResult } | null>(null);
  // Mask the previous account during render, before any identity-reset effect.
  const result = ownedResult?.scope === scope ? ownedResult.value : null;
  const [error, setError] = useState<AuthError | null>(null);
  const [confirmation, setConfirmation] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const isConfirmationMatched = Boolean(accountEmail?.trim()) && confirmation.trim().toLowerCase() === accountEmail?.trim().toLowerCase();
  const canSubmit = capability?.isAvailable === true && Boolean(accountId) && isConfirmationMatched;
  const loadCapability = useAsyncAction(async () => {
    setCapability(await auth.getAccountDeletionCapability());
  });
  const refreshStatus = useCallback(async () => {
    if (auth.getAccountDeletionStatus) {
      const pending = await auth.getAccountDeletionStatus().catch(() => null);
      if (scopeRef.current === scope && pending) setResult({ scope, value: pending });
    }
  }, [auth, scope]);
  useEffect(() => {
    void loadCapability.run();
    // Read once per mount: the capability describes the implementation, not the
    // session, so it does not change while the sheet is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const action = useAsyncAction(async () => {
    if (scopeRef.current !== scope || !canSubmit || !accountId || isDeletingRef.current || result?.isDeleted || result?.status === 'pending' || result?.status === 'processing') {
      return;
    }
    setError(null);
    actionScopeRef.current = scope;
    isDeletingRef.current = true;
    try {
      const outcome = await auth.deleteAccount({
        accountId,
        confirmation
      });
      if (scopeRef.current === scope) setResult({ scope, value: outcome });
    } catch (caught) {
      if (scopeRef.current !== scope) return;
      const authError = toAuthError(caught);
      // "No backend can do this" is an outcome, not a retryable failure: there
      // is nothing to try again, and the honest thing to report is that the
      // account is untouched.
      if (authError.code === 'deletion_unavailable') {
        setResult({ scope, value: {
          isDeleted: false,
          message: authError.message
        } });
        return;
      }
      setError(authError);
      // A mismatch belongs on the field that caused it, not only in a banner.
      if (authError.code === 'confirmation_mismatch') {
        setFieldError(authError.message);
      }
      throw caught;
    } finally {
      // Released on failure too, so Try again works without reopening the flow.
      if (scopeRef.current === scope) isDeletingRef.current = false;
    }
  });
  const resetAction = action.reset;
  useEffect(() => {
    setConfirmation('');
    setFieldError(null);
    setError(null);
    setResult(current => current?.scope === scope ? current : null);
    resetAction();
  }, [scope, resetAction]);

  /** True only when the typed confirmation exactly matches the account email. */
  const submit = useCallback(() => {
    if (scopeRef.current !== scope || !capability?.isAvailable || !accountId || isDeletingRef.current || result?.isDeleted || result?.status === 'pending' || result?.status === 'processing') return false;
    if (!isConfirmationMatched) {
      // Stated on the field rather than silently refusing.
      setFieldError(`Type ${accountEmail ?? 'your email address'} exactly to confirm.`);
      return false;
    }
    setFieldError(null);
    void action.run();
    return true;
  }, [isConfirmationMatched, accountEmail, accountId, capability, action, result, scope]);
  return {
    capability,
    /** True while the capability is still being read. */
    isCheckingCapability: loadCapability.status === 'idle' || loadCapability.status === 'loading',
    /** The capability itself could not be read, so nothing should be offered. */
    capabilityError: loadCapability.status === 'error',
    confirmation,
    setConfirmation: useCallback((value: string) => {
      setConfirmation(value);
      setFieldError(null);
    }, []),
    fieldError,
    isConfirmationMatched,
    canSubmit,
    isDeleting: actionScopeRef.current === scope && action.isLoading,
    hasFailed: actionScopeRef.current === scope && action.status === 'error',
    error: actionScopeRef.current === scope ? error : null,
    result,
    refreshStatus,
    submit,
    cancel: async () => {
      if (scopeRef.current !== scope || !auth.cancelAccountDeletion || result?.status !== 'pending' || isDeletingRef.current) return;
      isDeletingRef.current = true;
      actionScopeRef.current = scope;
      setError(null);
      try {
        const outcome = await auth.cancelAccountDeletion();
        if (scopeRef.current === scope) setResult({ scope, value: outcome });
      }
      catch (caught) { if (scopeRef.current === scope) setError(toAuthError(caught)); }
      finally { if (scopeRef.current === scope) isDeletingRef.current = false; }
    },
    retry: submit,
    reset: useCallback(() => {
      setConfirmation('');
      setFieldError(null);
      setError(null);
      setResult((current) => current?.scope === scope && (current.value.status === 'pending' || current.value.status === 'processing') ? current : null);
      action.reset();
    }, [action, scope])
  };
}
