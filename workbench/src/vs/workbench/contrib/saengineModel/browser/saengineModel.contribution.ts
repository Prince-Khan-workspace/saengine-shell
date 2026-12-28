/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../../base/common/codicons.js';
import { localize, localize2 } from '../../../../nls.js';
import { SyncDescriptor } from '../../../../platform/instantiation/common/descriptors.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { registerIcon } from '../../../../platform/theme/common/iconRegistry.js';
import { ViewPaneContainer } from '../../../browser/parts/views/viewPaneContainer.js';
import { registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { Extensions as ViewExtensions, IViewContainersRegistry, IViewsRegistry, ViewContainerLocation } from '../../../common/views.js';
import { ModelExplorerView } from './modelExplorerView.js';
import { ModifierProblemsContribution } from './modifierProblemsContribution.js';
import { ProjectOpenContext } from './projectState.contribution.js';

const VIEW_CONTAINER_ID = 'workbench.view.saengine.model';

/** The project sidebar (saengineNavigator.contribution.ts): the parts, then the model tree. */
const PROJECT_VIEW_CONTAINER_ID = 'workbench.view.saengine.project';

const modelViewIcon = registerIcon('saengine-model-view-icon', Codicon.symbolStructure, localize('modelViewIcon', "View icon of the SAEngine model views."));
const explorerViewIcon = registerIcon('saengine-model-explorer-view-icon', Codicon.listTree, localize('modelExplorerViewIcon', "View icon of the Model Explorer."));

const viewContainers = Registry.as<IViewContainersRegistry>(ViewExtensions.ViewContainersRegistry);
const viewsRegistry = Registry.as<IViewsRegistry>(ViewExtensions.ViewsRegistry);

/*
 * The model tree lives in the project sidebar, under the parts, collapsed until opened: it
 * selects members for the Floor Plan, BIM and the analysis wherever they are open. The selection's
 * properties show in the Properties panel on the right (propertiesView.ts: the active editor's
 * own properties, the one place for them); the "Model" container only holds the tree when the
 * project sidebar is missing.
 */
const modelContainer = viewContainers.registerViewContainer({
	id: VIEW_CONTAINER_ID,
	title: localize2('model', "Model"),
	icon: modelViewIcon,
	order: 2,
	hideIfEmpty: true,
	ctorDescriptor: new SyncDescriptor(ViewPaneContainer, [VIEW_CONTAINER_ID, { mergeViewWithContainerWhenSingleView: false }]),
	storageId: VIEW_CONTAINER_ID,
}, ViewContainerLocation.Sidebar);

function registerExplorer(): void {
	const projectContainer = viewContainers.get(PROJECT_VIEW_CONTAINER_ID);
	viewsRegistry.registerViews([{
		id: ModelExplorerView.ID,
		name: localize2('modelExplorer', "Model Explorer"),
		containerIcon: explorerViewIcon,
		ctorDescriptor: new SyncDescriptor(ModelExplorerView),
		when: ProjectOpenContext,
		canMoveView: true,
		canToggleVisibility: true,
		collapsed: true,
		// Opened, it takes a third of the sidebar: the Parts list above keeps most of it at 1366×768.
		weight: 10,
		order: 10,
	}], projectContainer ?? modelContainer);
}

// The project sidebar is registered by the project contribution; it may load after this one.
if (viewContainers.get(PROJECT_VIEW_CONTAINER_ID)) {
	registerExplorer();
} else {
	const listener = viewContainers.onDidRegister(({ viewContainer }) => {
		if (viewContainer.id === PROJECT_VIEW_CONTAINER_ID) {
			listener.dispose();
			registerExplorer();
		}
	});
}

registerWorkbenchContribution2(ModifierProblemsContribution.ID, ModifierProblemsContribution, WorkbenchPhase.AfterRestored);
