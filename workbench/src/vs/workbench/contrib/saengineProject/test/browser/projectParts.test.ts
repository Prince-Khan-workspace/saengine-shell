/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { PROJECT_PARTS } from '../../../../services/saengineProject/common/saengineProject.js';
import { editorPartId, isPartEditor, isSectionActive, nextOwnStep, partGroups, partSections, splitProjectPath, stateText } from '../../browser/projectParts.js';

suite('SAEngine - project parts', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('project paths keep their last folders and are home-relative', () => {
		const home = URI.file('/home/eng');
		const sep = URI.file('/a/b').fsPath.includes('\\') ? '\\' : '/';
		const join = (...segments: string[]) => segments.join(sep);
		assert.deepStrictEqual([
			splitProjectPath(URI.file('/home/eng/Documents/SAEngine Projects/Sample Frame'), home),
			splitProjectPath(URI.file('/home/eng/Sample Frame'), home),
			splitProjectPath(URI.file('/home/eng'), home),
			splitProjectPath(URI.file('/home/eng/Documents/SAEngine Projects/Sample Frame'), undefined),
		], [
			{ head: join('~', 'Documents', ''), tail: join('SAEngine Projects', 'Sample Frame') },
			{ head: '', tail: join('~', 'Sample Frame') },
			{ head: '', tail: '~' },
			{ head: join(URI.file('/home').fsPath, 'eng', 'Documents', ''), tail: join('SAEngine Projects', 'Sample Frame') },
		]);
	});

	test('a separate program lists and suggests only its own parts', () => {
		const soil = { id: 'soil', name: 'SAEngine Soil', parts: ['soil'], homePart: 'soil' };
		const statuses = PROJECT_PARTS.map(part => ({ part: part.id, state: 'defaults' as const, text: '' }));
		const done = statuses.map(s => s.part === 'soil' ? { ...s, state: 'done' as const } : s);
		const listed = (program: typeof soil | null) => partGroups(PROJECT_PARTS, program).flatMap(g => g.parts.map(p => `${p.number} ${p.part.id}`));
		assert.deepStrictEqual({
			soil: listed(soil),
			all: listed(null).length,
			next: nextOwnStep(statuses, soil)?.status.part,
			nextWhenDone: nextOwnStep(done, soil),
			nextOfAll: nextOwnStep(done, null)?.status.part,
		}, { soil: ['1 soil'], all: PROJECT_PARTS.length, next: 'soil', nextWhenDone: undefined, nextOfAll: 'settings' });
	});

	test('a part without its own text shows its state in lower case', () => {
		assert.deepStrictEqual([
			stateText({ part: 'bim', state: 'done', text: '' }),
			stateText({ part: 'fem', state: 'failed', text: '3 fail' }),
			stateText(undefined),
		], ['done', '3 fail', 'not started']);
	});

	test('a program lists the pages of its own parts only', () => {
		const soil = { id: 'soil', name: 'SAEngine Soil', parts: ['soil'], homePart: 'soil' };
		assert.deepStrictEqual({
			soil: partSections('soil', soil).length === partSections('soil', null).length,
			others: ['settings', 'floorPlan', 'fem'].map(part => partSections(part, soil).length),
		}, { soil: true, others: [0, 0, 0] });
	});

	test('the pages of 07 MEP and of the architecture stand in the program that has them', () => {
		const program = (id: string, parts: string[], homePart: string, mayEdit = {}) => ({ id, name: id, parts, homePart, mayEdit });
		const pages = (part: string, of: ReturnType<typeof program>) => partSections(part, of).map(e => e.id).join(' ');
		const hvac = program('hvac', [], 'mep', { mep: ['hvac', 'storyUses'] });
		assert.deepStrictEqual({
			hvac: [pages('mep', hvac), partGroups(PROJECT_PARTS, hvac).flatMap(g => g.parts.map(p => p.part.id))],
			coordination: pages('mep', program('coordination', ['mep'], 'mep')),
			floorPlan: pages('floorPlan', program('floorplan', ['floorPlan', 'structure'], 'floorPlan')),
			bim: pages('bim', program('bim', ['bim'], 'bim')),
		}, {
			hvac: ['hvac', ['mep']],
			coordination: 'coordination systems data results',
			floorPlan: 'grids plan members architecture',
			bim: '3d additions summary',
		});
	});

	test('the entries under a part: which one the active editor shows', () => {
		const entry = (part: string, id: string) => partSections(part, null).find(e => e.id === id)!;
		const editor = (typeId: string, editorId?: string) => ({ typeId, editorId });
		const floorPlan = editor('workbench.input.saengine.floorPlan', 'workbench.editor.saengine.floorPlan');
		const grids = editor('workbench.input.saengine.library', 'workbench.editor.saengine.grids');
		const charts = editor('workbench.input.saengine.femResults', 'workbench.editor.saengine.femResults');
		const member = editor('workbench.input.saengine.femMember', 'workbench.editor.saengine.femResults');
		const architecture = editor('workbench.input.saengine.architecture', 'workbench.editor.saengine.architecture');
		assert.deepStrictEqual({
			parts: ['settings', 'floorPlan', 'bim', 'mep', 'fem', 'soil'].map(part => partSections(part, null).map(e => e.id).join(' ')),
			// A section of the part's editor: Combinations and Analysis also stands for the analysis settings.
			seismic: isSectionActive(entry('settings', 'seismic'), editor('workbench.input.saengine.library'), 'seismic'),
			analysis: isSectionActive(entry('settings', 'combinations'), editor('workbench.input.saengine.library'), 'analysis'),
			wind: isSectionActive(entry('settings', 'wind'), editor('workbench.input.saengine.library'), 'seismic'),
			// The plan and the grids show the same file in different editors.
			plan: [isSectionActive(entry('floorPlan', 'plan'), floorPlan, undefined), isSectionActive(entry('floorPlan', 'plan'), grids, undefined)],
			grids: [isSectionActive(entry('floorPlan', 'grids'), grids, undefined), isSectionActive(entry('floorPlan', 'grids'), floorPlan, undefined)],
			// The charts have no file: they still belong to 8 FEM.
			charts: [isSectionActive(entry('fem', 'results'), charts, undefined), isPartEditor('fem', charts, null), isPartEditor('floorPlan', charts, null)],
			// A member's page belongs to Model and Analysis, where the member was picked.
			member: [isSectionActive(entry('fem', 'model'), member, undefined), isSectionActive(entry('fem', 'results'), member, undefined), isPartEditor('fem', member, null)],
			// The architecture is 05 Floor Plan's file in its own editor, listed under 6 BIM.
			architecture: [entry('bim', 'architecture').command, isSectionActive(entry('bim', 'architecture'), architecture, undefined), isPartEditor('bim', architecture, null), isPartEditor('floorPlan', architecture, null)],
		}, {
			parts: ['code loads special seismic wind combinations foundation drawings report codeValues', 'grids plan members', '3d additions summary architecture', 'coordination plumbing hvac electrical fire systems data results', 'model results pushover proposal', ''],
			seismic: true,
			analysis: true,
			wind: false,
			plan: [true, false],
			grids: [true, false],
			charts: [true, true, false],
			member: [true, false, true],
			architecture: ['saengine.architecture.open', true, true, false],
		});
	});

	test('editorPartId maps file-backed and part-owned editors to their project part', () => {
		const root = URI.file('/Projects/Frame');
		const project = { root, manifest: URI.joinPath(root, 'Frame.saengine'), name: 'Frame', type: 'building' as const };
		const editor = (typeId: string) => ({ typeId });
		const partOf = (active: { readonly typeId: string } | undefined, resource: URI | undefined) => editorPartId(project, PROJECT_PARTS, active, resource, null);
		assert.strictEqual(partOf(editor('workbench.input.saengine.floorPlan'), URI.joinPath(root, '05 Floor Plan/floor-plan.json')), 'floorPlan');
		assert.strictEqual(partOf(editor('workbench.input.saengine.membersTable'), URI.from({ scheme: 'saengine-members-table', path: '/floor-plan.json' })), 'floorPlan');
		assert.strictEqual(partOf(editor('workbench.input.saengine.library'), URI.joinPath(root, '06 BIM/bim.json')), 'bim');
		assert.strictEqual(partOf(editor('workbench.input.saengine.architecture'), URI.joinPath(root, '05 Floor Plan/architecture.json')), 'bim');
		assert.strictEqual(partOf(editor('workbench.input.saengine.femModel'), URI.joinPath(root, '08 FEM/model.osmodel')), 'fem');
		assert.strictEqual(partOf(editor('workbench.input.saengine.femModel'), URI.joinPath(root, '08 FEM/pushover.osmodel')), 'fem');
		assert.strictEqual(partOf(editor('workbench.input.saengine.femResults'), undefined), 'fem');
		assert.strictEqual(partOf(editor('workbench.input.saengine.femMember'), undefined), 'fem');
		assert.strictEqual(partOf(editor('workbench.input.saengine.femDesignProposal'), undefined), 'fem');
		assert.strictEqual(partOf(editor('workbench.input.saengine.soil'), URI.joinPath(root, '01 Soil Report/soil-report.json')), 'soil');
		assert.strictEqual(partOf(editor('workbench.input.saengine.overview'), undefined), undefined);
		assert.strictEqual(partOf(undefined, undefined), undefined);
	});
});
