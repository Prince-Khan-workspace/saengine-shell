/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../base/test/common/utils.js';
import { editableValues, ISaengineProgram, mayChange, otherChanges, ownsPart, programOf, programOfPart } from '../../common/program.js';

const SOIL: ISaengineProgram = {
	id: 'soil', name: 'SAEngine Soil', parts: ['soil'], homePart: 'soil',
	mayEdit: { settings: ['site.location', 'site.zoneCoefficient', 'site.windSpeed', 'foundation.allowableBearing', 'codePack'] },
};

suite('SAEngine - program identity', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('without a definition the build is SAEngine and owns every part', () => {
		const single = programOf({ nameShort: 'SAEngine' });
		assert.deepStrictEqual({
			single,
			owns: ['soil', 'settings', 'bim', 'exports'].map(part => ownsPart(single, part)),
			settings: mayChange(single, 'settings', ['occupancy.use']),
		}, { single: undefined, owns: [true, true, true, true], settings: true });
	});

	test('a program owns its parts and may change the named values of others', () => {
		assert.deepStrictEqual({
			program: programOf({ saengineProgram: SOIL }),
			owns: ['soil', 'settings', 'bim', 'exports'].map(part => ownsPart(SOIL, part)),
			bim: editableValues(SOIL, 'bim'),
			bearing: mayChange(SOIL, 'settings', ['foundation.allowableBearing']),
			site: mayChange(SOIL, 'settings', ['site.location', 'site.siteClass']),
			owner: programOfPart('settings')?.name,
		}, { program: SOIL, owns: [true, false, false, false], bim: [], bearing: true, site: false, owner: 'SAEngine Codes' });
	});

	test('the values changed besides the allowed ones', () => {
		const allowed = SOIL.mayEdit!.settings;
		const settings = { codePack: 'a', site: { location: 'Dhaka', siteClass: 'SC' }, foundation: { depth: 1.5 }, combinations: [{ name: 'U1', factors: [1.4] }] };
		const changes = (after: unknown) => otherChanges(JSON.stringify(settings), typeof after === 'string' ? after : JSON.stringify(after), allowed);
		const { site: _site, ...withoutSite } = settings;
		assert.deepStrictEqual({
			none: changes(settings),
			formatting: changes(JSON.stringify(settings, undefined, '\t')),
			allowed: changes({ ...settings, codePack: 'b', site: { ...settings.site, location: 'Sylhet', windSpeed: 61 }, foundation: { depth: 1.5, allowableBearing: 150 } }),
			newObject: otherChanges('{}', '{"foundation":{"allowableBearing":150}}', allowed),
			sibling: changes({ ...settings, site: { location: 'Sylhet', siteClass: 'SD' } }),
			insideNewObject: otherChanges('{}', '{"foundation":{"allowableBearing":150,"depth":2}}', allowed),
			removed: changes(withoutSite),
			list: changes({ ...settings, combinations: [{ name: 'U1', factors: [1.2] }] }),
			replaced: changes({ ...settings, site: 'Dhaka' }),
			dottedKey: changes({ ...settings, 'site.location': 'x' }),
			notJson: changes('{'),
			notObject: changes('[]'),
		}, {
			none: [], formatting: [], allowed: [], newObject: [],
			sibling: ['site.siteClass'], insideNewObject: ['foundation.depth'], removed: ['site.siteClass'], list: ['combinations'], replaced: ['site'], dottedKey: ['site.location'],
			notJson: undefined, notObject: undefined,
		});
	});
});
