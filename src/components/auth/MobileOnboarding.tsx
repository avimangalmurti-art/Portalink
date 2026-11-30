import React from 'react';
import { ArrowRightIcon, CheckIcon } from 'lucide-react';
import type { AccountAppearanceProps } from './AccountWelcomeSurface';
import { findNavAccent, isLightSurface, navAccents, resolveNavButtonTokens, systemGrays } from '../../data/navButtonTokens';
import { handleRadioGroupKeyDown } from '../../utils/radioGroupKeyboard';
import { AppearanceSwitch } from '../ui/AppearanceSwitch';
import { Button } from '../ui/Button';
import { usePresentation } from '../../presentation/usePresentation';
import { DEFAULT_WEB_DARK_ACCENT_COLOR } from '../../utils/appearancePreferences';

export type MobileSignupStep = 'appearance' | 'account' | 'profile' | 'verification';

export function MobileOnboardingAppearance(props: AccountAppearanceProps & { children?: React.ReactNode; showPreview?: boolean; idPrefix?: string }) {
  const theme = props.theme ?? 'dark';
  const isWebDark = usePresentation() === 'web' && theme === 'dark';
  const accents = isWebDark ? navAccents.map(option => option.id === 'blue' ? { ...option, dark: DEFAULT_WEB_DARK_ACCENT_COLOR } : option) : navAccents;
  const selectedId = isWebDark && props.accentColor.toLowerCase() === DEFAULT_WEB_DARK_ACCENT_COLOR ? 'blue' : findNavAccent(props.accentColor).id;
  const prefix = props.idPrefix ?? 'onboarding';
  return <div className="mobile-onboarding-appearance">
    {/* Preview the same neutral material as navigation without making the form
        itself translucent over the page behind it. */}
    {props.showPreview !== false && <div className="mobile-onboarding-preview" role="group" aria-label="Appearance preview"
      style={resolveNavButtonTokens(theme, props.accentColor, props.highContrast, props.reduceTranslucency, props.systemGray ?? 'gray') as React.CSSProperties}>
      <p className="mobile-onboarding-brand">Portalink<br />Networks</p>
    </div>}
    {props.onSystemGrayChange && <fieldset><legend>System grey</legend>
      <div role="radiogroup" aria-label="System grey" onKeyDown={handleRadioGroupKeyDown} className="mobile-onboarding-swatches">
        {systemGrays.map(option => <button key={option.id} type="button" role="radio" aria-label={option.label} aria-checked={(props.systemGray ?? 'gray') === option.id} tabIndex={(props.systemGray ?? 'gray') === option.id ? 0 : -1} data-keep-color="" onClick={() => props.onSystemGrayChange?.(option.id)}>
          <span style={{ backgroundColor: option[theme] }}>{(props.systemGray ?? 'gray') === option.id && <CheckIcon size={18} aria-hidden="true" style={{ color: isLightSurface(option[theme]) ? '#1c1c1e' : '#fff' }} />}</span>
        </button>)}
      </div>
    </fieldset>}
    <fieldset><legend>Accent colour</legend>
      <div role="radiogroup" aria-label="Accent colour" onKeyDown={handleRadioGroupKeyDown} className="mobile-onboarding-swatches">
        {accents.map(option => <button key={option.id} type="button" role="radio" aria-label={option.label} aria-checked={selectedId === option.id} tabIndex={selectedId === option.id ? 0 : -1} data-keep-color="" onClick={() => props.onAccentColorChange(option[theme])}>
          <span style={{ backgroundColor: option[theme] }}>{selectedId === option.id && <CheckIcon size={18} aria-hidden="true" style={{ color: isLightSurface(option[theme]) ? '#1c1c1e' : '#fff' }} />}</span>
        </button>)}
      </div>
    </fieldset>
    <div className="mobile-onboarding-switch"><label htmlFor={`${prefix}-contrast`}>High contrast</label><AppearanceSwitch id={`${prefix}-contrast`} label="High contrast" isOn={props.highContrast} onToggle={() => props.onHighContrastChange(!props.highContrast)} /></div>
    <div className="mobile-onboarding-switch"><label htmlFor={`${prefix}-translucency`}>Reduce translucency</label><AppearanceSwitch id={`${prefix}-translucency`} label="Reduce translucency" isOn={props.reduceTranslucency} onToggle={() => props.onReduceTranslucencyChange(!props.reduceTranslucency)} /></div>
    {props.children}
  </div>;
}

export function MobileOnboardingAction({ children = 'Continue', busy = false, onClick }: { children?: React.ReactNode; busy?: boolean; onClick?: () => void }) {
  return <div className="mobile-onboarding-footer"><Button type={onClick ? 'button' : 'submit'} variant="primary" size="lg" fullWidth isLoading={busy} disabled={busy} onClick={onClick}>
    {children}{!busy && <ArrowRightIcon size={22} aria-hidden="true" />}
  </Button></div>;
}

export function MobileOnboardingWelcome({ onComplete, notice, isPrototype = false }: { onComplete: () => void; notice?: React.ReactNode; isPrototype?: boolean }) {
  return <div className="mobile-onboarding-welcome">
    <div className="mobile-onboarding-art"><img src="/og.png" alt="Hello World — Portalink" width={741} height={981} /></div>
    <p role="status" className={isPrototype ? 'text-sm text-[var(--text-secondary)]' : 'sr-only'}>{isPrototype ? 'Preview only. This profile lasts for this session.' : 'Your profile is saved and ready.'}</p>
    {notice}
    <MobileOnboardingAction onClick={onComplete}>Enter Portalink</MobileOnboardingAction>
  </div>;
}
