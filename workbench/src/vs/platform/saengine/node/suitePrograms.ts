/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as cp from 'child_process';
import { promises as fs } from 'fs';
import { dirname, isAbsolute, join } from '../../../base/common/path.js';
import { localize } from '../../../nls.js';
import { HUB_PROGRAM, SUITE_PROGRAMS } from '../common/program.js';
import type { ISuiteProgramLocation, ISuiteStartRequest } from '../common/femSolver.js';

/*
 * The other programs of the suite on this computer, found and started as the Hub does it
 * (saengine-hub, src/engine.js): a program's own setup installs into Programs\<name>.
 */

async function isFile(path: string): Promise<boolean> {
	return fs.stat(path).then(stat => stat.isFile(), () => false);
}

/** The program `id`, or SAEngine itself, which has every part, while that program is not installed. */
export async function findSuiteProgram(id: string, programs = join(process.env['LOCALAPPDATA'] ?? '', 'Programs')): Promise<ISuiteProgramLocation | undefined> {
	const program = SUITE_PROGRAMS.find(p => p.id === id);
	if (!program || !isAbsolute(programs)) {
		return undefined;
	}
	const own = join(programs, program.name, `${program.name}.exe`);
	if (await isFile(own)) {
		return { name: program.name, exe: own, separate: true };
	}
	const single = join(programs, 'SAEngine', 'SAEngine.exe');
	return id !== HUB_PROGRAM && await isFile(single) ? { name: 'SAEngine', exe: single, separate: false } : undefined;
}

/** This process's environment without what Electron, Code - OSS and the engine's Python put there. */
export function cleanEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
	return Object.fromEntries(Object.entries(env).filter(([name]) => !/^(ELECTRON_|VSCODE_|CHROME_CRASHPAD|SAENGINE_HUB_|NODE_OPTIONS$|PYTHON)/i.test(name)));
}

/** What the program is started with: the project, and in SAEngine itself also the part's file. */
export function suiteArguments(found: ISuiteProgramLocation, request: ISuiteStartRequest): string[] {
	const paths = [request.root, found.separate ? undefined : request.file];
	// Only absolute paths: nothing the window sends can be read as an option.
	return paths.filter((path): path is string => typeof path === 'string' && isAbsolute(path));
}

/** Starts the program so that it outlives this one; the problem, when it could not be started. */
export async function startSuiteProgram(request: ISuiteStartRequest): Promise<string | undefined> {
	const found = await findSuiteProgram(request.id);
	if (!found) {
		return localize('suite.notInstalled', "The program is not installed.");
	}
	return new Promise(resolve => {
		const failed = (error: Error) => resolve(localize('suite.startFailed', "{0} could not be started: {1}", found.name, error.message));
		try {
			const child = cp.spawn(found.exe, suiteArguments(found, request), { cwd: dirname(found.exe), env: cleanEnvironment(process.env), detached: true, stdio: 'ignore', shell: false });
			child.once('error', failed);
			child.once('spawn', () => {
				child.unref();
				resolve(undefined);
			});
		} catch (error) {
			failed(error);
		}
	});
}
