/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { mock } from '../../../../../base/test/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { IDialogService } from '../../../../../platform/dialogs/common/dialogs.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { IProductService } from '../../../../../platform/product/common/productService.js';
import { IQuickInputService } from '../../../../../platform/quickinput/common/quickInput.js';
import { ISaengineProgram } from '../../../../../platform/saengine/common/program.js';
import { VersionsFlows } from '../../browser/versionsFlows.js';
import { IVersionEntry, PROJECT_FILES_PART, restorableParts } from '../../browser/versionsModel.js';
import { IProjectVersionsService } from '../../browser/versionsService.js';

const SOIL: ISaengineProgram = { id: 'soil', name: 'SAEngine Soil', parts: ['soil'], homePart: 'soil' };

suite('SAEngine - restoring a version', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	/** Restores in a window of `program` where `changed` differ from the version, everything offered taken. */
	async function restore(program: ISaengineProgram | undefined, changed: string[], parts?: string[]) {
		const seen: { offered?: string[]; restored?: readonly string[]; told?: string } = {};
		const flows = new VersionsFlows(
			new class extends mock<IProjectVersionsService>() {
				override readonly editedParts = [];
				override readonly status = undefined;
				override async diff() { return { parts: changed.map(part => ({ part })) } as unknown as Awaited<ReturnType<IProjectVersionsService['diff']>>; }
				override async restore(_version: string, chosen?: readonly string[]) { seen.restored = chosen; }
			},
			{ pick: async (items: { part: string }[]) => { seen.offered = items.map(item => item.part); return items; } } as unknown as IQuickInputService,
			{ confirm: async () => ({ confirmed: true }) } as unknown as IDialogService,
			{ info: (message: string) => { seen.told = message; } } as unknown as INotificationService,
			{ saengineProgram: program } as unknown as IProductService,
		);
		const version: IVersionEntry = { id: 'abc', number: 2, message: 'Before', issued: false, labels: [], parts: [] };
		return { done: await flows.restore(version, parts), offered: seen.offered, restored: seen.restored, told: seen.told };
	}

	test('SAEngine offers every changed part, a program its own only', async () => {
		const single = await restore(undefined, ['soil', 'bim', PROJECT_FILES_PART]);
		const soil = await restore(SOIL, ['soil', 'bim', PROJECT_FILES_PART]);
		assert.deepStrictEqual([single.offered, single.restored, soil.offered, soil.restored], [['soil', 'bim', PROJECT_FILES_PART], ['soil', 'bim', PROJECT_FILES_PART], undefined, ['soil']]);
		assert.deepStrictEqual([restorableParts(['soil', 'bim', PROJECT_FILES_PART], undefined).length, restorableParts(['soil', 'bim', PROJECT_FILES_PART], SOIL)], [3, ['soil']]);
	});

	test('a program restores nothing of the others, also when asked by name', async () => {
		const others = await restore(SOIL, ['bim']);
		const named = await restore(SOIL, ['soil', 'bim'], ['bim']);
		assert.deepStrictEqual([others.done, others.restored, others.told?.includes('SAEngine Soil'), named.done, named.restored], [false, undefined, true, false, undefined]);
	});
});
