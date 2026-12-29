/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { ICommandService } from '../../../../../platform/commands/common/commands.js';
import { ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { IQuickInputService } from '../../../../../platform/quickinput/common/quickInput.js';
import { pickCodePack } from '../../browser/plainNewProject.contribution.js';

suite('SAEngine - design code of a project', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('says why there is nothing to choose from', async () => {
		const pick = async (list: () => Promise<unknown>) => {
			const told: (string | undefined)[] = [];
			const services = new Map<unknown, unknown>([
				[ICommandService, { executeCommand: list }],
				[IQuickInputService, { pick: async (packs: { id: string }[]) => packs[1] }],
			]);
			const chosen = await pickCodePack({ get: (id: unknown) => services.get(id) } as ServicesAccessor, 'Code', 'a', undefined, failed => told.push(failed));
			return { chosen, told };
		};
		assert.deepStrictEqual([
			await pick(async () => { throw new Error('no Python'); }),
			await pick(async () => [{ id: 'a', name: 'A' }]),
			await pick(async () => [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]),
		], [
			{ chosen: 'a', told: ['no Python'] },
			{ chosen: 'a', told: [undefined] },
			{ chosen: 'b', told: [] },
		]);
	});
});
