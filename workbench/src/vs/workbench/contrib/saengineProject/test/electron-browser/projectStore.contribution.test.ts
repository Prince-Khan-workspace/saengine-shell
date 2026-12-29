/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { VSBuffer } from '../../../../../base/common/buffer.js';
import { Event } from '../../../../../base/common/event.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { FileOperationError, FileOperationResult, IFileService } from '../../../../../platform/files/common/files.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { IProductService } from '../../../../../platform/product/common/productService.js';
import { ISaengineProgram } from '../../../../../platform/saengine/common/program.js';
import { IProjectStoreService, projectFileWriter, StoreBase } from '../../../../../platform/saengine/common/projectStore.js';
import { IFilesConfigurationService } from '../../../../services/filesConfiguration/common/filesConfigurationService.js';
import { ISaengineProjectService } from '../../../../services/saengineProject/common/saengineProject.js';
import { ProjectStoreContribution } from '../../electron-browser/projectStore.contribution.js';

const SOIL: ISaengineProgram = {
	id: 'soil', name: 'SAEngine Soil', parts: ['soil'], homePart: 'soil',
	mayEdit: { settings: ['site.location', 'site.zoneCoefficient', 'site.windSpeed', 'foundation.allowableBearing', 'codePack'] },
};

const ROOT = URI.file('/projects/Tower');
const SETTINGS = '02 Project Settings/project-settings.json';
const BIM = '06 BIM/bim.json';

suite('SAEngine - who may change a part file', () => {

	const store = ensureNoDisposablesAreLeakedInTestSuite();

	const text = JSON.stringify({ codePack: 'a', site: { location: 'Dhaka', siteClass: 'SC' } });
	const changed = (site: object, more?: object) => JSON.stringify({ codePack: 'a', site: { location: 'Dhaka', siteClass: 'SC', ...site }, ...more });

	/** The writer of a window of `program` with `files` on the disk, and what it did. */
	function open(program: ISaengineProgram | undefined, files: { [path: string]: string }, storeRuns = true) {
		const saved: { path: string; base: StoreBase }[] = [];
		const readonly: string[] = [];
		const at = (resource: URI) => resource.path.slice(ROOT.path.length + 1);
		store.add(new ProjectStoreContribution(
			{
				onDynamicDidChangeProject: () => Event.None,
				save: async (_python: string, _root: string, path: string, content: VSBuffer, base: StoreBase) => {
					saved.push({ path, base });
					return storeRuns ? { file: { path, mtime: 9, size: content.byteLength } } : { error: { code: 'unavailable', message: '' } };
				},
			} as unknown as IProjectStoreService,
			{ project: { root: ROOT }, onDidChangeProject: Event.None } as unknown as ISaengineProjectService,
			{ invokeFunction: () => 'python' } as unknown as IInstantiationService,
			{ warn: () => undefined } as unknown as INotificationService,
			{ updateReadonly: async (resource: URI) => { readonly.push(at(resource)); } } as unknown as IFilesConfigurationService,
			{
				exists: async (resource: URI) => Object.hasOwn(files, at(resource)),
				readFile: async (resource: URI) => ({ value: VSBuffer.fromString(files[at(resource)]), mtime: 5, size: files[at(resource)].length }),
			} as unknown as IFileService,
			{ saengineProgram: program } as unknown as IProductService,
		));
		const writer = projectFileWriter.current!;
		const save = async (path: string, content: string, base: StoreBase = { mtime: 5, size: files[path]?.length ?? 0 }) => {
			const resource = URI.joinPath(ROOT, path);
			if (!writer.handles(resource)) {
				return 'not handled';
			}
			try {
				return await writer.write(resource, VSBuffer.fromString(content), base) ? 'stored' : 'direct';
			} catch (error) {
				return error instanceof FileOperationError ? error.fileOperationResult : String(error);
			}
		};
		const removable = (path: string) => {
			try {
				writer.checkRemove(URI.joinPath(ROOT, path));
				return true;
			} catch {
				return false;
			}
		};
		return { save, saved, readonly, removable };
	}

	test('SAEngine itself saves every part, as before', async () => {
		const { save, saved, readonly } = open(undefined, { [BIM]: '{}', [SETTINGS]: text });
		assert.deepStrictEqual({
			bim: await save(BIM, '{"a":1}'), settings: await save(SETTINGS, '{}', 'any'), other: await save('06 BIM/notes.txt', 'x'),
			saved, readonly,
		}, {
			bim: 'stored', settings: 'stored', other: 'not handled',
			saved: [{ path: BIM, base: { mtime: 5, size: 2 } }, { path: SETTINGS, base: 'any' }], readonly: [],
		});
	});

	test('Soil cannot change the BIM, not even directly when the store does not run, but creates it when missing', async () => {
		const { save, saved, readonly } = open(SOIL, { [BIM]: '{}' });
		const direct = open(SOIL, { [BIM]: '{}' }, false);
		assert.deepStrictEqual({
			change: await save(BIM, '{"a":1}'), overwrite: await save(BIM, '{"a":1}', 'any'), text: await save('06 BIM/notes.txt', 'x', 'any'), saved: [...saved],
			direct: await direct.save(BIM, '{"a":1}'),
			locked: [readonly.includes(BIM), readonly.includes(SETTINGS), readonly.some(path => path.startsWith('01'))],
		}, {
			change: FileOperationResult.FILE_OTHER_ERROR, overwrite: FileOperationResult.FILE_OTHER_ERROR, text: 'direct', saved: [],
			direct: FileOperationResult.FILE_OTHER_ERROR, locked: [true, false, false],
		});

		const missing = open(SOIL, {});
		assert.deepStrictEqual([await missing.save(BIM, '{}', 'absent'), await missing.save(BIM, '{}', 'any'), missing.saved], ['stored', 'stored', [{ path: BIM, base: 'absent' }, { path: BIM, base: 'absent' }]]);
	});

	test('Soil cannot take away the files and folders of other parts', () => {
		const paths = [BIM, '06 BIM', '05 Floor Plan/loads.json', '05 floor plan/architecture.json', SETTINGS, '01 Soil Report/soil-report.json', '01 Soil Report', '11 Exports/a.pdf', '11 Exports', 'notes.txt', '../Other/06 BIM/bim.json'];
		const soil = open(SOIL, {});
		const one = open(undefined, {});
		assert.deepStrictEqual({ soil: paths.filter(path => !soil.removable(path)), single: paths.filter(path => !one.removable(path)) }, { soil: paths.slice(0, 5), single: [] });
	});

	test('Soil changes the named settings and no others', async () => {
		const { save, saved } = open(SOIL, { [SETTINGS]: text });
		const state = { mtime: 5, size: text.length };
		assert.deepStrictEqual({
			site: await save(SETTINGS, changed({ location: 'Sylhet', zoneCoefficient: 0.36, windSpeed: 61 })),
			bearing: await save(SETTINGS, changed({}, { foundation: { allowableBearing: 150 } }), 'any'),
			siteClass: await save(SETTINGS, changed({ location: 'Sylhet', siteClass: 'SD' })),
			depth: await save(SETTINGS, changed({}, { foundation: { allowableBearing: 150, depth: 2 } })),
			broken: await save(SETTINGS, '{'),
			// Another program saved since: its change shows as this one's, and the save is a conflict.
			since: await save(SETTINGS, changed({ siteClass: 'SB' }), { mtime: 4, size: 3 }),
			saved,
		}, {
			site: 'stored', bearing: 'stored', siteClass: FileOperationResult.FILE_OTHER_ERROR, depth: FileOperationResult.FILE_OTHER_ERROR, broken: FileOperationResult.FILE_OTHER_ERROR, since: FileOperationResult.FILE_MODIFIED_SINCE,
			saved: [{ path: SETTINGS, base: state }, { path: SETTINGS, base: state }],
		});
	});
});
