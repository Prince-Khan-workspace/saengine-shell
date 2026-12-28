/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, append } from '../../../../base/browser/dom.js';
import { BaseActionViewItem } from '../../../../base/browser/ui/actionbar/actionViewItems.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { Schemas } from '../../../../base/common/network.js';
import { joinPath } from '../../../../base/common/resources.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { localize, localize2 } from '../../../../nls.js';
import { IActionViewItemService } from '../../../../platform/actions/browser/actionViewItemService.js';
import { Action2, MenuId, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { CommandsRegistry, ICommandService } from '../../../../platform/commands/common/commands.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { INotificationService, Severity } from '../../../../platform/notification/common/notification.js';
import { IOpenerService } from '../../../../platform/opener/common/opener.js';
import { IFemSolverService, ISuiteProgramLocation } from '../../../../platform/saengine/common/femSolver.js';
import { HUB_PROGRAM, programPage, SUITE_PROGRAMS, thisProgram } from '../../../../platform/saengine/common/program.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { ISaengineProjectService, partById } from '../../../services/saengineProject/common/saengineProject.js';
import { FIND_PROGRAM_COMMAND, OPEN_PROGRAM_COMMAND } from '../common/projectCommands.js';

/*
 * The way from a separate program to the others: the Hub button in the title bar and "Open in ..."
 * on the page of a part another program owns. SAEngine itself has every part and shows neither.
 */

const OPEN_HUB_COMMAND = 'saengine.suite.openHub';

function findProgram(accessor: ServicesAccessor, id: string): Promise<ISuiteProgramLocation | undefined> {
	return accessor.get(IFemSolverService).suiteProgram(id);
}

/** Opens the project in program `id`, at `partId` when SAEngine itself stands in for the program. */
async function openProgram(accessor: ServicesAccessor, id: string, partId?: string): Promise<void> {
	const solver = accessor.get(IFemSolverService);
	const openerService = accessor.get(IOpenerService);
	const notificationService = accessor.get(INotificationService);
	const project = accessor.get(ISaengineProjectService).project;
	const program = SUITE_PROGRAMS.find(p => p.id === id);
	if (!program) {
		return;
	}
	if (!await solver.suiteProgram(id)) {
		if (partId) {
			// The part's page has said so: its button reads "Get ...".
			await openerService.open(programPage(program), { openExternal: true });
			return;
		}
		notificationService.prompt(Severity.Info, localize('suite.missing', "{0} is not installed on this computer.", program.name), [{
			label: localize('suite.get', "Get {0}", program.name),
			run: () => void openerService.open(programPage(program), { openExternal: true }),
		}]);
		return;
	}
	const root = project?.root.scheme === Schemas.file ? project.root : undefined;
	const part = partId ? partById(partId) : undefined;
	const problem = await solver.startSuiteProgram({
		id,
		root: root?.fsPath,
		file: root && part?.mainFile ? joinPath(root, part.folder, part.mainFile).fsPath : undefined,
	});
	if (problem) {
		notificationService.error(problem);
	}
}

class HubTitleBarItem extends BaseActionViewItem {

	override render(container: HTMLElement): void {
		super.render(container);
		container.classList.add('saengine-hub-button');
		container.setAttribute('role', 'button');
		container.setAttribute('aria-label', this.action.label);
		const content = append(container, $('.saengine-hub-button-content'));
		append(content, $(ThemeIcon.asCSSSelector(Codicon.home)));
		append(content, $('span', undefined, localize('suite.hub', "Hub")));
	}

	protected override getTooltip(): string {
		return localize('suite.hubTooltip', "Open this project in the SAEngine Hub, which starts the other programs");
	}
}

class HubTitleBarContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.saengine.hubTitleBar';

	constructor(@IActionViewItemService actionViewItemService: IActionViewItemService) {
		super();
		this._register(actionViewItemService.register(MenuId.TitleBar, OPEN_HUB_COMMAND, (action, options) => new HubTitleBarItem(undefined, action, options)));
	}
}

if (thisProgram) {
	CommandsRegistry.registerCommand(FIND_PROGRAM_COMMAND, findProgram);
	CommandsRegistry.registerCommand(OPEN_PROGRAM_COMMAND, openProgram);

	if (thisProgram.id !== HUB_PROGRAM) {
		registerAction2(class extends Action2 {
			constructor() {
				super({
					id: OPEN_HUB_COMMAND,
					title: localize2('suite.openHub', "Open the SAEngine Hub"),
					category: localize2('saengine.category', "SAEngine"),
					f1: true,
					icon: Codicon.home,
					menu: { id: MenuId.TitleBar, group: 'navigation', order: -2 },
				});
			}

			override run(accessor: ServicesAccessor): Promise<void> {
				return accessor.get(ICommandService).executeCommand(OPEN_PROGRAM_COMMAND, HUB_PROGRAM);
			}
		});
		registerWorkbenchContribution2(HubTitleBarContribution.ID, HubTitleBarContribution, WorkbenchPhase.BlockStartup);
	}
}
