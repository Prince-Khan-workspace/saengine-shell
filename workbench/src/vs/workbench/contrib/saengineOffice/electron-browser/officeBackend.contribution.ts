/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CommandsRegistry } from '../../../../platform/commands/common/commands.js';
import { IFemSolverService, OfficeMethod } from '../../../../platform/saengine/common/femSolver.js';
import { resolvePython } from '../../saengineProject/electron-browser/pythonRuntime.js';

/**
 * Alpha 9 L11, the office tools (`saengine.rpc.office`): `{method, params}` with method one of
 * {@link OfficeMethod}. Internal: the Office Tools editor and the BIM view's studies call it by id.
 */
CommandsRegistry.registerCommand('saengine.office.request', async (accessor, method: OfficeMethod, params: object) => {
	if (typeof method !== 'string' || !method.startsWith('office/')) {
		throw new Error(`not an office tools method: ${String(method)}`);
	}
	const python = resolvePython(accessor);
	return accessor.get(IFemSolverService).engine(python, method, params ?? {});
});
