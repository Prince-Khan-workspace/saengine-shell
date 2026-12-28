/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer } from '../../../base/common/buffer.js';
import { Event } from '../../../base/common/event.js';
import { URI } from '../../../base/common/uri.js';
import { localize } from '../../../nls.js';
import type { IWriteFileOptions } from '../../files/common/files.js';
import { createDecorator } from '../../instantiation/common/instantiation.js';

/*
 * The project store (docs/project-store.md, python/src/saengine/store): the one writer of a
 * project's part files, shared by every program that has the project open.
 */

export const PROJECT_STORE_CHANNEL = 'saengineProjectStore';

export const IProjectStoreService = createDecorator<IProjectStoreService>('saengineProjectStoreService');

/** The files only the store writes, besides the manifest: `WATCHED` in saengine/store/files.py. */
export const PROJECT_STORE_FILES: readonly string[] = [
	'01 Soil Report/soil-report.json',
	'02 Project Settings/project-settings.json',
	'03 Materials/materials.json',
	'04 Objects/objects.json',
	'05 Floor Plan/floor-plan.json',
	'05 Floor Plan/loads.json',
	'05 Floor Plan/architecture.json',
	'05 Structural Model/structure.json',
	'06 BIM/bim.json',
	'07 MEP/mep.json',
	'08 FEM/model.osmodel',
	'09 Substructure/substructure.json',
	'10 BOQ/boq.json',
];

/** The newest format of each file this program knows: `KNOWN` in saengine/store/formats.py. */
export const PROJECT_STORE_FORMATS: { readonly [name: string]: number } = {
	'saengine.project': 1,
	'saengine.soilReport': 1,
	'saengine.projectSettings': 1,
	'saengine.materials': 1,
	'saengine.objects': 1,
	'saengine.floorPlan': 1,
	'saengine.memberLoads': 1,
	'saengine.architecture': 1,
	'saengine.structure': 1,
	'saengine.bim': 2,
	'saengine.mep': 1,
	'saengine.analysisModel': 2,
	'saengine.substructure': 1,
	'saengine.boq': 1,
};

const storeFiles = new Set(PROJECT_STORE_FILES.map(f => f.toLowerCase()));

/** Whether `path` (relative to the project, forward slashes) is a file only the store writes. */
export function isStoreFile(path: string): boolean {
	const lower = path.toLowerCase();
	return storeFiles.has(lower) || (!lower.includes('/') && lower.endsWith('.saengine'));
}

export interface IStoreFile {
	readonly path: string;
	readonly revision: string;
	readonly mtime: number;
	readonly size: number;
	readonly format: readonly [string, number] | null;
}

/** Whether `file` was written by a newer program than this one, which may then only read it. */
export function isNewerFormat(file: IStoreFile): boolean {
	return !!file.format && file.format[1] > (PROJECT_STORE_FORMATS[file.format[0]] ?? file.format[1]);
}

/** Whether a file whose `schema` is this ("saengine.bim/3") was written by a newer program. */
export function isNewerSchema(schema: unknown): boolean {
	const match = typeof schema === 'string' ? /^(saengine\.[A-Za-z]+)\/(\d+)$/.exec(schema) : null;
	return !!match && Number(match[2]) > (PROJECT_STORE_FORMATS[match[1]] ?? Number(match[2]));
}

/** What an editor says of a file from a newer program, in place of its form. */
export function newerFormatMessage(name: string): string {
	return localize('projectStore.newer', "{0} was saved by a newer version of SAEngine. Update SAEngine to change it; until then it can only be read here.", name);
}

/** What a save was made from: the file as it was then, no file, or whatever it holds. */
export type StoreBase = { readonly mtime: number; readonly size: number } | 'absent' | 'any';

/** `conflict`, `newer-format`, `write-locked`, `in-use`...: errors.py. `unavailable`: there is no store to ask. */
export type StoreSaveResult =
	| { readonly file: IStoreFile }
	| { readonly error: { readonly code: string; readonly message: string } };

export interface IStoreChange {
	/** `opened`: the state of every part file, on connecting. `changed`: a save, whoever made it. */
	readonly kind: 'opened' | 'changed';
	readonly files: readonly IStoreFile[];
	/** The program that saved; null for a change made without the store. */
	readonly by: string | null;
}

export interface IProjectStoreService {
	readonly _serviceBrand: undefined;
	/**
	 * The changes of the project at `root` (a file system path). It is kept open while listened to.
	 * One argument: an event between processes carries no more.
	 */
	onDynamicDidChangeProject(project: { readonly python: string; readonly root: string }): Event<IStoreChange>;
	/** `unlock`: a file marked read-only is made writable first. */
	save(python: string, root: string, path: string, content: VSBuffer, base: StoreBase, unlock?: boolean): Promise<StoreSaveResult>;
}

/** The size in an etag of `etag()` (platform/files/common/files.ts); undefined when it is not one. */
export function sizeOfEtag(etag: string, mtime: number): number | undefined {
	const time = mtime.toString(29);
	const size = etag.startsWith(time) ? parseInt(etag.substring(time.length), 31) : NaN;
	return Number.isNaN(size) ? undefined : size;
}

/** Writes the files the file service must not write itself. */
export interface IProjectFileWriter {
	handles(resource: URI): boolean;
	/** Throws when `resource` may not be deleted, moved away or replaced by another file. */
	checkRemove(resource: URI): void;
	/** The time and size of the file written; undefined to leave the write to the file service. */
	write(resource: URI, content: VSBuffer, base: StoreBase, options?: IWriteFileOptions): Promise<{ readonly mtime: number; readonly size: number } | undefined>;
}

/** The window's writer: set once its project is known (projectStore.contribution.ts). */
export const projectFileWriter: { current: IProjectFileWriter | undefined } = { current: undefined };
