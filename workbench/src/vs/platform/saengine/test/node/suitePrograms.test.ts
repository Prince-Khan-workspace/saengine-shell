/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from '../../../../base/common/path.js';
import { Promises } from '../../../../base/node/pfs.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../base/test/common/utils.js';
import { getRandomTestPath } from '../../../../base/test/node/testUtils.js';
import { cleanEnvironment, findSuiteProgram, suiteArguments } from '../../node/suitePrograms.js';

suite('SAEngine - the other programs of the suite', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	let programs: string;

	setup(() => {
		programs = getRandomTestPath(tmpdir(), 'vsctests', 'suitePrograms');
	});

	teardown(() => Promises.rm(programs));

	async function install(name: string): Promise<string> {
		const exe = join(programs, name, `${name}.exe`);
		await fs.mkdir(dirname(exe), { recursive: true });
		await fs.writeFile(exe, '');
		return exe;
	}

	test('a program is its own setup, else SAEngine, which has every part but is not the Hub', async () => {
		const none = await findSuiteProgram('fem', programs);
		const single = await install('SAEngine');
		const standIn = await findSuiteProgram('fem', programs);
		const hub = await findSuiteProgram('hub', programs);
		const own = await install('SAEngine FEM');
		assert.deepStrictEqual({ none, standIn, hub, found: await findSuiteProgram('fem', programs), unknown: await findSuiteProgram('..', programs) }, {
			none: undefined,
			standIn: { name: 'SAEngine', exe: single, separate: false },
			hub: undefined,
			found: { name: 'SAEngine FEM', exe: own, separate: true },
			unknown: undefined,
		});
	});

	test('it starts with the project alone, SAEngine also with the file of the part', () => {
		const root = join(programs, 'Project');
		const file = join(root, 'bim.json');
		const found = { name: 'SAEngine', exe: 'x', separate: false };
		assert.deepStrictEqual([
			suiteArguments(found, { id: 'bim', root, file }),
			suiteArguments({ ...found, separate: true }, { id: 'bim', root, file }),
			suiteArguments(found, { id: 'bim', root: '--inspect', file: undefined }),
		], [[root, file], [root], []]);
	});

	test('the environment of this process stays behind', () => {
		assert.deepStrictEqual(cleanEnvironment({ PATH: 'p', ELECTRON_RUN_AS_NODE: '1', VSCODE_PID: '2', PYTHONPATH: 'x', SAENGINE_DOCS_DIR: 'd' }), { PATH: 'p', SAENGINE_DOCS_DIR: 'd' });
	});
});
