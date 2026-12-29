/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer } from '../../../../base/common/buffer.js';
import { MarkdownString } from '../../../../base/common/htmlContent.js';
import { Disposable, DisposableStore, toDisposable } from '../../../../base/common/lifecycle.js';
import { Schemas } from '../../../../base/common/network.js';
import { basename, joinPath, relativePath } from '../../../../base/common/resources.js';
import { hasKey } from '../../../../base/common/types.js';
import { URI } from '../../../../base/common/uri.js';
import { localize } from '../../../../nls.js';
import { FileOperationError, FileOperationResult, IFileService, IWriteFileOptions } from '../../../../platform/files/common/files.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import { IProductService } from '../../../../platform/product/common/productService.js';
import { isUnstarted } from '../../../services/saengineProject/common/partStatus.js';
import { editableValues, ISaengineProgram, otherChanges, otherFirstValues, ownsPart, programOf, programOfPart } from '../../../../platform/saengine/common/program.js';
import { IProjectStoreService, isNewerFormat, isStoreFile, IStoreFile, newerFormatMessage, PROJECT_STORE_FILES, projectFileWriter, StoreBase } from '../../../../platform/saengine/common/projectStore.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { IFilesConfigurationService } from '../../../services/filesConfiguration/common/filesConfigurationService.js';
import { IProjectPart, ISaengineProject, ISaengineProjectService, partName, partOfFile } from '../../../services/saengineProject/common/saengineProject.js';
import { resolvePython } from './pythonRuntime.js';

/**
 * Keeps the open project's store open and sends the saves of its part files there, so that this
 * window and the other programs that have the project open never overwrite each other's work
 * (docs/project-store.md). A file from a newer program can be read here but not changed, and so
 * can the files of the parts this program does not own.
 */
export class ProjectStoreContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.saengineProjectStore';

	private readonly open = this._register(new DisposableStore());
	private root: URI | undefined;
	private readonly newer = new Set<string>();
	private warned = false;
	private readonly program: ISaengineProgram | undefined;

	constructor(
		@IProjectStoreService private readonly storeService: IProjectStoreService,
		@ISaengineProjectService private readonly projectService: ISaengineProjectService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@INotificationService private readonly notificationService: INotificationService,
		@IFilesConfigurationService private readonly filesConfigurationService: IFilesConfigurationService,
		@IFileService private readonly fileService: IFileService,
		@IProductService productService: IProductService,
	) {
		super();
		this.program = programOf(productService);
		const writer = {
			handles: (resource: URI) => this.pathOf(resource) !== undefined || this.foreignPart(resource) !== undefined,
			checkRemove: (resource: URI) => this.checkRemove(resource),
			write: (resource: URI, content: VSBuffer, base: StoreBase, options?: IWriteFileOptions) => this.write(resource, content, base, options),
		};
		projectFileWriter.current = writer;
		this._register(toDisposable(() => {
			if (projectFileWriter.current === writer) {
				projectFileWriter.current = undefined;
			}
		}));
		this._register(this.projectService.onDidChangeProject(project => this.setProject(project)));
		this.setProject(this.projectService.project);
	}

	private setProject(project: ISaengineProject | undefined): void {
		const root = project?.root.scheme === Schemas.file ? project.root : undefined;
		if (root?.toString() === this.root?.toString()) {
			return;
		}
		this.open.clear();
		this.newer.clear();
		this.warned = false;
		this.root = root;
		if (root) {
			this.lockForeignFiles(root);
			this.open.add(this.storeService.onDynamicDidChangeProject({ python: this.python(), root: root.fsPath })(change => {
				for (const file of change.files) {
					this.checkFormat(root, file);
				}
			}));
		}
	}

	private python(): string {
		return this.instantiationService.invokeFunction(resolvePython);
	}

	/** The path in the open project of a file only the store writes. */
	private pathOf(resource: URI): string | undefined {
		const path = this.root && resource.scheme === Schemas.file ? relativePath(this.root, resource) : undefined;
		return path && isStoreFile(path) ? path : undefined;
	}

	/** The part `resource` belongs to, when another program owns it. Exports take every program's output. */
	private foreignPart(resource: URI): IProjectPart | undefined {
		const path = this.program && this.root && resource.scheme === Schemas.file ? relativePath(this.root, resource) : undefined;
		const part = path ? partOfFile(path) : undefined;
		return part && part.id !== 'exports' && !ownsPart(this.program, part.id) ? part : undefined;
	}

	/** Another program's part file, or the folder of its part, is not deleted, moved or replaced here. */
	private checkRemove(resource: URI): void {
		// The folder as a file in it, which is what tells its part.
		const part = this.foreignPart(resource) ?? this.foreignPart(joinPath(resource, 'any'));
		if (part) {
			throw new FileOperationError(this.foreignMessage(part), FileOperationResult.FILE_OTHER_ERROR);
		}
	}

	private foreignMessage(part: IProjectPart): string {
		return localize('projectStore.foreign', "{0} can only be read in {1}. Open the project in {2} to change it.", partName(part), this.program!.name, programOfPart(part.id)?.name ?? 'SAEngine');
	}

	/** The other parts' files open read-only, but for those with a value this program may change. */
	private lockForeignFiles(root: URI): void {
		for (const path of PROJECT_STORE_FILES) {
			const resource = joinPath(root, ...path.split('/'));
			const part = this.foreignPart(resource);
			if (part && !editableValues(this.program, part.id).length) {
				void this.filesConfigurationService.updateReadonly(resource, new MarkdownString(this.foreignMessage(part)));
			}
		}
	}

	/**
	 * Refuses a change of another program's part. A missing file may be created, and in an existing
	 * one the single values this program may change. Returns the state of the file the change was
	 * compared with: the save must be made from that and nothing later.
	 */
	private async checkOwner(part: IProjectPart, resource: URI, content: VSBuffer, base: StoreBase, options: IWriteFileOptions | undefined): Promise<StoreBase> {
		if (base === 'absent' || !await this.fileService.exists(resource)) {
			return 'absent';
		}
		const allowed = editableValues(this.program, part.id);
		if (allowed.length && basename(resource) === part.mainFile) {
			const current = await this.fileService.readFile(resource);
			const text = current.value.toString();
			// A part nobody has started yet holds its name only: the first program to work on it writes the rest.
			const others = isUnstarted(text, part.id) ? otherFirstValues(content.toString(), allowed) : otherChanges(text, content.toString(), allowed);
			if (others && !others.length) {
				return base === 'any' ? { mtime: current.mtime, size: current.size } : base;
			}
			if (base !== 'any' && (base.mtime !== current.mtime || base.size !== current.size)) {
				// Not this program's change: another one has saved meanwhile.
				throw new FileOperationError(localize('projectStore.changed', "{0} was changed by another program.", basename(resource)), FileOperationResult.FILE_MODIFIED_SINCE, options);
			}
			if (others) {
				throw new FileOperationError(localize('projectStore.foreignValues', "{0} may not change {1} in {2}.", this.program!.name, others.join(', '), partName(part)), FileOperationResult.FILE_OTHER_ERROR, options);
			}
		}
		throw new FileOperationError(this.foreignMessage(part), FileOperationResult.FILE_OTHER_ERROR, options);
	}

	private async write(resource: URI, content: VSBuffer, base: StoreBase, options: IWriteFileOptions | undefined): Promise<{ readonly mtime: number; readonly size: number } | undefined> {
		const foreign = this.foreignPart(resource);
		if (foreign) {
			base = await this.checkOwner(foreign, resource, content, base, options);
		}
		const root = this.root;
		const path = this.pathOf(resource);
		if (!root || !path) {
			return undefined;
		}
		const result = await this.storeService.save(this.python(), root.fsPath, path, content, base, options?.unlock);
		if (!hasKey(result, { error: true })) {
			return { mtime: result.file.mtime, size: result.file.size };
		}
		const { code, message } = result.error;
		if (code === 'unavailable') {
			// Better a save as before the store than none: the engineer is told what it means.
			if (!this.warned) {
				this.warned = true;
				this.notificationService.warn(localize('projectStore.direct', "The project store could not be started, so this project is saved directly. Do not open it in another program at the same time. {0}", message));
			}
			return undefined;
		}
		throw new FileOperationError(message, code === 'conflict' ? FileOperationResult.FILE_MODIFIED_SINCE :
			code === 'write-locked' ? FileOperationResult.FILE_WRITE_LOCKED : FileOperationResult.FILE_OTHER_ERROR, options);
	}

	private checkFormat(root: URI, file: IStoreFile): void {
		const resource = joinPath(root, ...file.path.split('/'));
		if (isNewerFormat(file)) {
			if (!this.newer.has(file.path)) {
				this.newer.add(file.path);
				const message = newerFormatMessage(basename(resource));
				void this.filesConfigurationService.updateReadonly(resource, new MarkdownString(message));
				this.notificationService.warn(message);
			}
		} else if (this.newer.delete(file.path)) {
			void this.filesConfigurationService.updateReadonly(resource, 'reset');
			this.lockForeignFiles(root);
		}
	}
}

registerWorkbenchContribution2(ProjectStoreContribution.ID, ProjectStoreContribution, WorkbenchPhase.BlockRestore);
