/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../base/common/lifecycle.js';
import { localize } from '../../../../nls.js';
import { IContextKeyService, RawContextKey } from '../../../../platform/contextkey/common/contextkey.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { ISaengineProjectService } from '../../../services/saengineProject/common/saengineProject.js';
import { ProjectCodeStiffnessContribution } from './projectCodeStiffness.js';
import './propertiesView.js';

/*
 * What the screens of every program need from the model's folder: whether a project is open, the
 * project's display units and code pack, and the Properties panel. The Model Explorer is not part
 * of it (saengineModel.contribution.ts), so a program that does not show the model loads this file
 * alone.
 */

/** True while a SAEngine project is open. */
export const ProjectOpenContext = new RawContextKey<boolean>('saengineProjectOpen', false, localize('saengineProjectOpen', "Whether a SAEngine project is open"));

/** Keeps `saengineProjectOpen` in step with the project service. */
export class ProjectOpenContextContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.saengine.projectOpenContext';

	constructor(
		@ISaengineProjectService projectService: ISaengineProjectService,
		@IContextKeyService contextKeyService: IContextKeyService,
	) {
		super();
		const key = ProjectOpenContext.bindTo(contextKeyService);
		key.set(!!projectService.project);
		this._register(projectService.onDidChangeProject(project => key.set(!!project)));
	}
}

registerWorkbenchContribution2(ProjectOpenContextContribution.ID, ProjectOpenContextContribution, WorkbenchPhase.BlockRestore);

registerWorkbenchContribution2(ProjectCodeStiffnessContribution.ID, ProjectCodeStiffnessContribution, WorkbenchPhase.AfterRestored);
