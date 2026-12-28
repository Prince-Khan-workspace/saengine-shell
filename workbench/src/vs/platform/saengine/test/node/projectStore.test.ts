/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { mkdtempSync, promises as fs, rmSync, writeFileSync } from 'fs';
import * as net from 'net';
import { hostname, tmpdir } from 'os';
import { VSBuffer } from '../../../../base/common/buffer.js';
import { DisposableStore, toDisposable } from '../../../../base/common/lifecycle.js';
import { Schemas } from '../../../../base/common/network.js';
import { join } from '../../../../base/common/path.js';
import { hasKey } from '../../../../base/common/types.js';
import { URI } from '../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../base/test/common/utils.js';
import { etag, FileOperationError, FileOperationResult } from '../../../files/common/files.js';
import { FileService } from '../../../files/common/fileService.js';
import { DiskFileSystemProvider } from '../../../files/node/diskFileSystemProvider.js';
import { NullLogService } from '../../../log/common/log.js';
import { isNewerFormat, isNewerSchema, isStoreFile, IStoreChange, projectFileWriter, sizeOfEtag, StoreBase } from '../../common/projectStore.js';
import { ProjectStoreConnection, ProjectStoreService } from '../../node/projectStoreService.js';

const SETTINGS = '02 Project Settings/project-settings.json';

suite('SAEngine project store', () => {

	const store = ensureNoDisposablesAreLeakedInTestSuite();
	let root: string;
	let sockets: Set<net.Socket>;
	let open: DisposableStore;

	setup(() => {
		root = mkdtempSync(join(tmpdir(), 'saengine-store-'));
		sockets = new Set();
		open = store.add(new DisposableStore());
	});

	teardown(() => {
		open.dispose();
		rmSync(root, { recursive: true, force: true });
	});

	const state = (path: string, size: number) => ({ path, revision: 'r', mtime: 5, size, format: null });

	/** A service that speaks the protocol; `answer` undefined drops the connection instead. `refusal` answers every hello. */
	async function service(answer: (request: { method: string; params: any }) => object | undefined, refusal?: object): Promise<void> {
		const server = net.createServer(socket => {
			sockets.add(socket);
			socket.on('error', () => { });
			let text = '';
			socket.on('data', data => {
				text += data.toString('utf8');
				for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n')) {
					const request = JSON.parse(text.substring(0, at));
					text = text.substring(at + 1);
					const reply = request.method === 'hello'
						? request.params.token === 'secret' && request.params.root === root ? refusal ?? { result: { files: [state(SETTINGS, 1)] } } : undefined
						: answer(request);
					if (!reply) {
						socket.destroy();
						return;
					}
					// In two pieces, as a network may deliver it.
					const line = Buffer.from(JSON.stringify({ id: request.id, ...reply }) + '\n');
					socket.write(line.subarray(0, 7));
					setTimeout(() => socket.write(line.subarray(7)), 2);
				}
			});
		});
		await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
		open.add(toDisposable(() => {
			sockets.forEach(s => s.destroy());
			server.close();
		}));
		writeFileSync(join(root, 'project-store.saengine-tmp'), JSON.stringify({ host: hostname(), port: (server.address() as net.AddressInfo).port, token: 'secret' }));
	}

	const connection = (start: () => Promise<void> = async () => { }) => open.add(new ProjectStoreConnection(root, start, () => { }, { start: 300, retry: 60_000 }));

	test('starts the service when there is none and saves through it', async () => {
		const asked: any[] = [];
		const client = connection(() => service(request => {
			asked.push(request.params.changes);
			return { result: { files: [state(SETTINGS, 9)] } };
		}));
		const changes: IStoreChange[] = [];
		open.add(client.onDidChange(c => changes.push(c)));
		const saved = await client.save(SETTINGS, VSBuffer.fromString('ক\r\n'), { mtime: 3, size: 4 });
		assert.deepStrictEqual(saved, { file: state(SETTINGS, 9) });
		await client.save(SETTINGS, VSBuffer.wrap(new Uint8Array([255, 0])), 'any');
		assert.deepStrictEqual(asked, [
			[{ path: SETTINGS, base: { mtime: 3, size: 4 }, text: 'ক\r\n' }],
			[{ path: SETTINGS, base: 'any', base64: '/wA=' }],
		]);
		assert.deepStrictEqual(changes.map(c => c.kind), ['opened']);
	});

	test('asks again when the service ends during a save', async () => {
		let asked = 0;
		await service(() => ++asked === 1 ? undefined : { result: { files: [state(SETTINGS, 2)] } });
		assert.deepStrictEqual(await connection().save(SETTINGS, VSBuffer.fromString('{}'), 'any'), { file: state(SETTINGS, 2) });
		assert.strictEqual(asked, 2);
	});

	test('reports a refusal, a store on another computer, and no store', async () => {
		await service(() => ({ error: { code: 'conflict', message: 'changed' } }));
		assert.deepStrictEqual(await connection().save(SETTINGS, VSBuffer.fromString('{}'), 'any'), { error: { code: 'conflict', message: 'changed' } });

		writeFileSync(join(root, 'project-store.saengine-tmp'), JSON.stringify({ host: 'SITE-PC', port: 1, token: 'x' }));
		const other = await connection().save(SETTINGS, VSBuffer.fromString('{}'), 'any');
		assert.ok(hasKey(other, { error: true }) && other.error.code === 'in-use' && other.error.message.includes('SITE-PC'));

		rmSync(join(root, 'project-store.saengine-tmp'));
		let starts = 0;
		const none = connection(async () => { starts++; throw new Error('no Python'); });
		for (let i = 0; i < 2; i++) {
			const result = await none.save(SETTINGS, VSBuffer.fromString('{}'), 'any');
			assert.ok(hasKey(result, { error: true }) && result.error.code === 'unavailable');
		}
		assert.strictEqual(starts, 1);
		// Started by another program since: used at once.
		await service(() => ({ result: { files: [state(SETTINGS, 3)] } }));
		assert.deepStrictEqual(await none.save(SETTINGS, VSBuffer.fromString('{}'), 'any'), { file: state(SETTINGS, 3) });
	});

	test('passes on why the service refuses this program, and starts no other', async () => {
		const error = { code: 'other-protocol', message: 'Update both.' };
		await service(() => undefined, { error });
		let starts = 0;
		const client = connection(async () => { starts++; });
		for (let i = 0; i < 2; i++) {
			assert.deepStrictEqual(await client.save(SETTINGS, VSBuffer.fromString('{}'), 'any'), { error });
		}
		assert.strictEqual(starts, 0);
		// The other programs have closed the project since: saved without a restart.
		await service(() => ({ result: { files: [state(SETTINGS, 3)] } }));
		assert.deepStrictEqual(await client.save(SETTINGS, VSBuffer.fromString('{}'), 'any'), { file: state(SETTINGS, 3) });
	});

	test('tells a window that joins later the state of the files, and unlocks a file when asked', async () => {
		await service(() => ({ result: { files: [state(SETTINGS, 7)] } }));
		const projects = open.add(new ProjectStoreService(new NullLogService()));
		const changes = projects.onDynamicDidChangeProject({ python: 'python', root });
		await new Promise<void>(resolve => open.add(changes(() => resolve())));
		const late: IStoreChange[] = [];
		open.add(changes(c => late.push(c)));
		assert.deepStrictEqual(late, [{ kind: 'opened', files: [state(SETTINGS, 1)], by: null }]);

		const file = join(root, 'Tower.saengine');
		writeFileSync(file, '{}', { mode: 0o444 });
		await projects.save('python', root, 'Tower.saengine', VSBuffer.fromString('[]'), 'any');
		assert.strictEqual((await fs.stat(file)).mode & 0o200, 0);
		await projects.save('python', root, 'Tower.saengine', VSBuffer.fromString('[]'), 'any', true);
		assert.notStrictEqual((await fs.stat(file)).mode & 0o200, 0);
	});

	test('knows the files, the formats and the size in an etag', () => {
		assert.deepStrictEqual([SETTINGS, 'Tower.saengine', '06 bim/BIM.json', '11 Exports/a.json', 'x/Tower.saengine'].map(isStoreFile), [true, true, true, false, false]);
		assert.deepStrictEqual([['saengine.bim', 2], ['saengine.bim', 3], ['saengine.other', 9]].map(f => isNewerFormat({ ...state('', 0), format: f as [string, number] })), [false, true, false]);
		assert.deepStrictEqual(['saengine.bim/2', 'saengine.bim/3', 1, 'x/9'].map(isNewerSchema), [false, true, false, false]);
		for (const [mtime, size] of [[1735300000123, 0], [1735300000123, 1234567], [1, 30]]) {
			assert.strictEqual(sizeOfEtag(etag({ mtime, size }), mtime), size);
		}
	});

	test('the file service hands part files over with what they were made from', async () => {
		const files = open.add(new FileService(new NullLogService()));
		open.add(files.registerProvider(Schemas.file, open.add(new DiskFileSystemProvider(new NullLogService()))));
		const part = URI.file(join(root, 'Tower.saengine'));
		const seen: StoreBase[] = [];
		let refuse: Error | undefined = undefined;
		projectFileWriter.current = {
			handles: resource => resource.path.endsWith('.saengine'),
			checkRemove: resource => {
				if (resource.path.endsWith('locked.json')) {
					throw new Error('locked');
				}
			},
			write: async (resource, content, base) => {
				seen.push(base);
				if (refuse) {
					throw refuse;
				}
				await fs.writeFile(resource.fsPath, content.buffer);
				return { mtime: 1000 + seen.length, size: content.byteLength };
			},
		};
		open.add(toDisposable(() => projectFileWriter.current = undefined));

		const first = await files.writeFile(part, VSBuffer.fromString('one'));
		assert.deepStrictEqual([first.mtime, first.size, first.etag], [1001, 3, etag({ mtime: 1001, size: 3 })]);
		await files.writeFile(part, VSBuffer.fromString('two!'), { mtime: first.mtime, etag: first.etag });
		await files.writeFile(part, VSBuffer.fromString('three'));
		assert.deepStrictEqual(seen, ['absent', { mtime: 1001, size: 3 }, 'any']);

		// A refused save reaches the editor as the conflict it handles already.
		refuse = new FileOperationError('changed', FileOperationResult.FILE_MODIFIED_SINCE);
		await assert.rejects(files.writeFile(part, VSBuffer.fromString('x')), (e: FileOperationError) => e.fileOperationResult === FileOperationResult.FILE_MODIFIED_SINCE);
		assert.strictEqual(await fs.readFile(part.fsPath, 'utf8'), 'three');

		await files.writeFile(URI.file(join(root, 'notes.txt')), VSBuffer.fromString('n'));
		assert.strictEqual(seen.length, 4);

		// Nothing takes a file away that the writer keeps, by whatever way.
		const [locked, notes, copy] = ['locked.json', 'notes.txt', 'copy.json'].map(name => URI.file(join(root, name)));
		await fs.writeFile(locked.fsPath, 'kept');
		await assert.rejects(files.del(locked), /locked/);
		await assert.rejects(files.move(locked, copy), /locked/);
		await assert.rejects(files.move(notes, locked, true), /locked/);
		await assert.rejects(files.copy(notes, locked, true), /locked/);
		await assert.rejects(files.cloneFile(notes, locked), /locked/);
		assert.deepStrictEqual([await files.canDelete(locked) instanceof Error, await files.canMove(locked, copy) instanceof Error], [true, true]);
		await files.copy(locked, copy);
		assert.deepStrictEqual(await Promise.all([locked, notes, copy].map(file => fs.readFile(file.fsPath, 'utf8'))), ['kept', 'n', 'kept']);
	});
});
