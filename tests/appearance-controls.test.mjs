import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const exports = {};
vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/data/navButtonTokens.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports });
const { systemGrays, navAccents, resolveNavButtonTokens: resolve } = exports;

function luminance(hex) {
  const rgb = hex.slice(1).match(/../g).map((byte) => Number.parseInt(byte, 16) / 255);
  const linear = rgb.map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}
function contrast(a, b) {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

test('every saved gray keeps readable control labels through hover, press and selection', () => {
  for (const theme of ['light', 'dark']) {
    for (const gray of systemGrays) {
      for (const highContrast of [false, true]) {
        for (const opaque of [false, true]) {
          const tokens = resolve(theme, '#ff375f', highContrast, opaque, gray.id);
          assert.equal(tokens['--control-rest-surface'], gray[theme], 'the saved gray must remain available');
          for (const [surface, ink] of [
            ['--control-rest-surface', '--control-text'],
            ['--control-hover-surface', '--control-hover-text'],
            ['--control-pressed-surface', '--control-pressed-text'],
            ['--control-selected-surface', '--control-selected-text'],
          ]) {
            assert.ok(contrast(tokens[surface], tokens[ink]) >= 4.5,
              `${theme}/${gray.id}/${highContrast}: ${surface} needs readable ink`);
          }
          assert.equal(tokens['--nav-button-focus-ring'], 'var(--focus-ring)');
        }
      }
    }
  }
});

test('neutral hover follows a neighboring gray across the light/dark boundary', () => {
  const tokens = resolve('dark', '#007aff', false, false, 'gray2');
  assert.equal(tokens['--control-hover-surface'], '#8E8E93');
  assert.notEqual(tokens['--control-text'], tokens['--control-hover-text']);
  assert.equal(tokens['--nav-button-text-selected'], 'var(--accent-text)');
});

test('selected controls retain their chosen neutral gray on any host canvas', () => {
  for (const theme of ['light', 'dark']) for (const gray of systemGrays) {
    for (const highContrast of [false, true]) for (const opaque of [false, true]) {
      let selectedSurface;
      for (const accent of navAccents.map(value => value[theme])) {
        const tokens = resolve(theme, accent, highContrast, opaque, gray.id);
        const surface = tokens['--control-selected-surface'];
        assert.match(surface, /^#[\da-f]{6}$/i, 'Selection must not disappear by compositing a translucent white overlay onto a white canvas.');
        assert.notEqual(surface.toLowerCase(), gray[theme].toLowerCase(), 'Selection must remain distinct from its resting gray.');
        selectedSurface ??= surface;
        assert.equal(surface, selectedSurface, 'The accent colors the ink, not the neutral selection surface.');
        for (const backdrop of ['#FFFFFF', '#000000', gray[theme]]) {
          assert.equal(composite(surface, backdrop), surface, 'Selection must not depend on its parent surface.');
          assert.ok(contrast(composite(surface, backdrop), tokens['--control-selected-text']) >= 4.5,
            `${theme}/${gray.id}/${accent}: selected labels must remain readable`);
        }
      }
    }
  }
  const lightGray = resolve('light', '#FF375F', false, false, 'gray');
  assert.equal(lightGray['--control-selected-surface'], '#808084');
  assert.equal(resolve('dark', '#FF375F', false, false, 'gray6')['--control-selected-surface'], '#333335');
  assert.equal(lightGray['--nav-button-background-selected'], 'rgba(255,255,255,0.14)', 'Legacy navigation tokens are unchanged.');
  assert.equal(lightGray['--nav-button-text-selected'], 'var(--accent-text)');
  assert.equal(lightGray['--nav-button-icon-selected'], 'var(--accent-text)');
});

function composite(color, backdrop) {
  if (color.startsWith('#')) return color;
  const parts = color.match(/^rgba\((.+)\)$/)?.[1].split(',').map(Number);
  assert.equal(parts?.length, 4, `Unexpected material: ${color}`);
  const rgb = backdrop.slice(1).match(/../g).map((byte) => Number.parseInt(byte, 16));
  return `#${rgb.map((channel, index) => Math.round(channel * (1 - parts[3]) + parts[index] * parts[3]).toString(16).padStart(2, '0')).join('')}`;
}

test('navigation state ink stays readable through every gray over both material extremes', () => {
  for (const theme of ['light', 'dark']) for (const gray of systemGrays) {
    for (const highContrast of [false, true]) for (const opaque of [false, true]) {
      const tokens = resolve(theme, '#ff375f', highContrast, opaque, gray.id);
      assert.equal(tokens['--navigation-foreground'], tokens['--control-text']);
      for (const [surface, ink] of [
        ['--navigation-surface', '--navigation-foreground'],
        ['--navigation-hover-surface', '--navigation-hover-foreground'],
        ['--navigation-pressed-surface', '--navigation-pressed-foreground'],
        ['--navigation-selected-surface', '--navigation-selected-foreground'],
      ]) for (const backdrop of ['#000000', '#FFFFFF']) {
        assert.ok(contrast(composite(tokens[surface], backdrop), tokens[ink]) >= 4.5,
          `${theme}/${gray.id}/${highContrast}/${opaque}: ${surface} on ${backdrop}`);
      }
      const material = tokens['--navigation-surface'];
      if (opaque) {
        assert.equal(material, gray[theme]);
        assert.equal(tokens['--navigation-blur'], 'none');
        for (const key of ['--navigation-hover-surface', '--navigation-pressed-surface', '--navigation-selected-surface']) assert.match(tokens[key], /^#[\da-f]{6}$/i);
      } else {
        assert.match(material, /, 0\.92\)$/);
        assert.equal(tokens['--navigation-blur'], 'blur(22px) saturate(140%)');
      }
      assert.equal(tokens['--navigation-border'], tokens['--control-border']);
      assert.match(tokens['--navigation-shadow'], /^0 4px 16px .*inset 0 0 0 1px /);
    }
  }
});

test('every accent is contrast-corrected on the actual navigation gray and selected fill', () => {
  for (const theme of ['light', 'dark']) for (const gray of systemGrays) {
    for (const highContrast of [false, true]) for (const opaque of [false, true]) {
      const accents = [...navAccents.map((value) => value[theme]), '#000000', '#FFFFFF', '#000', '#fff', 'rgb(255, 255, 0)', 'invalid-color'];
      let selectedSurface;
      for (const accent of accents) {
        const tokens = resolve(theme, accent, highContrast, opaque, gray.id);
        selectedSurface ??= tokens['--navigation-selected-surface'];
        assert.equal(tokens['--navigation-selected-surface'], selectedSurface, 'selection remains neutral for every accent');
        const ink = tokens['--navigation-selected-foreground'];
        for (const surface of [tokens['--navigation-selected-surface'], ...['#000000', '#FFFFFF'].map((background) => composite(tokens['--navigation-surface'], background))]) {
          assert.ok(contrast(ink, surface) >= 4.5, `${theme}/${gray.id}/${accent}: accent ${ink} on ${surface}`);
        }
        assert.equal(tokens['--navigation-focus-ring'], ink);
      }
    }
  }
});

test('selected navigation uses the visibly raised/deepened neutral project capsule fill', () => {
  for (const theme of ['light', 'dark']) for (const gray of systemGrays) {
    const tokens = resolve(theme, '#FF375F', false, false, gray.id);
    const target = theme === 'dark' ? 255 : 0;
    const expected = `#${gray[theme].slice(1).match(/../g).map((byte) => {
      const channel = Number.parseInt(byte, 16);
      return Math.round(channel + (target - channel) * .1).toString(16).padStart(2, '0');
    }).join('').toUpperCase()}`;
    assert.equal(tokens['--navigation-selected-surface'], expected);
    assert.notEqual(expected, gray[theme]);
  }
  assert.equal(resolve('dark', '#FF375F', false, false, 'gray6')['--navigation-selected-surface'], '#333335');
});

test('navigation defaults preserve legacy tokens and resting controls while selected controls stay readable', () => {
  for (const theme of ['light', 'dark']) for (const highContrast of [false, true]) for (const opaque of [false, true]) {
    const tokens = resolve(theme, '#007AFF', highContrast, opaque);
    assert.match(tokens['--control-selected-surface'], /^#[\da-f]{6}$/i);
    assert.ok(contrast(tokens['--control-selected-surface'], tokens['--control-selected-text']) >= 4.5);
    assert.equal(tokens['--nav-button-text-selected'], 'var(--accent-text)');
    assert.equal(tokens['--nav-button-focus-ring'], 'var(--focus-ring)');
    assert.equal(tokens['--control-rest-surface'], theme === 'dark' ? opaque ? '#1B1C1C' : 'rgba(27,28,28,0.85)' : opaque ? '#F3F3F6' : 'rgba(24,24,27,0.035)');
    for (const background of ['#000000', '#FFFFFF']) assert.ok(contrast(tokens['--navigation-foreground'], composite(tokens['--navigation-surface'], background)) >= 4.5);
    assert.equal(tokens['--navigation-blur'], opaque ? 'none' : 'blur(22px) saturate(140%)');
  }
});

test('High Contrast strengthens navigation ink and edges without changing the transparency choice', () => {
  for (const theme of ['light', 'dark']) for (const gray of [undefined, ...systemGrays.map(value => value.id)]) {
    for (const reduced of [false, true]) {
      const ordinary = resolve(theme, '#007AFF', false, reduced, gray);
      const highContrast = resolve(theme, '#007AFF', true, reduced, gray);
      for (const key of ['--navigation-surface', '--navigation-hover-surface', '--navigation-pressed-surface', '--navigation-selected-surface', '--navigation-blur']) {
        assert.equal(highContrast[key], ordinary[key], `${theme}/${gray}/${reduced}: contrast must not change ${key}`);
      }
      for (const backdrop of ['#000000', '#FFFFFF']) {
        const surface = composite(highContrast['--navigation-surface'], backdrop);
        assert.ok(contrast(highContrast['--navigation-foreground'], surface) >= contrast(ordinary['--navigation-foreground'], surface),
          `${theme}/${gray}/${reduced}: contrast must retain or improve foreground legibility`);
        assert.ok(contrast(composite(highContrast['--navigation-border'], surface), surface)
          >= contrast(composite(ordinary['--navigation-border'], surface), surface),
        `${theme}/${gray}/${reduced}: contrast must strengthen the edge rather than flatten its material`);
      }
      if (!reduced) {
        assert.match(highContrast['--navigation-surface'], /, 0\.92\)$/);
        assert.notEqual(highContrast['--navigation-blur'], 'none');
      } else {
        assert.equal(highContrast['--navigation-blur'], 'none');
        assert.match(highContrast['--navigation-surface'], /^#[\da-f]{6}$/i);
      }
    }
  }
});

test('WEB grey hover stays visible, neutral and readable without changing resting ink', () => {
  const rgb = hex => hex.slice(1).match(/../g).map(value => Number.parseInt(value, 16));
  const names = ['--web-navigation-hover-surface', '--web-navigation-hover-foreground', '--web-control-hover-surface', '--web-control-hover-foreground'];
  for (const theme of ['light', 'dark']) for (const gray of [undefined, ...systemGrays.map(value => value.id)]) {
    for (const highContrast of [false, true]) for (const opaque of [false, true]) {
      let expected;
      for (const accent of navAccents.map(value => value[theme])) {
        const tokens = resolve(theme, accent, highContrast, opaque, gray);
        const rest = composite(tokens['--control-rest-surface'], theme === 'dark' ? '#000000' : '#FFFFFF');
        const fill = tokens['--web-control-hover-surface'];
        const before = rgb(rest), after = rgb(fill);
        assert.ok(Math.max(...after.map((value, index) => Math.abs(value - before[index]))) >= 8,
          `${theme}/${gray}/${highContrast}/${opaque}: grey hover must differ from its resting material`);
        assert.ok(Math.max(...after) - Math.min(...after) <= 5, 'Hover is a neutral system gray, independent of the accent');
        assert.equal(tokens['--web-control-hover-foreground'], tokens['--control-text']);
        assert.equal(tokens['--web-navigation-hover-foreground'], tokens['--navigation-foreground']);
        assert.ok(contrast(fill, tokens['--web-control-hover-foreground']) >= 4.5);
        for (const backdrop of ['#000000', '#FFFFFF']) {
          assert.ok(contrast(composite(tokens['--web-navigation-hover-surface'], backdrop), tokens['--web-navigation-hover-foreground']) >= 4.5,
            `${theme}/${gray}/${highContrast}/${opaque}: resting ink must read on either hover-material backdrop`);
        }
        if (opaque) assert.equal(tokens['--web-navigation-hover-surface'], fill);
        else assert.match(tokens['--web-navigation-hover-surface'], /, 0\.92\)$/);
        const values = names.map(name => tokens[name]);
        expected ??= values;
        assert.deepEqual(values, expected, 'Changing accent never recolors WEB hover');
      }
    }
  }
  assert.equal(resolve('dark', '#FF375F', false, false, 'gray2')['--web-control-hover-surface'], '#515154', 'Mid-gray with light ink deepens before translucent hover can lower its contrast');
  assert.equal(resolve('light', '#FF375F', false, false, 'gray')['--web-control-hover-surface'], '#A2A2A6', 'An identical base gray lifts toward white to preserve its dark resting ink');
});

test('WEB hover tokens preserve every prior token and remain outside MOBILE/shared consumption', () => {
  const snapshot = [];
  for (const theme of ['light', 'dark']) for (const gray of [undefined, ...systemGrays.map(value => value.id)]) {
    for (const highContrast of [false, true]) for (const opaque of [false, true]) for (const accent of navAccents.map(value => value[theme])) {
      const tokens = Object.fromEntries(Object.entries(resolve(theme, accent, highContrast, opaque, gray)).filter(([name]) => !name.startsWith('--web-')));
      snapshot.push({ theme, gray: gray ?? null, highContrast, opaque, accent, tokens });
    }
  }
  assert.equal(snapshot.length, 672);
  // Captured before adding WEB-only tokens, from source95aff7a5's resolver.
  assert.equal(createHash('sha256').update(JSON.stringify(snapshot)).digest('hex'), '21262774bf60fbd6a8539a25b301f17729d19cda36581b5c7099b0ef7c849291');
  for (const path of ['src/presentation/mobile/mobile.css', 'src/presentation/navigation.css', 'src/presentation/controls.css']) {
    const css = readFileSync(new URL('../' + path, import.meta.url), 'utf8');
    assert.doesNotMatch(css, /--web-(?:navigation|control)-hover-/, `${path} must retain its existing hover tokens`);
  }
});

const nodes = tree => React.isValidElement(tree) ? [tree, ...React.Children.toArray(tree.props.children).flatMap(nodes)] : [];
const text = tree => React.isValidElement(tree) ? React.Children.toArray(tree.props.children).map(text).join('') : typeof tree === 'string' || typeof tree === 'number' ? String(tree) : '';

function appearanceControls({ presentation = 'web', sharedReadOnly = false, panel = 'system-grey' } = {}) {
  const changes = [];
  const react = { ...React, useState: initial => [initial, () => {}], useId: () => 'appearance-switch' };
  const handleRadioGroupKeyDown = () => {};
  const { NavigationButtonsPanel } = sourceModule('src/components/settings/NavigationButtonsPanel.tsx', {
    react,
    'framer-motion': { useReducedMotion: () => false },
    'lucide-react': { CheckIcon: 'check', ChevronRightIcon: 'right', RotateCcwIcon: 'reset' },
    '../../utils/radioGroupKeyboard': { handleRadioGroupKeyDown },
    '../../data/navButtonTokens': sourceModule('src/data/navButtonTokens.ts'),
    '../../utils/appearancePreferences': sourceModule('src/utils/appearancePreferences.ts'),
    '../../presentation/usePresentation': { usePresentation: () => presentation },
    '../ui/InterfaceIcon': { InterfaceIcon: () => null },
    '../ui/AppearanceSwitch': { AppearanceSwitch: 'appearance-switch' },
    '../ui/ResizablePanelHandle': { resetResizablePanelLayout() {} },
  });
  const params = new URLSearchParams({ section: 'appearance', panel });
  const { ControlCenterPage } = sourceModule('src/components/ControlCenterPage.tsx', {
    react,
    'lucide-react': { ArrowLeftIcon: 'back', ChevronRightIcon: 'right' },
    'react-router-dom': {
      useLocation: () => ({ pathname: '/settings', search: '?' + params, state: null }),
      useNavigate: () => () => {},
      useSearchParams: () => [params, () => {}],
    },
    './settings/settingsSections': sourceModule('src/components/settings/settingsSections.ts'),
    './settings/NavigationButtonsPanel': { NavigationButtonsPanel },
    './auth/ProfessionalEntry': { ProfessionalEntry: 'professional-entry' },
    './ui/InterfaceIcon': { InterfaceIcon: () => null },
    './ui/Button': { Button: 'button' },
    '../contexts/AuthContext': { useAuth: () => ({ isAuthenticated: false }) },
    '../app/useAppRoute': { useRouteNavigator: () => ({}) },
    '../app/routes': { buildPath: name => name === 'home' ? '/' : '/' + name },
    '../features/auth/AccountSecurityPage': { AccountSecurityPage: 'security-page' },
    '../features/auth/DeleteAccountDialog': { DeleteAccountDialog: 'delete-dialog' },
    '../features/citations/publicOrigin': { PUBLIC_ORIGIN: 'https://portalink.test' },
    '../presentation/usePresentation': { usePresentation: () => presentation },
    '../features/install/MobileHomeScreenInstall': { MobileHomeScreenInstall: 'install-guidance' },
    './settings/settings-page.css': {},
  });
  const props = {
    theme: 'light', appearanceMode: 'auto', systemGray: 'gray3', accentColor: '#FF2D55',
    highContrast: false, reduceTranslucency: false, sharedReadOnly,
    onSystemGrayChange(value) { changes.push(['gray', value]); props.systemGray = value; },
    onAccentColorChange(value) { changes.push(['accent', value]); props.accentColor = value; },
    onAppearanceModeChange() {}, onHighContrastChange() {}, onReduceTranslucencyChange() {}, onBack() {}, onOpenProfile() {},
  };
  function expand(tree) {
    if (!React.isValidElement(tree)) return tree;
    if (tree.type === NavigationButtonsPanel || ['SettingsSection', 'AppearanceNavigationSection', 'SettingsGroup'].includes(tree.type.name)) return expand(tree.type(tree.props));
    return React.cloneElement(tree, {}, ...React.Children.toArray(tree.props.children).map(expand));
  }
  return {
    changes, props, handleRadioGroupKeyDown,
    render() { return expand(ControlCenterPage(props)); },
    renderDefaultPanel() { return expand(NavigationButtonsPanel({ ...props, inline: presentation === 'web', selectedSection: panel })); },
    panelProps() { return nodes(ControlCenterPage(props)).find(node => node.type === NavigationButtonsPanel).props; },
  };
}

const radioGroup = (tree, label) => nodes(tree).find(node => node.props.role === 'radiogroup' && node.props['aria-label'] === label);
const radios = group => nodes(group).filter(node => node.props.role === 'radio');

test('shared WEB numbered grey choices omit tooltips while retaining labels, selection and actions', () => {
  const h = appearanceControls({ sharedReadOnly: true });
  assert.equal(h.panelProps().showTextTooltips, false);
  const group = radioGroup(h.render(), 'Interface control system grey');
  assert.equal(group.props.onKeyDown, h.handleRadioGroupKeyDown);
  const choices = radios(group);
  assert.equal(choices.length, systemGrays.length);
  choices.forEach((choice, index) => {
    assert.equal(choice.props.title, undefined);
    assert.equal(choice.props['aria-label'], systemGrays[index].label);
    assert.equal(text(choice), String(index + 1));
    assert.equal(choice.props['aria-checked'], systemGrays[index].id === 'gray3');
    assert.equal(choice.props.tabIndex, systemGrays[index].id === 'gray3' ? 0 : -1);
  });
  assert.deepEqual(h.changes, [], 'Opening appearance must not save a choice.');
  choices[4].props.onClick();
  assert.deepEqual(h.changes, [['gray', 'gray5']]);
  const selected = radios(radioGroup(h.render(), 'Interface control system grey')).find(choice => choice.props['aria-checked']);
  assert.equal(selected.props['aria-label'], 'System Gray 5');
  assert.equal(selected.props.tabIndex, 0);
  assert.equal(selected.props.title, undefined);
});

test('main WEB and both MOBILE appearance callers keep numbered grey tooltips', () => {
  for (const [presentation, sharedReadOnly] of [['web', false], ['mobile', false], ['mobile', true]]) {
    const h = appearanceControls({ presentation, sharedReadOnly });
    assert.equal(h.panelProps().showTextTooltips, true);
    const choices = radios(radioGroup(h.render(), 'Interface control system grey'));
    assert.equal(choices.length, systemGrays.length);
    choices.forEach((choice, index) => {
      assert.equal(choice.props.title, systemGrays[index].label);
      assert.equal(choice.props['aria-label'], systemGrays[index].label);
      assert.equal(text(choice), String(index + 1));
    });
    choices[0].props.onClick();
    assert.deepEqual(h.changes, [['gray', 'gray']]);
  }
});

test('appearance panel defaults preserve numbered grey tooltips for ordinary callers', () => {
  for (const presentation of ['web', 'mobile']) for (const sharedReadOnly of [false, true]) {
    const h = appearanceControls({ presentation, sharedReadOnly });
    const choices = radios(radioGroup(h.renderDefaultPanel(), 'Interface control system grey'));
    assert.equal(choices.length, systemGrays.length);
    choices.forEach(choice => assert.equal(choice.props.title, choice.props['aria-label']));
  }
});

test('shared WEB icon-only accent swatches retain tooltips and colour selection', () => {
  const h = appearanceControls({ sharedReadOnly: true, panel: 'appearance' });
  assert.equal(h.panelProps().showTextTooltips, false);
  const group = radioGroup(h.render(), 'Accent color');
  assert.equal(group.props.onKeyDown, h.handleRadioGroupKeyDown);
  const choices = radios(group);
  assert.equal(choices.length, navAccents.length);
  choices.forEach((choice, index) => {
    assert.equal(choice.props.title, navAccents[index].label);
    assert.equal(choice.props['aria-label'], navAccents[index].label);
    assert.equal(text(choice), '');
  });
  assert.deepEqual(h.changes, []);
  choices[0].props.onClick();
  assert.deepEqual(h.changes, [['accent', navAccents[0].light]]);
  const selected = radios(radioGroup(h.render(), 'Accent color')).find(choice => choice.props['aria-checked']);
  assert.equal(selected.props['aria-label'], navAccents[0].label);
  assert.equal(selected.props.title, navAccents[0].label);
  assert.equal(selected.props.tabIndex, 0);
});
