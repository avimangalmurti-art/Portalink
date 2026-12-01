import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import vm from 'node:vm';
import ts from 'typescript';
import { readFileSync } from 'node:fs';
import { sourceModule } from './helpers/source-module.mjs';
const { ProjectFeedCard } = sourceModule('src/components/home/ProjectFeedCard.tsx', {
  react: React, '../profile/ProjectPreviewCard': { ProjectPreviewCard: 'preview' },
});
test('Home own-project popup actions invoke the existing editor modes and deletion confirmation', () => {
  const calls = [];
  const management = { editor: { open: (...args) => calls.push(['edit', ...args]) }, deletion: { request: id => calls.push(['delete', id]) } };
  const view = { project: { id: 'project', categoryId: 'portal', title: 'Work' }, creator: { id: 'owner', name: 'Creator' } };
  const card = ProjectFeedCard({ view, management, onOpenProject() {}, onOpenCreator() {} });
  card.props.contextHandlers.edit();
  card.props.onEditDescription();
  card.props.contextHandlers.cover();
  card.props.contextHandlers.delete();
  assert.deepEqual(calls, [['edit', 'project'], ['edit', 'project', 'description'], ['edit', 'project', 'cover'], ['delete', 'project']]);
  const other = ProjectFeedCard({ view, onOpenProject() {}, onOpenCreator() {} });
  assert.equal(other.props.contextHandlers, undefined);
  assert.equal(other.props.onEditDescription, undefined);
});
test('Home supplies management only to authenticated owner cards', () => {
  const source = readFileSync(new URL('../src/components/home/HomeFeed.tsx', import.meta.url), 'utf8');
  const file = ts.createSourceFile('HomeFeed.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let expression;
  function visit(node) {
    if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(file) === 'ProjectFeedCard') {
      expression = node.attributes.properties.find(prop => prop.name?.getText(file) === 'management').initializer.expression.getText(file);
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  for (const [isAuthenticated, viewerProfileId, creatorId, expected] of [[true,'owner','owner',true],[true,'owner','other',false],[false,'owner','owner',false],[false,null,'other',false]]) {
    assert.equal(vm.runInNewContext(expression, { isAuthenticated, viewerProfileId, view: { creator: { id: creatorId } }, management: 'owner-management' }), expected ? 'owner-management' : undefined);
  }
});

test('Explore opts into shared low-density metadata while retaining creator, project and comments navigation', () => {
  const calls = [];
  const publishedAt = '2026-10-14T12:00:00.000Z';
  const view = { project: { id: 'project', categoryId: 'portal', title: 'Work', publishedAt }, creator: { id: 'creator', name: 'Creator', avatar: '/avatar.webp' } };
  const card = ProjectFeedCard({ view, onOpenProject: (id, location) => calls.push(['project', id, { ...location }]),
    onOpenCreator: id => calls.push(['creator', id]), onWarmCreator: id => calls.push(['warm', id]) });
  assert.equal(card.props.showMobileMetadata, true, 'Both Explore presentations receive the same metadata opt-in');
  assert.equal(card.props.metadataSecondary, 'creator', 'Explore uses creator attribution instead of the profile date');
  assert.equal(card.props.project, view.project); assert.equal(card.props.creator, view.creator);
  assert.equal(card.props.project.publishedAt, publishedAt);
  card.props.onWarmCreator(); card.props.onOpenCreator(); card.props.onOpen(); card.props.onOpenComments();
  assert.deepEqual(calls, [['warm', 'creator'], ['creator', 'creator'],
    ['project', 'project', { profileId: 'creator', categoryId: 'portal' }],
    ['project', 'project', { profileId: 'creator', categoryId: 'portal' }]]);
});

test('only desktop Home defers attached preview details, and the feed card forwards that choice', () => {
  const source = readFileSync(new URL('../src/components/home/HomeFeed.tsx', import.meta.url), 'utf8');
  const file = ts.createSourceFile('HomeFeed.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let expression;
  function visit(node) {
    if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(file) === 'ProjectFeedCard') {
      expression = node.attributes.properties.find(prop => prop.name?.getText(file) === 'deferDesktopDetails').initializer.expression.getText(file);
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  for (const isMobile of [false, true]) for (const locationId of [undefined, 'city']) {
    assert.equal(vm.runInNewContext(expression, { isMobile, locationId }), !isMobile && !locationId);
  }
  const view = { project: { id: 'project', categoryId: 'portal', title: 'Work' }, creator: { id: 'creator', name: 'Creator' } };
  const card = ProjectFeedCard({ view, deferDesktopDetails: true, onOpenProject() {}, onOpenCreator() {} });
  assert.equal(card.props.deferDesktopDetails, true);
});
