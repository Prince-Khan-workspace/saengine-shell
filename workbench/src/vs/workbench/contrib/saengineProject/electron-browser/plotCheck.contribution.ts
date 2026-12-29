/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CommandsRegistry } from '../../../../platform/commands/common/commands.js';
import { IFemSolverService } from '../../../../platform/saengine/common/femSolver.js';
import { resolvePython } from './pythonRuntime.js';

/** The plot and its envelope in project mm, and the floor plan's members outside them (Floor Plan warnings). */
CommandsRegistry.registerCommand('saengine.soil.plotCheck', async (accessor, args: { readonly soilText: string; readonly floorPlanText: string; readonly objectsText?: string }) => {
	const python = resolvePython(accessor);
	return accessor.get(IFemSolverService).engine(python, 'soil/plotCheck', { soilText: args.soilText, floorPlanText: args.floorPlanText, objectsText: args.objectsText });
});
