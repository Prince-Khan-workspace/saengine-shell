/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join } from '../../../../base/common/path.js';
import { isWindows } from '../../../../base/common/platform.js';
import { localize } from '../../../../nls.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { INotificationService, Severity } from '../../../../platform/notification/common/notification.js';
import { INativeWorkbenchEnvironmentService } from '../../../services/environment/electron-browser/environmentService.js';

/*
 * The Python that runs the engine. Every program starts it, so finding it belongs to none of them.
 */

export const PYTHON_SETTING = 'saengine.python.path';
/** Stops the engine; the next request starts a new one. */
export const RESTART_ENGINE_COMMAND_ID = 'saengine.restartEngine';

/**
 * The interpreter set in `saengine.python.path`; else, in an installed build, the Python
 * bundled by the installer at `<install>/resources/python` (the app root is
 * `<install>/resources/app`); else, running from sources, the repository `.venv` next to the
 * workbench folder. The renderer cannot check files, so the layout decides: an installed
 * build always carries its bundled Python (scripts/build-installer.ps1).
 */
export function pythonPath(configurationService: IConfigurationService, environmentService: INativeWorkbenchEnvironmentService): string {
	const configured = configurationService.getValue<string>(PYTHON_SETTING)?.trim();
	if (configured) {
		return configured;
	}
	if (environmentService.isBuilt) {
		const bundled = join(environmentService.appRoot, '..', 'python');
		return isWindows ? join(bundled, 'python.exe') : join(bundled, 'bin', 'python3');
	}
	const venv = join(environmentService.appRoot, '..', '.venv');
	return isWindows ? join(venv, 'Scripts', 'python.exe') : join(venv, 'bin', 'python');
}

/** {@link pythonPath} for a command: call it before the command's first await. */
export function resolvePython(accessor: ServicesAccessor): string {
	return pythonPath(accessor.get(IConfigurationService), accessor.get(INativeWorkbenchEnvironmentService));
}

/** Says that the engine did not answer, with a way to the setting. */
export function reportPythonError(notificationService: INotificationService, commandService: ICommandService, python: string, error: unknown): void {
	notificationService.notify({
		severity: Severity.Error,
		message: localize('femRuntime.failed', "The SAEngine Python backend is not available ({0}): {1}. Set \"{2}\" to a Python 3.12 interpreter with saengine installed.", python, error instanceof Error ? error.message : String(error), PYTHON_SETTING),
		actions: {
			primary: [{
				id: 'saengine.fem.openPythonSetting',
				label: localize('femRuntime.openSetting', "Open Setting"),
				tooltip: '',
				class: undefined,
				enabled: true,
				run: () => commandService.executeCommand('workbench.action.openSettings', PYTHON_SETTING),
			}],
		},
	});
}
