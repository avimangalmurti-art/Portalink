import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { NewCategoryDialog } from '../../components/profile/NewCategoryDialog';
import { useAuth } from '../../contexts/AuthContext';
import { useProfileData } from '../../contexts/ProfileDataContext';
import { useServices } from '../../contexts/ServicesContext';
import { validateCategoryLabel } from '../profile/useCategoryManagement';
import type { PortfolioCategory } from '../../types/domain';
import './mobile-portal-field.css';

type MobilePortalFieldProps = {
  profileId: string;
  value: string | null;
  disabled: boolean;
  onChange: (id: string, label?: string) => Promise<boolean>;
  onLabelChange?: (label: string) => void;
};

const errorMessage = (error: unknown, fallback: string) => error instanceof Error && error.message ? error.message : fallback;

/** Owner-only Portal choice for the mobile details step; no default is inferred. */
export function MobilePortalField({ profileId, value, disabled, onChange, onLabelChange }: MobilePortalFieldProps) {
  const { profiles } = useServices();
  const { user, viewerProfileId, loginSession, isAuthenticated } = useAuth();
  const { scope: cacheScope, invalidateProfiles } = useProfileData();
  const accountId = user?.id ?? null;
  // Identity objects fence A -> B -> A as well as ordinary account/profile changes.
  const scope = useMemo(() => ({ profileId, profiles, accountId, viewerProfileId, loginSession, cacheScope, isAuthenticated }),
    [profileId, profiles, accountId, viewerProfileId, loginSession, cacheScope, isAuthenticated]);
  type Scope = typeof scope;
  const owned = Boolean(accountId) && isAuthenticated && viewerProfileId === profileId;
  const currentScope = useRef(scope);
  currentScope.current = scope;
  const mounted = useRef(true);
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;
  const callbacks = useRef({ onChange, onLabelChange });
  callbacks.current = { onChange, onLabelChange };
  const reportedLabel = useRef<{ scope: Scope; id: string; label: string } | null>(null);
  const active = (expected: Scope) => mounted.current && currentScope.current === expected && Boolean(expected.accountId)
    && expected.isAuthenticated && expected.viewerProfileId === expected.profileId;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  type PortalList = { scope: Scope; status: 'loading' | 'ready' | 'error'; categories: PortfolioCategory[]; error: string | null };
  const [list, setList] = useState<PortalList>({ scope, status: 'loading', categories: [], error: null });
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let cancelled = false;
    if (!scope.accountId || !scope.isAuthenticated || scope.viewerProfileId !== scope.profileId) return;
    setList({ scope, status: 'loading', categories: [], error: null });
    const read = async () => scope.profiles.getProfileOverview
      ? scope.profiles.getProfileOverview(scope.profileId) : scope.profiles.getProfile(scope.profileId);
    void read().then(profile => {
      if (cancelled || !mounted.current || currentScope.current !== scope) return;
      if (profile.id !== scope.profileId) throw new Error('The requested profile could not be confirmed.');
      setList({ scope, status: 'ready', categories: profile.categories, error: null });
    }).catch((error: unknown) => {
      if (cancelled || !mounted.current || currentScope.current !== scope) return;
      setList({ scope, status: 'error', categories: [], error: errorMessage(error, 'Please try again.') });
    });
    return () => { cancelled = true; };
  }, [scope, reload]);
  const categories = list.scope === scope ? list.categories : [];
  const status = list.scope === scope ? list.status : 'loading';
  const loadError = list.scope === scope ? list.error : null;

  const [pending, setPending] = useState<{ scope: Scope; kind: 'creating' | 'selecting' } | null>(null);
  const flight = useRef<{ scope: Scope } | null>(null);
  const busy = pending?.scope === scope;
  const locked = disabled || !owned || status !== 'ready' || busy;
  const [selectionError, setSelectionError] = useState<{ scope: Scope; message: string } | null>(null);
  type Creator = { scope: Scope; open: boolean; label: string; iconName: string; error: string | null };
  const [creator, setCreator] = useState<Creator>({ scope, open: false, label: '', iconName: 'shapes', error: null });
  const creatorRef = useRef(creator);
  creatorRef.current = creator;

  const bind = async (category: PortfolioCategory, expected: Scope, created = false) => {
    if (!active(expected) || disabledRef.current) return false;
    try {
      const saved = await callbacks.current.onChange(category.id, category.label);
      if (!active(expected)) return false;
      if (saved) {
        const previous = reportedLabel.current;
        if (previous?.scope !== expected || previous.id !== category.id || previous.label !== category.label) {
          reportedLabel.current = { scope: expected, id: category.id, label: category.label };
          callbacks.current.onLabelChange?.(category.label);
        }
        return true;
      }
      setSelectionError({ scope: expected, message: created
        ? 'The Portal was created, but could not be selected. Choose it from the list to try again.'
        : 'That Portal could not be selected. Your files and details are still here.' });
    } catch (error) {
      if (!active(expected)) return false;
      setSelectionError({ scope: expected, message: created
        ? `The Portal was created, but could not be selected. ${errorMessage(error, 'Choose it from the list to try again.')}`
        : errorMessage(error, 'That Portal could not be selected. Please try again.') });
    }
    return false;
  };
  const select = async (id: string) => {
    const category = categories.find(item => item.id === id);
    if (locked || !active(scope) || disabledRef.current || flight.current?.scope === scope || !category) return;
    const operation = { scope };
    flight.current = operation;
    setPending({ scope, kind: 'selecting' });
    setSelectionError(null);
    try { await bind(category, scope); }
    finally {
      if (flight.current === operation) {
        flight.current = null;
        if (active(scope)) setPending(null);
      }
    }
  };
  const create = async (label: string, iconName: string) => {
    if (locked || !active(scope) || disabledRef.current || flight.current?.scope === scope
      || creatorRef.current.scope !== scope || !creatorRef.current.open) return;
    const invalid = validateCategoryLabel(label, categories, null);
    setCreator({ scope, open: true, label, iconName, error: invalid });
    if (invalid) return;
    const operation = { scope };
    flight.current = operation;
    setPending({ scope, kind: 'creating' });
    setSelectionError(null);
    try {
      // The existing service's default is canonical. "mixed" is not a valid
      // CategoryFormat; file composition does not require a new Portal format.
      const category = await profiles.createCategory(profileId, { label: label.trim(), iconName, blurb: '' });
      if (!active(scope)) return;
      setList(previous => previous.scope === scope ? { ...previous, categories: [...previous.categories.filter(item => item.id !== category.id), category] } : previous);
      invalidateProfiles();
      // A confirmed creation closes this editor before binding. A rejected
      // binding can retry this retained option, never the creation request.
      setCreator({ scope, open: false, label: '', iconName: 'shapes', error: null });
      if (disabledRef.current) {
        setSelectionError({ scope, message: 'The Portal was created. Select it when this form is ready.' });
        return;
      }
      await bind(category, scope, true);
    } catch (error) {
      if (active(scope)) setCreator({ scope, open: true, label, iconName, error: errorMessage(error, 'That Portal could not be created. Please try again.') });
    } finally {
      if (flight.current === operation) {
        flight.current = null;
        if (active(scope)) setPending(null);
      }
    }
  };

  const id = useId();
  const selected = categories.find(category => category.id === value);
  useEffect(() => {
    if (!selected || !mounted.current || currentScope.current !== scope) return;
    const previous = reportedLabel.current;
    if (previous?.scope === scope && previous.id === selected.id && previous.label === selected.label) return;
    reportedLabel.current = { scope, id: selected.id, label: selected.label };
    callbacks.current.onLabelChange?.(selected.label);
  }, [scope, selected]);

  // A portalled creator still bubbles through its React parent. Its submit
  // must finish Portal creation without submitting the project-details form.
  return <div data-mobile-upload-portal="" onSubmit={event => event.stopPropagation()}>
    <label htmlFor={id}>Portal</label>
    <select id={id} value={value ?? ''} disabled={locked} onChange={event => { void select(event.target.value); }} aria-describedby={`${id}-hint`}>
      <option value="" disabled>Choose a Portal</option>
      {value && !selected && <option value={value} disabled>{status === 'loading' && owned ? 'Selected Portal (loading…)' : 'Selected Portal (unavailable)'}</option>}
      {categories.map(category => <option key={category.id} value={category.id}>{category.label}</option>)}
    </select>
    <p id={`${id}-hint`} className="mobile-upload-portal-hint">Where this project will appear.</p>
    <button type="button" data-ui-control="button" data-control-variant="ghost" data-control-size="sm" className="mobile-upload-new-portal" disabled={locked} onClick={() => {
      if (locked || !active(scope) || disabledRef.current || flight.current?.scope === scope) return;
      setSelectionError(null);
      setCreator(previous => previous.scope === scope ? { ...previous, open: true, error: null } : { scope, open: true, label: '', iconName: 'shapes', error: null });
    }}>New Portal</button>
    {!owned ? <p role="status" className="mobile-upload-portal-error">Only this profile’s owner can choose a Portal.</p>
      : status === 'loading' ? <p role="status" className="mobile-upload-portal-hint">Loading Portals…</p>
      : loadError && <div className="mobile-upload-portal-error"><p role="alert">Your Portals could not be loaded. {loadError}</p><button type="button" data-ui-control="button" data-control-variant="ghost" data-control-size="sm" disabled={disabled || busy} onClick={() => { if (active(scope) && !disabledRef.current && flight.current?.scope !== scope) setReload(current => current + 1); }}>Retry</button></div>}
    {selectionError?.scope === scope && <p role="alert" className="mobile-upload-portal-error">{selectionError.message}</p>}
    {creator.scope === scope && creator.open && owned && <NewCategoryDialog itemName="portal" initialLabel={creator.label} initialIconName={creator.iconName} error={creator.error} isSaving={busy || disabled}
      onDraftChange={(label, iconName) => { if (active(scope) && !disabledRef.current && flight.current?.scope !== scope) setCreator({ scope, open: true, label, iconName, error: null }); }}
      onCancel={() => { if (active(scope) && !disabledRef.current && flight.current?.scope !== scope) setCreator(previous => ({ ...previous, open: false })); }}
      onCreate={(label, iconName) => { void create(label, iconName); }} />}
  </div>;
}
