import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import React from 'react';
import postcss from 'postcss';
import { sourceModule } from './helpers/source-module.mjs';

const nodes = value => React.isValidElement(value) ? [value, ...React.Children.toArray(value.type?.name === 'ProjectAboutContent' ? value.type(value.props) : value.props.children).flatMap(nodes)] : [];
const text = value => React.isValidElement(value) ? React.Children.toArray(value.props.children).map(text).join('')
  : typeof value === 'string' || typeof value === 'number' ? String(value) : '';
const row = (id, top) => ({ dataset: { commentId: id }, getBoundingClientRect: () => ({ top }) });

/** Real controller and component, with child layout effects preceding their parent. */
function fixture({ scrollPaddingTop = '0px', legacy = false } = {}) {
  const owners = { controller: { slots: [], effects: [] }, panel: { slots: [], effects: [] } };
  const profileReads = [], intents = [], gates = [], scrolls = [], focuses = [];
  let owner, cursor = 0, dirty = false, active = true, tree, state, rows = [];
  let viewer = { name: 'Canonical viewer', avatar: '/viewer.png' };
  const outer = { scrollTop: 815 };
  const auth = { isAuthenticated: true, viewerProfileId: 'viewer', user: { id: 'account', displayName: 'Account name' },
    requestAuthenticatedDestination: value => gates.push(value) };
  const same = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
  const react = { ...React,
    useState(initial) {
      const current = owner, i = cursor++;
      current.slots[i] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [current.slots[i].value, update => {
        const next = typeof update === 'function' ? update(current.slots[i].value) : update;
        if (!Object.is(next, current.slots[i].value)) { current.slots[i].value = next; dirty = true; }
      }];
    },
    useRef(initial) { const i = cursor++; return owner.slots[i] ??= { current: initial }; },
    useId() { const i = cursor++; return (owner.slots[i] ??= { value: `details-id-${i}` }).value; },
    useCallback(callback, deps) {
      const i = cursor++; if (!same(owner.slots[i]?.deps, deps)) owner.slots[i] = { deps, callback };
      return owner.slots[i].callback;
    },
    useLayoutEffect(callback, deps) {
      const current = owner, i = cursor++, previous = current.slots[i];
      if (!same(previous?.deps, deps)) {
        current.slots[i] = { deps };
        current.effects.push(() => { previous?.cleanup?.(); current.slots[i].cleanup = callback(); });
      }
    },
  };
  const scroller = zone => ({ scrollTop: 0, getBoundingClientRect: () => ({ top: 100 }),
    scrollTo(options) { scrolls.push({ zone, ...options }); this.scrollTop = options.top; },
    querySelectorAll(selector) { assert.equal(selector, '[data-comment-id]'); return rows; },
    scrollIntoView() { assert.fail('Details must never scroll the document or surrounding reader'); },
  });
  let about = scroller('about'), conversation = scroller('comments');
  const buttons = { about: { focus: options => focuses.push({ tab: 'about', options }) },
    comments: { focus: options => focuses.push({ tab: 'comments', options }) } };
  const layout = sourceModule('src/components/media/projectDetailsLayout.ts', {}, { getComputedStyle: () => ({ scrollPaddingTop }) });
  const aboutContent = sourceModule('src/components/media/ProjectAboutContent.tsx', { react: React,
    '../text/FormattedText': { FormattedText: 'formatted-text' }, './projectDetailsLayout': layout });
  const imports = { react,
    'lucide-react': { InfoIcon: 'info-icon', MessageCircleIcon: 'comments-icon' },
    '../../contexts/AuthContext': { useAuth: () => auth },
    '../../contexts/ProfileDataContext': { useProfileQuery(id, scope) { profileReads.push([id, scope]); return { profile: id ? viewer : undefined }; } },
    '../../features/auth/interactionIntent': { interactionIntent(label) { const value = { path: '/p/creator/c/portal/project?media=image&page=2', label }; intents.push(value); return value; } },
    '../../features/engagement/EngagementBar': { EngagementFeedback: 'engagement-feedback' },
    '../comments/ProjectDetailsComments': { ProjectDetailsThread: 'details-thread', ProjectDetailsComposer: 'details-composer' },
    '../comments/ProjectCommentsConversation': { ProjectCommentsConversation: 'details-conversation' },
    '../text/FormattedText': { FormattedText: 'formatted-text' }, '../ui/InterfaceIcon': { InterfaceIcon: 'icon' },
    './projectDetailsLayout': layout, './project-details-content.css': {}, './project-details-tabs.css': {},
    './ProjectAboutContent': aboutContent,
  };
  const { useProjectDetailsTabs } = sourceModule('src/components/media/useProjectDetailsTabs.ts', { react });
  const Component = legacy ? sourceModule('src/components/media/ProjectDetailsContent.tsx', imports).ProjectDetailsContent
    : sourceModule('src/components/media/ProjectDetailsTabs.tsx', imports).ProjectDetailsTabs;
  const comments = { phase: 'ready', totalCount: 0, threads: [], lastPosted: null, canWrite: true,
    composer: { body: 'Unsubmitted project draft', isSubmitting: false }, replyingToId: 'parent',
    replyComposer: { body: 'Unsubmitted reply draft', isSubmitting: true } };
  const props = { id: 'details', projectId: 'project-a', projectTitle: 'Complete project title', projectSummary: 'Project description',
    pageCount: null, publishedAt: undefined, credits: [], comments, commentCount: null, showComments: !legacy };
  const attach = () => {
    for (const node of nodes(tree)) {
      if (node.props['data-project-details-scroll'] === 'about' || legacy && node.props['data-project-details-scroll'] === '') node.ref.current = about;
      if (node.props['data-project-details-scroll'] === 'comments') node.ref.current = conversation;
      if (node.props.role === 'tab') node.ref.current = text(node).startsWith('About') ? buttons.about : buttons.comments;
    }
  };
  const render = (changes = {}) => {
    Object.assign(props, changes);
    for (let pass = 0; pass < 12; pass++) {
      dirty = false;
      owner = owners.controller; cursor = 0; state = useProjectDetailsTabs(props.projectId, active);
      owner = owners.panel; cursor = 0; tree = Component({ ...props, state }); attach();
      owners.panel.effects.splice(0).forEach(callback => callback());
      owners.controller.effects.splice(0).forEach(callback => callback());
      if (!dirty) return tree;
    }
    assert.fail('Details tabs must settle');
  };
  const tab = name => nodes(tree).find(node => node.props.role === 'tab' && text(node).startsWith(name === 'about' ? 'About' : 'Comments'));
  return { auth, outer, profileReads, intents, gates, scrolls, focuses, render,
    get tree() { return tree; }, get state() { return state; }, get comments() { return props.comments; },
    get about() { return about; }, get conversation() { return conversation; }, tab,
    panel(name) { return nodes(tree).find(node => node.props.id === `${props.id}-${name}-panel`); },
    select(name) { tab(name).props.onClick(); return render(); },
    key(name, key, modifiers = {}) {
      const event = { key, preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }, ...modifiers };
      tab(name).props.onKeyDown(event); render(); return event;
    },
    scroll(name, top) { const container = name === 'about' ? about : conversation; container.scrollTop = top;
      nodes(tree).find(node => node.props['data-project-details-scroll'] === name).props.onScroll({ currentTarget: container }); },
    setRows(next) { rows = next; }, setViewer(next) { viewer = next; },
    setActive(value) { active = value; return render(); },
    remountPanel() { owners.panel.slots.forEach(slot => slot?.cleanup?.()); owners.panel.slots.length = 0; about = scroller('about'); conversation = scroller('comments'); return render(); },
  };
}

test('About contains only real metadata and the full description, without a repeated project heading or comment-count link', () => {
  const h = fixture();
  const description = 'A full paragraph with a very long URL https://example.com/' + 'path'.repeat(100) + '\n\n' + 'Complete original prose. '.repeat(400);
  h.render({ projectSummary: description, pageCount: 81, publishedAt: '2026-10-15T12:00:00Z', contentTypefaceStack: 'Creator typeface' });
  const about = h.panel('about'), all = nodes(about), month = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(new Date('2026-10-15T12:00:00Z'));
  assert.equal(h.state.tab, 'about'); assert.equal(about.props.hidden, false); assert.equal(h.panel('comments').props.hidden, true);
  assert.equal(all.find(node => node.props.className === 'project-details-about-metadata').props.children, `81 pages, ${month}`);
  const formatted = all.find(node => node.type === 'formatted-text'); assert.equal(formatted.props.text, description); assert.equal(formatted.props.style.fontFamily, 'Creator typeface');
  assert.equal(all.some(node => ['h2', 'h3', 'a', 'details-thread', 'details-composer'].includes(node.type)), false);
  h.render({ projectSummary: '', pageCount: null, publishedAt: undefined });
  assert.equal(nodes(h.panel('about')).some(node => node.type === 'formatted-text' || node.props.className === 'project-details-about-metadata'), false);
  assert.equal(/no description|unknown|0 pages/i.test(text(h.panel('about'))), false);
});

test('credits and existing owner/audio slots stay below the description in About', () => {
  const h = fixture(), footer = React.createElement('div', { 'data-owner-audio-slot': '' }, 'Existing owner actions and audio details');
  h.render({ credits: [{ label: 'Photography', value: 'Creator name' }], afterAbout: footer });
  const all = nodes(h.panel('about'));
  assert.equal(all.find(node => node.type === 'dt').props.children, 'Photography'); assert.equal(all.find(node => node.type === 'dd').props.children, 'Creator name');
  assert.ok(all.findIndex(node => node.type === 'formatted-text') < all.findIndex(node => node.props.className === 'project-details-credits'));
  assert.ok(all.findIndex(node => node.props.className === 'project-details-credits') < all.findIndex(node => node.props['data-owner-audio-slot'] !== undefined));
  assert.equal(nodes(h.panel('comments')).some(node => node.props['data-owner-audio-slot'] !== undefined), false);
});

test('an empty owner description offers the exact dashed-box prompt and working Add a description action', () => {
  const h = fixture(), calls = [], footer = React.createElement('existing-owner-options', {}, 'Existing project options');
  const addDescription = () => calls.push('description-editor');
  h.render({ projectSummary: ' \n\t', pageCount: 81, onAddDescription: addDescription,
    credits: [{ label: 'Photography', value: 'Creator name' }], afterAbout: footer });
  const all = nodes(h.panel('about')), empty = all.find(node => node.props['data-project-description-empty'] !== undefined);
  assert.ok(empty); assert.equal(empty.props.className, 'project-details-empty-description');
  const copy = nodes(empty).find(node => node.type === 'p');
  assert.equal(text(copy), 'People see this first when they open your project.');
  const button = nodes(empty).find(node => node.type === 'button');
  assert.equal(text(button), 'Add a description'); assert.equal(button.props.type, 'button');
  assert.equal(button.props.onClick, addDescription); assert.equal(button.props.onKeyDown, undefined);
  button.props.onClick(); assert.deepEqual(calls, ['description-editor']);
  assert.ok(all.findIndex(node => node === empty) > all.findIndex(node => node.props.className === 'project-details-about-metadata'));
  assert.ok(all.findIndex(node => node === empty) < all.findIndex(node => node.props.className === 'project-details-credits'));
  assert.ok(all.find(node => node.type === 'existing-owner-options'));
  assert.equal(nodes(h.panel('comments')).some(node => node.props['data-project-description-empty'] !== undefined), false);
  assert.equal(nodes(h.tree).find(node => node.type === 'details-composer').props.comments, h.comments);
  h.render({ projectSummary: 'The complete existing description.' });
  assert.equal(nodes(h.tree).some(node => node.props['data-project-description-empty'] !== undefined), false);
  assert.equal(nodes(h.panel('about')).find(node => node.type === 'formatted-text').props.text, 'The complete existing description.');
});

test('visitors and unresolved owners have no empty-description edit affordance without an authorized callback', () => {
  const h = fixture();
  for (const description of ['', ' \n\t']) {
    h.render({ projectSummary: description });
    assert.equal(nodes(h.tree).some(node => node.props['data-project-description-empty'] !== undefined
      || node.props.className === 'project-details-add-description'), false);
    assert.equal(/People see this first|Add a description/.test(text(h.panel('about'))), false);
  }
});

test('exactly two linked tabs use roving focus, and zero/unknown comment counts remain hidden', () => {
  const h = fixture();
  for (const count of [null, 0, 1, 27]) {
    h.render({ commentCount: count });
    const tabs = nodes(h.tree).filter(node => node.props.role === 'tab'); assert.equal(tabs.length, 2);
    assert.equal(nodes(h.tree).find(node => node.props.role === 'tablist').props['aria-label'], 'Project details');
    for (const name of ['about', 'comments']) {
      const button = h.tab(name), panel = h.panel(name);
      assert.equal(button.props.type, 'button'); assert.equal(button.props['aria-controls'], panel.props.id);
      assert.equal(panel.props.role, 'tabpanel'); assert.equal(panel.props['aria-labelledby'], button.props.id);
      assert.equal(button.props.tabIndex, name === 'about' ? 0 : -1); assert.equal(button.props['aria-selected'], name === 'about');
    }
    assert.equal(nodes(h.tab('comments')).some(node => node.props.className === 'project-details-tab-count'), count > 0);
    if (count > 0) assert.equal(nodes(h.tab('comments')).find(node => node.props.className === 'project-details-tab-count').props.children, count);
  }
});

test('arrow/Home/End navigation selects and focuses its tab without scrolling the surrounding reader', () => {
  const h = fixture(); h.render();
  for (const [from, key, expected] of [['about', 'ArrowRight', 'comments'], ['comments', 'ArrowLeft', 'about'], ['about', 'End', 'comments'], ['comments', 'Home', 'about']]) {
    const event = h.key(from, key); assert.equal(event.prevented, true); assert.equal(event.stopped, true);
    assert.equal(h.state.tab, expected); assert.equal(h.focuses.at(-1).tab, expected); assert.equal(h.focuses.at(-1).options.preventScroll, true);
    assert.equal(h.tab(expected).props.tabIndex, 0); assert.equal(h.tab(expected === 'about' ? 'comments' : 'about').props.tabIndex, -1);
  }
  for (const modifiers of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) assert.equal(h.key('about', 'ArrowRight', modifiers).prevented, undefined);
  for (const key of ['Tab', 'Escape', 'ArrowDown', '+']) assert.equal(h.key('about', key).prevented, undefined);
  assert.equal(h.outer.scrollTop, 815); assert.equal(h.scrolls.length, 0);
});

test('tabs retain separate scroll positions, ignore hidden-panel scroll events and survive panel remount', () => {
  const h = fixture(); h.render(); h.scroll('about', 420); h.select('comments'); h.scroll('comments', 930);
  h.scroll('about', 1); assert.equal(h.state.positions.current.about, 420, 'Hidden content cannot overwrite its saved position');
  h.select('about'); assert.equal(h.about.scrollTop, 420);
  h.select('comments'); assert.equal(h.conversation.scrollTop, 930);
  h.remountPanel(); assert.equal(h.state.tab, 'comments'); assert.equal(h.conversation.scrollTop, 930); assert.equal(h.state.positions.current.about, 420);
});

test('a mounted retained screen restores About to its top after leaving, even when About was already selected', () => {
  for (const initiallySelected of ['about', 'comments']) {
    const h = fixture(); h.render(); h.scroll('about', 320); h.select('comments'); h.scroll('comments', 880); h.select(initiallySelected);
    h.setActive(false); h.setActive(true);
    assert.equal(h.state.tab, 'about'); assert.equal(h.about.scrollTop, 0);
    assert.equal(h.state.positions.current.about, 0); assert.equal(h.state.positions.current.comments, 0);
    h.render({ projectId: 'project-b' }); assert.equal(h.state.tab, 'about'); assert.equal(h.about.scrollTop, 0);
  }
});

test('Comments keeps the same canonical drafts, pending submission and composer across tab changes and panel reopen', () => {
  const h = fixture(); h.render(); const canonical = h.comments;
  const composer = () => nodes(h.tree).find(node => node.type === 'details-composer');
  const thread = () => nodes(h.tree).find(node => node.type === 'details-thread');
  const key = composer().key;
  assert.equal(composer().props.comments, canonical); assert.equal(thread().props.comments, canonical);
  h.select('comments'); h.select('about'); h.select('comments');
  assert.equal(composer().key, key); assert.equal(composer().props.comments, canonical);
  h.remountPanel(); assert.equal(composer().props.comments, canonical); assert.equal(thread().props.comments, canonical);
  assert.equal(canonical.composer.body, 'Unsubmitted project draft'); assert.equal(canonical.replyComposer.body, 'Unsubmitted reply draft'); assert.equal(canonical.replyComposer.isSubmitting, true);
});

test('a completed post scrolls only the active Comments container once, with a scoped polite announcement', () => {
  const h = fixture({ scrollPaddingTop: '64px' }); h.render(); h.scroll('about', 360);
  h.setRows([row('posted', 460)]); h.comments.lastPosted = { projectId: 'project-a', commentId: 'posted', sequence: 1 }; h.render();
  assert.equal(h.scrolls.length, 0); assert.equal(h.about.scrollTop, 360);
  h.select('comments');
  assert.equal(h.scrolls.length, 1); assert.equal(h.scrolls[0].zone, 'comments'); assert.equal(h.scrolls[0].top, 288); assert.equal(h.scrolls[0].behavior, 'auto');
  assert.equal(h.state.positions.current.comments, 288); assert.equal(h.outer.scrollTop, 815); assert.equal(h.about.scrollTop, 360);
  const live = nodes(h.panel('comments')).find(node => node.props.role === 'status');
  assert.equal(live.props['aria-live'], 'polite'); assert.equal(live.props['aria-atomic'], 'true'); assert.equal(text(live), 'Comment posted.');
  h.comments.threads = []; h.render(); h.select('about'); h.select('comments'); assert.equal(h.scrolls.length, 1);
  h.comments.lastPosted = { projectId: 'other-project', commentId: 'posted', sequence: 2 }; h.render();
  assert.equal(h.scrolls.length, 1); assert.equal(text(nodes(h.panel('comments')).find(node => node.props.role === 'status')), '');
});

test('posting waits for Comments readiness and the matching DOM row before scrolling', () => {
  const h = fixture(); h.render(); h.select('comments');
  h.comments.lastPosted = { projectId: 'project-a', commentId: 'new', sequence: 1 }; h.comments.phase = 'loading'; h.render();
  assert.equal(h.scrolls.length, 0); h.comments.phase = 'ready'; h.render(); assert.equal(h.scrolls.length, 0);
  h.setRows([row('new', 180)]); h.comments.threads = [{}]; h.render();
  assert.equal(h.scrolls.length, 1); assert.equal(h.scrolls[0].zone, 'comments');
});

test('reopening Comments retains a later reading position instead of replaying an already handled post', () => {
  const h = fixture(); h.render(); h.select('comments');
  h.setRows([row('posted', 460)]);
  h.comments.lastPosted = { projectId: 'project-a', commentId: 'posted', sequence: 1 }; h.render();
  assert.equal(h.scrolls.length, 1); assert.equal(h.conversation.scrollTop, 352);
  assert.equal(h.state.handledPost.current, 1);
  h.scroll('comments', 700); h.setRows([row('posted', -240)]);
  h.remountPanel();
  assert.equal(h.state.tab, 'comments'); assert.equal(h.conversation.scrollTop, 700);
  assert.equal(h.scrolls.length, 1, 'A completed post is handled once across panel mounts');
  assert.equal(h.state.handledPost.current, 1);
});

test('mobile Comments remains the supplied existing view and does not add a duplicate desktop composer/profile read', () => {
  const h = fixture(), mobile = React.createElement('existing-mobile-comments', { mobileSheet: true, comments: h.comments });
  h.render({ mobileComments: mobile }); h.select('comments');
  assert.equal(nodes(h.panel('comments')).find(node => node.type === 'existing-mobile-comments').props.comments, h.comments);
  assert.equal(nodes(h.tree).some(node => node.type === 'details-thread' || node.type === 'details-composer'), false);
  assert.ok(h.profileReads.every(([id]) => id === null));
});

test('private unified Comments forwards both canonical lifecycles and page navigation while keeping one shared composer', () => {
  const h = fixture();
  const pageComments = { phase: 'ready', items: [{ id: 'page-row', attachmentId: 'pdf', pageIndex: 2 }], totalCount: 1,
    error: null, hasMore: false, isLoadingMore: false, reload() {}, loadMore() {} };
  const opens = [], resolvePage = reference => ({ number: reference.pageIndex + 1, requestPage: reference.pageIndex + 1, source: null });
  const onOpenPage = reference => opens.push(reference), documentFor = () => null;
  h.render({ pageComments, resolvePage, onOpenPage, documentFor }); h.select('comments');
  const conversation = nodes(h.panel('comments')).find(node => node.type === 'details-conversation');
  assert.equal(conversation.props.projectId, 'project-a'); assert.equal(conversation.props.projectTitle, 'Complete project title');
  assert.equal(conversation.props.comments, h.comments); assert.equal(conversation.props.pages, pageComments);
  assert.equal(conversation.props.resolvePage, resolvePage); assert.equal(conversation.props.documentFor, documentFor);
  conversation.props.onOpenPage(pageComments.items[0]); assert.deepEqual(opens, [pageComments.items[0]]);
  assert.equal(nodes(h.panel('comments')).filter(node => node.type === 'details-composer').length, 1);
  assert.equal(nodes(h.tree).some(node => node.type === 'details-thread' || node.type === 'existing-mobile-comments'), false);
  const composer = nodes(h.panel('comments')).find(node => node.type === 'details-composer');
  assert.equal(composer.props.comments, h.comments); assert.equal(composer.props.unified, true);
  h.select('about'); h.select('comments');
  assert.equal(nodes(h.panel('comments')).find(node => node.type === 'details-conversation').props.pages, pageComments);
  assert.equal(h.comments.composer.body, 'Unsubmitted project draft'); assert.equal(h.comments.replyComposer.body, 'Unsubmitted reply draft');
});

test('viewer identity and sign-in use the existing canonical account/profile and current interaction intent', () => {
  const h = fixture(); h.render(); let composer = nodes(h.tree).find(node => node.type === 'details-composer');
  assert.equal(composer.props.viewer.name, 'Canonical viewer'); assert.equal(composer.props.viewer.avatar, '/viewer.png');
  h.auth.isAuthenticated = false; h.render(); composer = nodes(h.tree).find(node => node.type === 'details-composer');
  assert.equal(composer.props.viewer.name, 'Account name'); assert.equal(h.profileReads.at(-1)[0], null);
  composer.props.onSignIn(); assert.equal(h.gates[0].label, 'comment on this project'); assert.equal(h.gates[0].path, '/p/creator/c/portal/project?media=image&page=2');
});

test('the public legacy details component retains its original title/description presentation without tabs', () => {
  const h = fixture({ legacy: true }); h.render({ pageCount: 81 });
  assert.equal(nodes(h.tree).some(node => node.props.role === 'tab' || node.props.role === 'tablist' || node.props['data-project-details-tabs'] !== undefined), false);
  assert.equal(nodes(h.tree).find(node => node.type === 'h3').props.children, 'Complete project title');
  assert.equal(nodes(h.tree).find(node => node.type === 'formatted-text').props.text, 'Project description');
  assert.equal(nodes(h.tree).some(node => node.type === 'details-composer'), false);
});

test('the tab row retains the requested45px geometry, equal tracks, active underline and focus treatment', () => {
  const css = postcss.parse(readFileSync(new URL('../src/components/media/project-details-tabs.css', import.meta.url), 'utf8'));
  const declarations = selector => { const result = {}; css.walkRules(rule => { if (rule.selectors.includes(selector)) rule.walkDecls(item => { result[item.prop] = item.value; }); }); return result; };
  assert.equal(declarations('.project-details-tab-list').height, '45px');
  const tab = declarations('.project-details-tab-list > .project-details-tab'); assert.equal(tab.height, '45px'); assert.equal(tab.flex, '1 1 0');
  assert.equal(declarations(".project-details-tab[aria-selected='true']::after").height, '2px');
  assert.equal(declarations(".project-details-tab[aria-selected='true']::after").background, 'var(--system-pink)');
  assert.equal(declarations('.project-details-tab:focus-visible').outline, '2px solid var(--focus-ring)');
  assert.equal(declarations('.project-details-tab-panel[hidden]').display, 'none');
  const empty = declarations('[data-project-details-tabs] .project-details-empty-description');
  assert.equal(empty.border, '1px dashed var(--hairline-strong)'); assert.equal(empty.color, 'var(--text-secondary)');
  const add = declarations('[data-project-details-tabs] .project-details-add-description');
  assert.equal(add.color, 'var(--system-pink)'); assert.equal(add.background, 'transparent');
  assert.equal(add['min-height'], '32px');
  assert.equal(declarations('[data-project-details-tabs] .project-details-add-description:focus-visible').outline, '2px solid var(--focus-ring)');
});
