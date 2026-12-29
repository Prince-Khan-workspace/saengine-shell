/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import { joinPath } from '../../../../base/common/resources.js';
import { IModelService } from '../../../../editor/common/services/model.js';
import { CommandsRegistry } from '../../../../platform/commands/common/commands.js';
import { IFemSolverService, IMepServiceParams, MepServiceMethod } from '../../../../platform/saengine/common/femSolver.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { ISaengineProjectService, partById } from '../../../services/saengineProject/common/saengineProject.js';
import { resolvePython } from './pythonRuntime.js';

/**
 * Reads the open project's part files by part id, with their unsaved edits (undefined without a
 * project or file). Take it from the accessor before the first await.
 */
export function projectTexts(accessor: ServicesAccessor): (part: string) => Promise<string | undefined> {
	const root = accessor.get(ISaengineProjectService).project?.root;
	const fileService = accessor.get(IFileService);
	const modelService = accessor.get(IModelService);
	return async id => {
		// The architecture is a file of Part 5 beside the floor plan, not a part of its own.
		const part = id === 'architecture' ? { folder: partById('floorPlan')!.folder, mainFile: 'architecture.json' } : partById(id);
		if (!root || !part?.mainFile) {
			return undefined;
		}
		const resource = joinPath(root, part.folder, part.mainFile);
		const model = modelService.getModel(resource);
		if (model) {
			return model.getValue();
		}
		try {
			return (await fileService.readFile(resource)).value.toString();
		} catch {
			return undefined;
		}
	};
}

/** A backend answer of only `{problems}` (no report) becomes an error the caller shows. */
export function problemsOrResult<T extends object>(result: T, keys: readonly string[]): T {
	const record = result as { readonly [key: string]: unknown };
	const problems = record.problems;
	if (Array.isArray(problems) && problems.length && keys.every(key => record[key] === undefined)) {
		throw new Error(problems.map(String).join(' '));
	}
	return result;
}

/** What the MEP editor asks the backend: the project folder (its saved files are read) and the editor's text of `mep.json`. */
export interface IMepCommandArgs {
	readonly projectRoot: string;
	readonly mepText?: string;
	readonly allowance?: number;
	readonly path?: string;
	readonly tests?: readonly string[];
	readonly issues?: readonly string[];
}

/**
 * Part 7 HVAC (BNBC 2020 Part 8 Chapter 2) and electrical (Chapter 1): the reports, the plant,
 * equipment and openings SAEngine proposes, and their tables. Internal: the MEP editor's HVAC
 * and Electrical views and Run All call them by id. `saengine.hvac.report` never starts
 * EnergyPlus (it is asked after every edit); `saengine.hvac.loads` runs it (a separate process
 * the backend runs in a worker thread) and stops it when its token is cancelled.
 */
export function registerMepService(id: string, method: MepServiceMethod, keys: readonly string[]): void {
	CommandsRegistry.registerCommand(id, async (accessor, args?: IMepCommandArgs) => {
		const python = resolvePython(accessor);
		const params: IMepServiceParams = args ? { projectRoot: args.projectRoot, mepText: args.mepText } : {};
		return problemsOrResult(await accessor.get(IFemSolverService).mepService(python, method, params), keys);
	});
}
