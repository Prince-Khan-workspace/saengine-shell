/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '../../../../nls.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IInstantiationService, ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { IFemSolverService, L12EngineMethod } from '../../../../platform/saengine/common/femSolver.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import { IOpenerService } from '../../../../platform/opener/common/opener.js';
import { IProgressService } from '../../../../platform/progress/common/progress.js';
import { IQuickInputService } from '../../../../platform/quickinput/common/quickInput.js';
import { ISecretStorageService } from '../../../../platform/secrets/common/secrets.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { ISaengineProject, ISaengineProjectService } from '../../../services/saengineProject/common/saengineProject.js';
import { ITextFileService } from '../../../services/textfile/common/textfiles.js';
import { callBackend } from './automationBackend.js';

/** The services the actions use, taken while the accessor is valid (before any await). */
export interface IServices {
	readonly notifications: INotificationService;
	readonly editors: IEditorService;
	readonly opener: IOpenerService;
	readonly progress: IProgressService;
	readonly quickInput: IQuickInputService;
	readonly textFiles: ITextFileService;
	readonly secrets: ISecretStorageService;
	readonly configuration: IConfigurationService;
	readonly project: ISaengineProject | undefined;
	call(method: L12EngineMethod, params: object): Promise<unknown>;
}

export function services(accessor: ServicesAccessor): IServices {
	const instantiationService = accessor.get(IInstantiationService);
	const femSolverService = accessor.get(IFemSolverService);
	return {
		notifications: accessor.get(INotificationService),
		editors: accessor.get(IEditorService),
		opener: accessor.get(IOpenerService),
		progress: accessor.get(IProgressService),
		quickInput: accessor.get(IQuickInputService),
		textFiles: accessor.get(ITextFileService),
		secrets: accessor.get(ISecretStorageService),
		configuration: accessor.get(IConfigurationService),
		project: accessor.get(ISaengineProjectService).project,
		call: (method, params) => callBackend(instantiationService, femSolverService, method, params),
	};
}

export function openProject(s: IServices): ISaengineProject | undefined {
	if (!s.project) {
		s.notifications.info(localize('automation.noProject', "Open a SAEngine project first."));
	}
	return s.project;
}
