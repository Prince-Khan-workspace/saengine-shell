/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { CommandsRegistry } from '../../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { TestInstantiationService } from '../../../../../platform/instantiation/test/common/instantiationServiceMock.js';
import { IProductService } from '../../../../../platform/product/common/productService.js';
import { IFemSolverService } from '../../../../../platform/saengine/common/femSolver.js';
import { INativeWorkbenchEnvironmentService } from '../../../../services/environment/electron-browser/environmentService.js';
import { ARCHIVE_EXPORT_COMMAND } from '../../browser/projectArchiveModel.js';
import { VERSIONS_RESTORE_COMMAND } from '../../browser/versionsModel.js';
import '../../electron-browser/projectBackend.contribution.js';

suite('SAEngine - project archive backend', () => {

	const store = ensureNoDisposablesAreLeakedInTestSuite();

	const soil = { id: 'soil', name: 'SAEngine Soil', parts: ['soil'], homePart: 'soil' };

	/** What a build with these product.json keys asks the engine for; by default when it exports a project. */
	async function asked(product: object, command = ARCHIVE_EXPORT_COMMAND, args: object = { projectRoot: 'Tower', outPath: 'Tower.civil', includeVersions: true }): Promise<object> {
		let request: object = {};
		const services = store.add(new TestInstantiationService());
		services.stub(IConfigurationService, { getValue: () => 'python' } as unknown as IConfigurationService);
		services.stub(INativeWorkbenchEnvironmentService, {} as INativeWorkbenchEnvironmentService);
		services.stub(IProductService, product as IProductService);
		services.stub(IFemSolverService, {
			projectPlatform: async (_python: string, _method: string, params: object) => {
				request = params;
				return { path: 'Tower.civil', restored: [] };
			},
		} as unknown as IFemSolverService);
		await services.invokeFunction(CommandsRegistry.getCommand(command)!.handler, args);
		return request;
	}

	test('an export names the program and its version, SAEngine itself neither', async () => {
		const request = { projectRoot: 'Tower', outPath: 'Tower.civil', includeResults: false, includeVersions: true, includeExports: true, note: undefined };
		assert.deepStrictEqual([
			await asked({ version: '1.140.0', saengineVersion: '0.0.54' }),
			await asked({ version: '1.140.0', saengineVersion: '0.1.0', saengineProgram: soil }),
		], [
			request,
			{ ...request, program: { name: 'SAEngine Soil', version: '0.1.0' } },
		]);
	});

	test('a restore names the parts the program owns, SAEngine itself none', async () => {
		const args = { projectRoot: 'Tower', version: 'v1', parts: ['soil'] };
		const request = { ...args, author: 'python', commit: true };
		assert.deepStrictEqual([
			await asked({}, VERSIONS_RESTORE_COMMAND, args),
			await asked({ saengineProgram: soil }, VERSIONS_RESTORE_COMMAND, args),
		], [
			request,
			{ ...request, ownParts: ['soil'] },
		]);
		for (const parts of [undefined, [], ['soil', 'bim']]) {
			await assert.rejects(asked({ saengineProgram: soil }, VERSIONS_RESTORE_COMMAND, { ...args, parts }), /restores only the parts it owns/);
		}
	});
});
