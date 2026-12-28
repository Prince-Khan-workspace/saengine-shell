/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { Emitter } from '../../../../../base/common/event.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { MockContextKeyService } from '../../../../../platform/keybinding/test/common/mockKeybindingService.js';
import { ISaengineProject, ISaengineProjectService } from '../../../../services/saengineProject/common/saengineProject.js';
import { ProjectOpenContextContribution } from '../../browser/projectState.contribution.js';

suite('SAEngine - What the screens know of the project', () => {

	const store = ensureNoDisposablesAreLeakedInTestSuite();

	test('the "project open" key follows the project', () => {
		const changed = store.add(new Emitter<ISaengineProject | undefined>());
		const project = {} as ISaengineProject;
		const service = { project, onDidChangeProject: changed.event } as Partial<ISaengineProjectService> as ISaengineProjectService;
		const keys = store.add(new MockContextKeyService());
		const value = () => keys.getContextKeyValue('saengineProjectOpen');

		store.add(new ProjectOpenContextContribution(service, keys));
		const seen = [value()];
		changed.fire(undefined);
		seen.push(value());
		changed.fire(project);
		seen.push(value());

		assert.deepStrictEqual(seen, [true, false, true]);
	});
});
