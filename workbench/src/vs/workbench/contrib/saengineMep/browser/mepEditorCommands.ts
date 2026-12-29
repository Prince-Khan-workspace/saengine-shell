/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ThemeIcon } from '../../../../base/common/themables.js';
import { joinPath } from '../../../../base/common/resources.js';
import { localize2 } from '../../../../nls.js';
import { Action2, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { ContextKeyExpr } from '../../../../platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { ISaengineProjectService, partById } from '../../../services/saengineProject/common/saengineProject.js';
import { MepEditor } from './mepEditor.js';

/*
 * Commands of the MEP editor: each opens the project's 07 MEP and acts on its editor.
 */

export async function activeMepEditor(accessor: ServicesAccessor): Promise<MepEditor | undefined> {
	const editorService = accessor.get(IEditorService);
	if (editorService.activeEditorPane instanceof MepEditor) {
		return editorService.activeEditorPane;
	}
	const project = accessor.get(ISaengineProjectService).project;
	const part = partById('mep');
	if (!project || !part?.mainFile) {
		return undefined;
	}
	const pane = await editorService.openEditor({ resource: joinPath(project.root, part.folder, part.mainFile), options: { pinned: true } });
	return pane instanceof MepEditor ? pane : undefined;
}

export function registerMepEditorCommand(
	id: string,
	title: ReturnType<typeof localize2>,
	icon: ThemeIcon,
	runWithEditor: (editor: MepEditor) => Promise<void> | void,
): void {
	registerAction2(class extends Action2 {
		constructor() {
			super({
				id,
				title,
				category: localize2('saengine.category', "SAEngine"),
				icon,
				f1: true,
				precondition: ContextKeyExpr.has('saengineProjectOpen'),
			});
		}

		override async run(accessor: ServicesAccessor): Promise<void> {
			const editor = await activeMepEditor(accessor);
			if (editor) {
				await runWithEditor(editor);
			}
		}
	});
}
