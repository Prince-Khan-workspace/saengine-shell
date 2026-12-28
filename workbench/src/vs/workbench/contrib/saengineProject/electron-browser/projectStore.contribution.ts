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
import { FileOperationError, FileOperationResult, IWriteFileOptions } from '../../../../platform/files/common/files.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import { IProjectStoreService, isNewerFormat, isStoreFile, IStoreFile, newerFormatMessage, projectFileWriter, StoreBase } from '../../../../platform/saengine/common/projectStore.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { IFilesConfigurationService } from '../../../services/filesConfiguration/common/filesConfigurationService.js';
import { ISaengineProject, ISaengineProjectService } from '../../../services/saengineProject/common/saengineProject.js';
import { FemAnalysisRunner } from '../../saengineFem/electron-browser/femAnalysisRunner.js';

/**
 * Keeps the open project's store open and sends the saves of its part files there, so that this
 * window and the other programs that have the project open never overwrite each other's work
 * (docs/project-store.md). A file from a newer program can be read here but not changed.
 */
class ProjectStoreContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.saengineProjectStore';

	private readonly open = this._register(new DisposableStore());
	private root: URI | undefined;
	private readonly newer = new Set<string>();
	private warned = false;

	constructor(
		@IProjectStoreService private readonly storeService: IProjectStoreService,
		@ISaengineProjectService private readonly projectService: ISaengineProjectService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@INotificationService private readonly notificationService: INotificationService,
		@IFilesConfigurationService private readonly filesConfigurationService: IFilesConfigurationService,
	) {
		super();
		const writer = {
			handles: (resource: URI) => this.pathOf(resource) !== undefined,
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
			this.open.add(this.storeService.onDynamicDidChangeProject({ python: this.python(), root: root.fsPath })(change => {
				for (const file of change.files) {
					this.checkFormat(root, file);
				}
			}));
		}
	}

	private python(): string {
		return this.instantiationService.createInstance(FemAnalysisRunner).resolvePython();
	}

	/** The path in the open project of a file only the store writes. */
	private pathOf(resource: URI): string | undefined {
		const path = this.root && resource.scheme === Schemas.file ? relativePath(this.root, resource) : undefined;
		return path && isStoreFile(path) ? path : undefined;
	}

	private async write(resource: URI, content: VSBuffer, base: StoreBase, options: IWriteFileOptions | undefined): Promise<{ readonly mtime: number; readonly size: number } | undefined> {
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
		}
	}
}

registerWorkbenchContribution2(ProjectStoreContribution.ID, ProjectStoreContribution, WorkbenchPhase.BlockRestore);
