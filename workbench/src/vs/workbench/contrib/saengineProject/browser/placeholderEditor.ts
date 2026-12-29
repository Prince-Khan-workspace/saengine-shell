/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/saengineTokens.css';
import './media/placeholderEditor.css';
import { $, addDisposableListener, append, clearNode, Dimension, EventType } from '../../../../base/browser/dom.js';
import { CancellationToken } from '../../../../base/common/cancellation.js';
import { DisposableStore } from '../../../../base/common/lifecycle.js';
import { isEqual, joinPath } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { ITextModel } from '../../../../editor/common/model.js';
import { ITextModelService } from '../../../../editor/common/services/resolverService.js';
import { localize } from '../../../../nls.js';
import { CommandsRegistry, ICommandService } from '../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IEditorOptions } from '../../../../platform/editor/common/editor.js';
import type { ISuiteProgramLocation } from '../../../../platform/saengine/common/femSolver.js';
import { programOfPart, showsPart, thisProgram } from '../../../../platform/saengine/common/program.js';
import { IStorageService } from '../../../../platform/storage/common/storage.js';
import { ITelemetryService } from '../../../../platform/telemetry/common/telemetry.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { EditorPane } from '../../../browser/parts/editor/editorPane.js';
import { DEFAULT_EDITOR_ASSOCIATION, IEditorOpenContext } from '../../../common/editor.js';
import { IEditorGroup } from '../../../services/editor/common/editorGroupsService.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { DEVELOPER_MODE_SETTING } from '../../../services/saengineProject/common/developerMode.js';
import { isPlaceholder, ISaenginePartStatusService } from '../../../services/saengineProject/common/partStatus.js';
import { ALL_PARTS, ISaengineProjectService, partById } from '../../../services/saengineProject/common/saengineProject.js';
import { CHOOSE_CODE_PACK_COMMAND, FIND_PROGRAM_COMMAND, OPEN_PROGRAM_COMMAND } from '../common/projectCommands.js';
import { partName, stateClass, stateText } from './projectParts.js';
import { PlaceholderEditorInput } from './placeholderEditorInput.js';

/**
 * The parts whose editors are not built yet, with the one sentence their page says. A part
 * leaves this list when its editor arrives (that editor registers for the part's main file).
 * Every part has its editor now (7 MEP was the last); the page stays for parts added later.
 */
export const PLACEHOLDER_PARTS: readonly { readonly part: string; readonly description: () => string }[] = [];

/** The parts whose main file opens on this page: those, and the ones another program owns. */
export const PAGE_PARTS: readonly string[] = [
	...PLACEHOLDER_PARTS.map(p => p.part),
	...ALL_PARTS.filter(p => p.mainFile && !showsPart(thisProgram, p.id)).map(p => p.id),
];

/** What a part's main file holds, for the page. */
function fileState(text: string | undefined, part: string): 'placeholder' | 'data' {
	if (text === undefined || !text.trim()) {
		return 'placeholder';
	}
	try {
		const value = JSON.parse(text);
		return typeof value === 'object' && value !== null && !Array.isArray(value) && isPlaceholder(value, part) ? 'placeholder' : 'data';
	} catch {
		return 'data';
	}
}

/**
 * The calm page of a part that is not built yet: its number and name and one sentence of what
 * it will hold. Developer mode adds "Open as JSON"; a file that already holds data (written by
 * hand or a later version) says so and always offers it, so nothing in it is out of reach.
 *
 * In a separate program it is also the page of a part another program owns: how far the part is,
 * and the way to open it there.
 */
export class PlaceholderEditor extends EditorPane {

	static readonly ID = PlaceholderEditorInput.EDITOR_ID;

	private container!: HTMLElement;
	private model: ITextModel | undefined;
	private link: HTMLElement | undefined;
	private readonly inputDisposables = this._register(new DisposableStore());
	private readonly renderDisposables = this._register(new DisposableStore());

	constructor(
		group: IEditorGroup,
		@ITelemetryService telemetryService: ITelemetryService,
		@IThemeService themeService: IThemeService,
		@IStorageService storageService: IStorageService,
		@ISaengineProjectService private readonly projectService: ISaengineProjectService,
		@ITextModelService private readonly textModelService: ITextModelService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IEditorService private readonly editorService: IEditorService,
		@ICommandService private readonly commandService: ICommandService,
		@ISaenginePartStatusService private readonly statusService: ISaenginePartStatusService,
	) {
		super(PlaceholderEditor.ID, group, telemetryService, themeService, storageService);
		this._register(this.configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration(DEVELOPER_MODE_SETTING)) {
				this.render();
			}
		}));
		this._register(this.projectService.onDidChangeProject(() => this.render()));
		this._register(this.statusService.onDidChange(() => {
			if (this.isForeign()) {
				this.render();
			}
		}));
	}

	protected createEditor(parent: HTMLElement): void {
		this.container = append(parent, $('.saengine-placeholder', { tabIndex: -1 }));
	}

	override async setInput(input: PlaceholderEditorInput, options: IEditorOptions | undefined, context: IEditorOpenContext, token: CancellationToken): Promise<void> {
		await super.setInput(input, options, context, token);
		this.inputDisposables.clear();
		this.model = undefined;
		this.render();
		try {
			const reference = await this.textModelService.createModelReference(input.resource);
			if (token.isCancellationRequested || this.input !== input) {
				reference.dispose();
				return;
			}
			this.inputDisposables.add(reference);
			this.model = reference.object.textEditorModel;
			this.inputDisposables.add(this.model.onDidChangeContent(() => this.render()));
		} catch {
			// A missing file is the same as the placeholder: the project service recreates it.
		}
		this.render();
	}

	override clearInput(): void {
		this.inputDisposables.clear();
		this.renderDisposables.clear();
		this.model = undefined;
		super.clearInput();
	}

	override layout(dimension: Dimension): void {
		this.container.style.width = `${dimension.width}px`;
		this.container.style.height = `${dimension.height}px`;
	}

	override focus(): void {
		super.focus();
		(this.link ?? this.container).focus();
	}

	private isForeign(): boolean {
		return this.input instanceof PlaceholderEditorInput && !showsPart(thisProgram, this.input.part);
	}

	private render(): void {
		const input = this.input as PlaceholderEditorInput | undefined;
		if (!input || !this.container) {
			return;
		}
		this.renderDisposables.clear();
		this.link = undefined;
		clearNode(this.container);
		const part = partById(input.part);
		const index = this.projectService.parts.findIndex(p => p.id === input.part);
		const page = append(this.container, $('.page'));
		const heading = append(page, $('h1'));
		if (index >= 0) {
			append(heading, $('span.number', undefined, String(index + 1)));
		}
		append(heading, $('span.name', undefined, part ? partName(part) : input.part));
		if (this.isForeign()) {
			this.renderForeign(page, input);
			return;
		}
		const description = PLACEHOLDER_PARTS.find(p => p.part === input.part)?.description();
		if (description) {
			append(page, $('p.description', undefined, description));
		}

		const hasData = fileState(this.model && !this.model.isDisposed() ? this.model.getValue() : undefined, input.part) === 'data';
		if (hasData) {
			append(page, $('p.note', undefined, localize('placeholder.hasData', "This file already holds data that this version cannot show yet.")));
		}
		if (hasData || this.configurationService.getValue<boolean>(DEVELOPER_MODE_SETTING) === true) {
			this.link = this.renderLink(page, localize('placeholder.openJson', "Open as JSON"), () => this.openAsJson(input));
		}
	}

	private renderLink(page: HTMLElement, label: string, run: () => Promise<unknown>): HTMLElement {
		const link = append(page, $<HTMLAnchorElement>('a.open-json', { role: 'button', tabIndex: 0 }, label));
		this.renderDisposables.add(addDisposableListener(link, EventType.CLICK, () => void run()));
		this.renderDisposables.add(addDisposableListener(link, EventType.KEY_DOWN, e => {
			if (e.key === 'Enter' || e.key === ' ') {
				e.preventDefault();
				void run();
			}
		}));
		return link;
	}

	/** The page of a part another program owns. */
	private renderForeign(page: HTMLElement, input: PlaceholderEditorInput): void {
		const owner = programOfPart(input.part);
		const status = this.statusService.statuses.find(s => s.part === input.part);
		append(page, $('p.state', undefined, $(`span.sa-state-dot.${stateClass(status?.state)}`), stateText(status)));
		append(page, $('p.description', undefined, localize('placeholder.foreign', "This part is made in {0}. {1} reads it but does not change it.", owner?.name ?? 'SAEngine', thisProgram!.name)));
		if (owner && CommandsRegistry.getCommand(OPEN_PROGRAM_COMMAND)) {
			const button = this.link = append(page, $<HTMLButtonElement>('button.open-in', { type: 'button' }, localize('placeholder.openIn', "Open in {0}", owner.name)));
			this.renderDisposables.add(addDisposableListener(button, EventType.CLICK, () => void this.commandService.executeCommand(OPEN_PROGRAM_COMMAND, owner.id, input.part)));
			void this.commandService.executeCommand<ISuiteProgramLocation>(FIND_PROGRAM_COMMAND, owner.id).then(found => {
				button.textContent = found ? localize('placeholder.openIn', "Open in {0}", found.name) : localize('placeholder.get', "Get {0}", owner.name);
			});
		}
		const links = append(page, $('.links'));
		if (input.part === 'settings' && CommandsRegistry.getCommand(CHOOSE_CODE_PACK_COMMAND)) {
			this.renderLink(links, localize('placeholder.codePack', "Choose Design Code..."), () => this.commandService.executeCommand(CHOOSE_CODE_PACK_COMMAND));
		}
		if (partById(input.part)?.mainFile) {
			const link = this.renderLink(links, localize('placeholder.viewJson', "View as JSON"), () => this.openAsJson(input));
			this.link ??= link;
		}
	}

	/** Shows the file in the text editor, in place of this page. */
	private async openAsJson(input: PlaceholderEditorInput): Promise<void> {
		await this.editorService.replaceEditors([{
			editor: input,
			replacement: { resource: input.resource, options: { override: DEFAULT_EDITOR_ASSOCIATION.id, pinned: true } },
		}], this.group);
	}
}

/** The id of the part whose main file `resource` is, among the parts this page stands in for. */
export function placeholderPartOf(resource: URI | undefined, root: URI | undefined): string | undefined {
	if (!resource || !root) {
		return undefined;
	}
	for (const part of PAGE_PARTS) {
		const definition = partById(part);
		if (definition?.mainFile && isEqual(resource, joinPath(root, definition.folder, definition.mainFile))) {
			return part;
		}
	}
	return undefined;
}
