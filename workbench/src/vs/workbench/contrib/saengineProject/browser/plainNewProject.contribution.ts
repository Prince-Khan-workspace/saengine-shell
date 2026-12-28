/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer } from '../../../../base/common/buffer.js';
import { toErrorMessage } from '../../../../base/common/errorMessage.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { applyEdits, setProperty } from '../../../../base/common/jsonEdit.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { joinPath } from '../../../../base/common/resources.js';
import { localize, localize2 } from '../../../../nls.js';
import { Action2, MenuId, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { CommandsRegistry, ICommandService } from '../../../../platform/commands/common/commands.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { IInstantiationService, ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import { IQuickInputService, IQuickPickItem } from '../../../../platform/quickinput/common/quickInput.js';
import { mayChange, ownsPart, thisProgram } from '../../../../platform/saengine/common/program.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { DEFAULT_CODE_PACK_ID } from '../../../services/saengineProject/common/activeCodePack.js';
import { ISaengineProjectService, partById } from '../../../services/saengineProject/common/saengineProject.js';
import { CHOOSE_CODE_PACK_COMMAND, NEW_PROJECT_COMMAND } from '../common/projectCommands.js';
import { PROJECT_MENU } from './projectMenu.js';
import { ProjectOpener } from './projectOpener.js';

/*
 * New Project of a program without the New Project wizard (which generates a building with the
 * engine): a name, the design code and a folder. And the design code of an open project, in a
 * program that may change that one value of the settings.
 */

interface ICodePackPick extends IQuickPickItem {
	readonly id: string;
}

/** The design codes in the answer of `saengine.codes.list` that can be chosen. */
export function codePackPicks(answer: unknown, current: string): ICodePackPick[] {
	const packs = Array.isArray(answer) ? answer as { readonly id?: unknown; readonly name?: unknown; readonly region?: unknown; readonly usable?: unknown; readonly effective?: unknown }[] : [];
	return packs
		.filter(pack => typeof pack?.id === 'string' && pack.usable !== false && pack.effective !== false)
		.map(pack => ({ id: String(pack.id), label: typeof pack.name === 'string' && pack.name ? pack.name : String(pack.id), description: typeof pack.region === 'string' ? pack.region : undefined, picked: pack.id === current }));
}

/**
 * Asks for the design code; undefined when cancelled. With nothing to choose from it is `current`,
 * and `failed` is told why the design codes could not be read, or undefined when there is no other.
 */
export async function pickCodePack(accessor: ServicesAccessor, title: string, current: string, root: string | undefined, nothingToChoose: (failed: string | undefined) => void): Promise<string | undefined> {
	const commandService = accessor.get(ICommandService);
	const quickInputService = accessor.get(IQuickInputService);
	let answer: unknown;
	let failed: string | undefined;
	try {
		answer = await commandService.executeCommand('saengine.codes.list', { root });
	} catch (error) {
		failed = toErrorMessage(error);
	}
	const packs = codePackPicks(answer, current);
	if (packs.length < 2) {
		nothingToChoose(failed);
		return current;
	}
	const picked = await quickInputService.pick(packs, { title, placeHolder: localize('plainNew.code', "Design code"), activeItem: packs.find(pack => pack.picked) });
	return picked?.id;
}

async function newProject(accessor: ServicesAccessor): Promise<void> {
	const instantiationService = accessor.get(IInstantiationService);
	const quickInputService = accessor.get(IQuickInputService);
	const notificationService = accessor.get(INotificationService);
	const opener = instantiationService.createInstance(ProjectOpener);
	const title = localize('plainNew.title', "New Project");
	const name = await quickInputService.input({
		title,
		prompt: localize('plainNew.name', "Project name"),
		ignoreFocusLost: true,
		validateInput: async value => opener.validateDisplayName(value),
	});
	if (!name?.trim()) {
		return;
	}
	const codePack = await instantiationService.invokeFunction(pickCodePack, title, DEFAULT_CODE_PACK_ID, undefined, failed => {
		if (failed) {
			notificationService.warn(localize('plainNew.codesFailed', "The design codes could not be read, so the project takes the default one. {0}", failed));
		}
	});
	const location = codePack && await opener.browseForLocation(await opener.defaultLocation());
	if (codePack && location) {
		await opener.createAndOpen(location, name, 'building', { codePack });
	}
}

/** Writes the chosen design code into the settings of the open project, and nothing else. */
async function chooseCodePack(accessor: ServicesAccessor): Promise<void> {
	const fileService = accessor.get(IFileService);
	const instantiationService = accessor.get(IInstantiationService);
	const notificationService = accessor.get(INotificationService);
	const project = accessor.get(ISaengineProjectService).project;
	const part = partById('settings');
	if (!project || !part?.mainFile) {
		return;
	}
	const file = joinPath(project.root, part.folder, part.mainFile);
	const settings = await fileService.readFile(file);
	const text = settings.value.toString();
	const current = JSON.parse(text).codePack ?? DEFAULT_CODE_PACK_ID;
	const chosen = await instantiationService.invokeFunction(pickCodePack, localize('codePack.title', "Design Code of the Project"), current, project.root.fsPath, failed => failed
		? notificationService.error(localize('codePack.failed', "The design codes could not be read: {0}", failed))
		: notificationService.info(localize('codePack.onlyOne', "No other design code is installed.")));
	if (!chosen || chosen === current) {
		return;
	}
	const changed = applyEdits(text, setProperty(text, ['codePack'], chosen, { insertSpaces: false, tabSize: 4, eol: text.includes('\r\n') ? '\r\n' : '\n' }));
	await fileService.writeFile(file, VSBuffer.fromString(changed), { mtime: settings.mtime, etag: settings.etag });
}

/** Runs once every program of the build has registered its commands. */
class PlainNewProjectContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.saengine.plainNewProject';

	constructor() {
		super();
		if (!CommandsRegistry.getCommand(NEW_PROJECT_COMMAND)) {
			this._register(registerAction2(class extends Action2 {
				constructor() {
					super({
						id: NEW_PROJECT_COMMAND,
						title: localize2('plainNew.command', "New Project..."),
						category: localize2('saengine.category', "SAEngine"),
						f1: true,
						icon: Codicon.newFolder,
						menu: [
							{ id: MenuId.MenubarFileMenu, group: '1_new', order: 0 },
							{ id: PROJECT_MENU, group: '1_project', order: 5 },
						],
					});
				}

				override run(accessor: ServicesAccessor): Promise<void> {
					return newProject(accessor);
				}
			}));
		}
		if (!ownsPart(thisProgram, 'settings') && mayChange(thisProgram, 'settings', ['codePack'])) {
			this._register(CommandsRegistry.registerCommand(CHOOSE_CODE_PACK_COMMAND, chooseCodePack));
		}
	}
}

registerWorkbenchContribution2(PlainNewProjectContribution.ID, PlainNewProjectContribution, WorkbenchPhase.BlockStartup);
