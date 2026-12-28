/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize, localize2 } from '../../../../nls.js';
import { Action2, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { CommandsRegistry, ICommandService } from '../../../../platform/commands/common/commands.js';
import { Extensions as ConfigurationExtensions, ConfigurationScope, IConfigurationRegistry } from '../../../../platform/configuration/common/configurationRegistry.js';
import { IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { EngineMethod, IFemSolverService, LibraryFileKind } from '../../../../platform/saengine/common/femSolver.js';
import { ISaengineProjectService } from '../../../services/saengineProject/common/saengineProject.js';
import { PYTHON_SETTING, reportPythonError, resolvePython, RESTART_ENGINE_COMMAND_ID } from './pythonRuntime.js';

/*
 * The engine as every program uses it: its Python setting, the generic request behind the data
 * panels and the ribbon's catalogue, the rule checks of the library files, and its restart.
 */

const category = localize2('saengine.category', "SAEngine");

Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration).registerConfiguration({
	id: 'saengine',
	title: localize('saengine.configurationTitle', "SAEngine"),
	type: 'object',
	properties: {
		[PYTHON_SETTING]: {
			type: 'string',
			default: '',
			// A program SAEngine starts: only from this machine's settings, never from a project's
			// .vscode/settings.json (a received project could name any program there).
			scope: ConfigurationScope.MACHINE,
			restricted: true,
			markdownDescription: localize('saengine.python.path', "Python 3.12 interpreter with the `saengine` and `opensees-studio` packages installed. When empty, an installed SAEngine uses its bundled Python (`resources/python`), and SAEngine run from the sources uses the `.venv` next to them."),
		},
	},
});

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: 'saengine.checkPythonRuntime',
			title: localize2('femCheckRuntime', "Check Python Runtime"),
			category,
			f1: true,
		});
	}

	override async run(accessor: ServicesAccessor): Promise<void> {
		const notificationService = accessor.get(INotificationService);
		const commandService = accessor.get(ICommandService);
		const python = resolvePython(accessor);
		try {
			const info = await accessor.get(IFemSolverService).getBackendInfo(python);
			notificationService.info(localize('femRuntime.ok', "SAEngine backend ready: Python {0}, OpenSeesPy {1}, opensees-studio {2} ({3}).", info.python, info.openseespy ?? '?', info.openseesStudio ?? '?', python));
		} catch (error) {
			reportPythonError(notificationService, commandService, python, error);
		}
	}
});

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: RESTART_ENGINE_COMMAND_ID,
			title: localize2('restartEngine', "Restart Engine"),
			category,
			f1: true,
		});
	}

	override async run(accessor: ServicesAccessor): Promise<void> {
		const notificationService = accessor.get(INotificationService);
		const solverService = accessor.get(IFemSolverService);
		const python = resolvePython(accessor);
		// The key is set only where Run All exists (saengineFem's runAll.ts).
		if (accessor.get(IContextKeyService).getContextKeyValue<boolean>('saengineRunAllRunning')) {
			await accessor.get(ICommandService).executeCommand('saengine.runAll.cancel'); // its step's work ends with the engine
		}
		await solverService.restartBackend(python);
		notificationService.info(localize('restartEngine.done', "The SAEngine engine was stopped; it starts again with the next request."));
	}
});

/**
 * Full rule check of a library file by the Python models, for the visual library editors.
 * Internal: the editors call it by id so they also work where no Python backend exists.
 */
CommandsRegistry.registerCommand('saengine.library.check', async (accessor, kind: LibraryFileKind, text: string, materialsText?: string) => {
	const python = resolvePython(accessor);
	return accessor.get(IFemSolverService).checkLibrary(python, kind, text, materialsText, accessor.get(ISaengineProjectService).project?.root.fsPath);
});

/**
 * U2: the input guardrails with the code pack limits of the project at `projectRoot` (default:
 * the open one) filled in, `{rules}` (`saengine.library.guardrails.resolved_rules`). Internal:
 * the project code contribution asks it when a project opens or its settings change.
 */
CommandsRegistry.registerCommand('saengine.library.limits', async (accessor, projectRoot?: string) => {
	const python = resolvePython(accessor);
	return accessor.get(IFemSolverService).engine(python, 'library/limits', { projectRoot: projectRoot ?? accessor.get(ISaengineProjectService).project?.root.fsPath });
});

/** Generic U3 RPC bridge for domain data panels in the browser workbench layer. */
CommandsRegistry.registerCommand('saengine.engine.request', async (accessor, method: EngineMethod, params?: object) => {
	const python = resolvePython(accessor);
	return accessor.get(IFemSolverService).engine(python, method, params ?? {});
});
